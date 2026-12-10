// The company API. One web-standard handler (Request → Response) used two ways:
//   - in production as a Netlify Function (netlify/functions/api.ts), and
//   - in development, mounted on the Vite dev server (see vite.config.ts).
// It reads from Turso (libSQL) via TURSO_DATABASE_URL / TURSO_AUTH_TOKEN, or a local SQLite file in
// development, and never exposes credentials to the browser.
//
// Turso's free plan counts rows read, so queries go through small pre-counted tables and indexes
// (see db/schema.sql) instead of scanning all ~860,000 companies.
//
// Routes:
//   POST /api/query              CompanyQuery (+ bbox, liked)  → QueryResult
//   GET  /api/company/:cvr                                     → Company
//   GET  /api/suggest?q=…                                      → Suggestion[]
//   GET  /api/recent?days=90                                   → Company[]
import type { Client, InValue } from '@libsql/client'
import { DEFAULT_LIKED_GROUPS, SIGNAL_BITS, cellsInBbox, nameWords, type StoredSignal } from '../shared/dk.ts'
import type { Company, CompanyQuery, QueryResult, SignalKey, Suggestion } from '../src/data/types.ts'

const STORED = Object.keys(SIGNAL_BITS) as StoredSignal[]
const MAX_ROWS = 2000
/** Filters matching at most this many companies are ranked in one pass instead of level by level. */
const SMALL_SET = 30_000
/** Above this many grid squares the view is "most of Denmark" and the cell filter is dropped. */
const MAX_CELLS = 400

const SECTIONS: Record<string, string> = {
  A: 'Landbrug, skovbrug og fiskeri', C: 'Fremstillingsaktiviteter', F: 'Bygge- og anlægsaktiviteter',
  G: 'Engroshandel og detailhandel', H: 'Transport og godshåndtering', I: 'Overnatningsfaciliteter og restaurationsaktiviteter',
  J: 'Udgivelse, radio- og tv-udsendelse', K: 'Telekommunikation, computerprogrammering, it-konsulentaktiviteter mv.',
  L: 'Finansierings- og forsikringsvirksomhed', M: 'Fast ejendom', N: 'Liberale, videnskabelige og tekniske aktiviteter',
  O: 'Administrative tjenesteydelser og hjælpetjenester', Q: 'Undervisning', R: 'Aktiviteter inden for sundheds- og socialvæsen',
  S: 'Kultur, sport og fritidsaktiviteter', T: 'Andre serviceydelser',
}

let client: Promise<Client> | undefined
function db() {
  client ??= (async () => {
    const url = process.env.TURSO_DATABASE_URL
    if (!url) throw new HttpError(500, 'TURSO_DATABASE_URL is not set on the server.')
    // Local files need the native client; Turso is reached over plain HTTP (the /web build), which
    // suits short-lived serverless functions and needs no native module.
    if (url.startsWith('file:')) return (await import('@libsql/client')).createClient({ url })
    const { createClient } = await import('@libsql/client/web')
    return createClient({ url: url.replace(/^libsql:/, 'https:'), authToken: process.env.TURSO_AUTH_TOKEN })
  })().catch((err) => { client = undefined; throw err })
  return client
}
const select = async (sql: string, args: Record<string, InValue> = {}) => (await (await db()).execute({ sql, args })).rows as any[]

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

export async function handleApi(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const path = url.pathname.replace(/^\/(\.netlify\/functions\/)?api/, '')
  try {
    if (req.method === 'POST' && path === '/query') return json(await query(await req.json() as CompanyQuery))
    if (req.method === 'GET' && path.startsWith('/company/')) {
      const c = await company(decodeURIComponent(path.slice('/company/'.length)), url.searchParams.getAll('liked'))
      return c ? json(c) : json({ error: 'Not found' }, 404)
    }
    if (req.method === 'GET' && path === '/suggest') return json(await suggest(url.searchParams.get('q') ?? ''))
    if (req.method === 'GET' && path === '/recent') return json(await recent(Number(url.searchParams.get('days') ?? 90), url.searchParams.getAll('liked')))
    if (req.method === 'GET' && path === '/health') return json({ ok: true, companies: await datasetSize() })
    return json({ error: 'Not found' }, 404)
  }
  catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    console.error('[api]', err)
    return json({ error: err instanceof Error ? err.message : String(err) }, status)
  }
}

// ---------------------------------------------------------------------------

const likedOf = (liked?: string[]) => (liked?.length ? liked : DEFAULT_LIKED_GROUPS)

function rowToCompany(r: any, liked: string[]): Company {
  const sig = Number(r.sig ?? 0)
  const signals = Object.fromEntries(STORED.map(k => [k, (sig & SIGNAL_BITS[k]) !== 0])) as Record<SignalKey, boolean>
  signals.fit = liked.includes(r.industry_group)
  let history = []
  try { history = typeof r.employee_history === 'string' ? JSON.parse(r.employee_history) : [] } catch {}
  return {
    cvr: r.cvr,
    name: r.name,
    previousName: r.previous_name ?? undefined,
    legalForm: { code: r.legal_form, name: r.legal_form_name ?? r.legal_form },
    industryDb25: r.industry_db25 ?? '',
    industryName: r.industry_name ?? 'Unknown industry',
    industrySection: r.industry_section ?? '',
    industryGroup: r.industry_group ?? 'Other services',
    street: r.street ?? '',
    zip: r.zip ?? '',
    city: r.city ?? '',
    municipality: r.municipality ?? '',
    region: r.region ?? '',
    lat: r.lat,
    lon: r.lon,
    geoQuality: r.geo_quality === 'address' ? 'exact' : 'rough',
    foundedOn: r.founded_on ? String(r.founded_on).slice(0, 10) : '',
    employees: r.employees ?? 0,
    employeesKnown: r.employees != null,
    employeesAsOf: r.employees_as_of ?? undefined,
    employeeHistory: history,
    website: r.website ?? undefined,
    websiteSource: r.website ? 'CVR' : undefined,
    adProtected: !!r.ad_protected,
    contacts: [],
    signals,
  }
}

// --- Small cached lookups ----------------------------------------------------

export type Facet = {
  kind: string, value: string, label: string, key: string, digits: string | null, muni: string | null,
  region: string | null, lat: number | null, lon: number | null, zips: string | null, n: number
}
export type Summary = { facets: Facet[], sigs: [number, number][], cells: [number, number][] }

// The small pre-counted tables (~2,000 rows in all) are read once per function instance and kept in
// memory, so search suggestions and query planning cost no database reads. If they are empty, e.g.
// because an import stopped before building them, the copy bundled with the app (server/summary.json,
// written by `npm run db:import`) is used instead.
let facetCache: { at: number, facets: Facet[], sigs: number[], sigCounts: Map<number, number>, cellCounts: Map<number, number> } | undefined
async function lookups() {
  if (facetCache && Date.now() - facetCache.at < 30 * 60_000) return facetCache
  let [facets, sigs, cells] = await Promise.all([
    select('select kind, value, label, key, digits, muni, region, lat, lon, zips, n from search_facets order by n desc'),
    select('select sig, n from sig_list').then(rs => rs.map(r => [Number(r.sig), Number(r.n)] as [number, number])),
    select('select cell, n from cell_list').then(rs => rs.map(r => [Number(r.cell), Number(r.n)] as [number, number])),
  ])
  if (!facets.length || !sigs.length || !cells.length) {
    const bundled = (await import('./summary.json')).default as unknown as Summary
    console.warn('[api] Summary tables are empty; using the bundled server/summary.json. Run `npm run db:import` to rebuild them.')
    facets = facets.length ? facets : [...bundled.facets].sort((x, y) => y.n - x.n)
    sigs = sigs.length ? sigs : bundled.sigs
    cells = cells.length ? cells : bundled.cells
  }
  facetCache = {
    at: Date.now(), facets: facets.map(f => ({ ...f, n: Number(f.n) })), sigs: sigs.map(([s]) => s),
    sigCounts: new Map(sigs), cellCounts: new Map(cells),
  }
  return facetCache
}
async function datasetSize() {
  const { facets } = await lookups()
  return facets.filter(f => f.kind === 'type').reduce((a, f) => a + Number(f.n), 0)
}

// --- Filters -----------------------------------------------------------------

const toDotted = (d: string) => d.slice(0, 2) + (d.length > 2 ? `.${d.slice(2, 4)}` : '') + (d.length > 4 ? `.${d.slice(4)}` : '')
const UPPER = '\uffff' // sorts after any text, for prefix ranges

/** SQL conditions for a query's filters, plus an estimate of how many companies they allow (if known). */
async function buildFilters(q: CompanyQuery & { bbox?: [number, number, number, number] }) {
  const args: Record<string, InValue> = {}
  const p = (v: InValue) => { const k = `p${Object.keys(args).length}`; args[k] = v; return `:${k}` }
  const where: string[] = ['lat is not null']
  const { facets } = await lookups()
  const count = (kind: string, test: (f: Facet) => boolean): number => facets.filter(f => f.kind === kind && test(f)).reduce((a, f) => a + Number(f.n), 0)
  let est: number | undefined
  const narrow = (n: number) => { est = Math.min(est ?? Infinity, n) }

  if (q.hideAdProtected) where.push('ad_protected = 0')
  for (const f of q.filters ?? []) {
    const v = String(f.value)
    switch (f.kind) {
      case 'text': {
        // Word-prefix search on names (indexed), or a CVR number prefix.
        const words = nameWords(v)
        const digits = v.replace(/[.\s]/g, '')
        if (/^\d{2,8}$/.test(digits) && !words.some(w => /\D/.test(w))) {
          where.push(`(cvr >= ${p(digits)} and cvr < ${p(digits + UPPER)})`)
        }
        else if (words.length) {
          for (const w of words) where.push(`cvr in (select cvr from name_words where word >= ${p(w)} and word < ${p(w + UPPER)})`)
        }
        else where.push('0')
        narrow(0)
        break
      }
      case 'type': where.push(`legal_form = ${p(v)}`); narrow(count('type', x => x.value === v)); break
      case 'group': where.push(`industry_group = ${p(v)}`); narrow(count('group', x => x.value === v)); break
      case 'section': where.push(`industry_section = ${p(v)}`); narrow(count('section', x => x.value === v)); break
      case 'code': {
        const d = v.replace(/[.\s]/g, '')
        where.push(`(industry_db25 >= ${p(toDotted(d))} and industry_db25 < ${p(toDotted(d) + UPPER)})`)
        narrow(count('code', x => (x.digits ?? '').startsWith(d)))
        break
      }
      case 'place': {
        const val = p(v)
        where.push(`(city = ${val} or municipality = ${val} or zip = ${val})`)
        narrow(count('city', x => x.value === v) + count('kommune', x => x.value === v) || 5000)
        break
      }
    }
  }
  const BANDS: Record<string, [number, number]> = { '1–4': [1, 4], '5–9': [5, 9], '10–49': [10, 49], '50–249': [50, 249], '250+': [250, 1e9] }
  if (q.employeeBands?.length) {
    narrow(count('band', x => q.employeeBands!.includes(x.value)))
    where.push(`(${q.employeeBands.map(b => BANDS[b]).filter(Boolean).map(([a, z]) => `employees between ${a} and ${z}`).join(' or ') || '0'})`)
  }
  if (q.regions?.length) where.push(`region in (${q.regions.map(r => p(String(r))).join(',')})`)
  const AGES: Record<string, [number, number]> = { 'Under 1 year': [0, 1], '1–4 years': [1, 5], '5–10 years': [5, 11], '10+ years': [11, 1000] }
  if (q.ageBands?.length) {
    narrow(count('age', x => q.ageBands!.includes(x.value)))
    where.push(`(${q.ageBands.map(a => AGES[a]).filter(Boolean).map(([a, z]) =>
      `(founded_on > date('now', '-${z} years') and founded_on <= date('now', '-${a} years'))`).join(' or ') || '0'})`)
  }
  for (const pr of q.presence ?? []) {
    if (pr === 'Has website') where.push('website is not null')
    else if (pr === 'No website') where.push('website is null')
    else if (pr === 'On LinkedIn' || pr === 'Has contact from website') where.push('0') // no such data yet
  }
  let cells: number[] | undefined
  if (q.bbox && q.bbox.length === 4) {
    const [w, s, e, n] = q.bbox.map(Number) as [number, number, number, number]
    where.push(`lat between ${p(s)} and ${p(n)} and lon between ${p(w)} and ${p(e)}`)
    const c = cellsInBbox([w, s, e, n])
    if (c.length <= MAX_CELLS) cells = c
  }
  return { where, args, p, est, cells }
}

// --- Scoring -----------------------------------------------------------------

function weightsOf(weights: CompanyQuery['weights']) {
  const w = {} as Record<SignalKey, number>
  for (const k of [...STORED, 'fit'] as SignalKey[]) w[k] = Math.max(0, Math.round(Number(weights?.[k] ?? 0)))
  const total = Object.values(w).reduce((a, b) => a + b, 0)
  return { w, total }
}
/** Score 0–100: the share of the profile's weight a company hits. Must match scoreSql. */
function scoreOf(sig: number, fit: boolean, { w, total }: ReturnType<typeof weightsOf>) {
  if (!total) return 0
  let s = fit ? w.fit : 0
  for (const k of STORED) if (sig & SIGNAL_BITS[k]) s += w[k]
  return Math.round((100 * s) / total)
}
function scoreSql({ w, total }: ReturnType<typeof weightsOf>, likedSql: string) {
  if (!total) return '0'
  const parts = STORED.filter(k => w[k]).map(k => `(case when sig & ${SIGNAL_BITS[k]} then ${w[k]} else 0 end)`)
  if (w.fit) parts.push(`(case when ${likedSql} then ${w.fit} else 0 end)`)
  return `cast(round(100.0 * (${parts.join(' + ') || '0'}) / ${total}) as integer)`
}

// The list doesn't need employee_history; the card loads it via /company/:cvr.
const LIST_COLUMNS = `cvr, name, previous_name, legal_form, legal_form_name, founded_on, industry_db25, industry_name,
  industry_group, industry_section, employees, employees_as_of, website, ad_protected, street, zip, city,
  municipality, region, lat, lon, geo_quality, sig`

async function query(q: CompanyQuery & { bbox?: [number, number, number, number], liked?: string[] }): Promise<QueryResult> {
  const liked = likedOf(q.liked)
  const f = await buildFilters(q)
  const likedSql = `industry_group in (${liked.map(g => f.p(g)).join(',')})`
  const weights = weightsOf(q.weights)
  const score = scoreSql(weights, likedSql)
  const limit = Math.min(Number(q.limit) || MAX_ROWS, MAX_ROWS)
  const order = `order by score desc, employees desc nulls last, cvr`
  const toItem = (r: any) => ({ company: rowToCompany(r, liked), score: scoreOf(Number(r.sig), liked.includes(r.industry_group), weights) })

  // Narrow filters (a branchekode, a town, a name): rank all matches in one pass with an exact count.
  // Also when the filter is selective enough that walking the score levels would likely read more rows
  // than reading every match through the filter's index.
  const size = await datasetSize()
  const singlePass = async () => {
    const rows = await select(
      `select ${LIST_COLUMNS}, ${score} as score, count(*) over () as total from companies
       where ${f.where.join(' and ')} ${order} limit ${limit}`, f.args)
    return { items: rows.map(toItem), total: Number(rows[0]?.total ?? 0), datasetSize: size }
  }
  if (f.est !== undefined && (f.est <= SMALL_SET || f.est <= (3 * limit * size) / Math.max(f.est, 1))) return singlePass()

  // Broad views: a company's score depends only on its signal bits (and fit), so fetch the best score
  // levels first through the (sig, cell) index and stop once there are enough companies. This reads
  // only those levels' companies in the visible grid squares instead of every company in view.
  const { sigs, sigCounts, cellCounts } = await lookups()
  // Share of all companies inside the visible grid squares; level estimates are scaled by it.
  const inView = f.cells ? f.cells.reduce((a, c) => a + (cellCounts.get(c) ?? 0), 0) / Math.max(size, 1) : 1
  const s0 = new Map(sigs.map(s => [s, scoreOf(s, false, weights)]))
  const s1 = new Map(sigs.map(s => [s, weights.w.fit ? scoreOf(s, true, weights) : scoreOf(s, false, weights)]))
  // Companies per score level across Denmark (an upper bound when fit counts, which is fine for sizing).
  const perLevel = new Map<number, number>()
  for (const s of sigs) {
    const n = sigCounts.get(s) ?? 0
    perLevel.set(s0.get(s)!, (perLevel.get(s0.get(s)!) ?? 0) + n)
    if (s1.get(s) !== s0.get(s)) perLevel.set(s1.get(s)!, (perLevel.get(s1.get(s)!) ?? 0) + n)
  }
  const levels = [...perLevel.keys()].sort((a, b) => b - a)
  const cellSql = f.cells ? ` and cell in (${f.cells.join(',')})` : ''
  const items: ReturnType<typeof toItem>[] = []
  // Each batch takes just enough levels to fill the list, judged by the share of each level's
  // companies that earlier batches found in view. Every row a batch matches counts as read.
  let share: number | undefined = f.where.length > 2 ? undefined : 1 // 'lat is not null' + bbox need no guess
  let seenEst = 0
  let seenRows = 0
  let i = 0
  while (i < levels.length && items.length < limit) {
    const need = (limit - items.length) * 1.2
    const lv = new Set<number>()
    let est = 0
    do { est += perLevel.get(levels[i])! * inView; lv.add(levels[i++]) }
    while (i < levels.length && share !== undefined && est * share < need)
    // If the next levels would read more rows than the filter matches in all, read the matches instead.
    if (f.est !== undefined && est > f.est) return singlePass()
    let cond: string
    if (weights.w.fit) {
      const f1 = sigs.filter(s => lv.has(s1.get(s)!))
      const f0 = sigs.filter(s => lv.has(s0.get(s)!))
      const all = [...new Set([...f1, ...f0])]
      cond = `sig in (${all.join(',')})${cellSql} and ((${likedSql} and sig in (${f1.join(',')}))
              or ((industry_group is null or not ${likedSql}) and sig in (${f0.join(',')})))`
    }
    else cond = `sig in (${sigs.filter(s => lv.has(s0.get(s)!)).join(',')})${cellSql}`
    const t0 = Date.now()
    const rows = await select(
      `select ${LIST_COLUMNS}, ${score} as score from companies indexed by companies_sig_cell_idx
       where ${cond} and ${f.where.join(' and ')} ${order} limit ${limit - items.length}`, f.args)
    items.push(...rows.map(toItem))
    seenEst += est
    seenRows += rows.length
    share = Math.max(seenRows, 0.5) / seenEst
    if (process.env.API_DEBUG) console.log('[level]', [...lv].join(','), `est ${est}`, `got ${rows.length}`, `${Date.now() - t0} ms`)
  }
  // Stopping early means the exact count is unknown; the panel shows "2.000+".
  return { items, total: items.length, totalIsMin: items.length >= limit, datasetSize: size }
}

async function company(cvr: string, liked: string[]) {
  const [r] = await select('select * from companies where cvr = :cvr', { cvr })
  return r ? rowToCompany(r, likedOf(liked)) : undefined
}

async function recent(days: number, liked: string[]) {
  const d = Math.min(Math.max(Math.round(days) || 90, 1), 3650)
  const rows = await select(
    `select ${LIST_COLUMNS} from companies
     where founded_on >= date('now', '-${d} days') and lat is not null
     order by founded_on desc limit 300`)
  return rows.map(r => rowToCompany(r, likedOf(liked)))
}

async function suggest(text: string): Promise<Suggestion[]> {
  const raw = text.trim()
  if (!raw) return []
  const key = raw.toLowerCase()
  const digits = raw.replace(/[.\s]/g, '')
  const isCode = /^\d{2,6}$/.test(digits)
  const isZip = /^\d{2,4}$/.test(digits)
  const out: Suggestion[] = []
  const words = nameWords(raw)
  const longest = [...words].sort((a, b) => b.length - a.length)[0]

  // Facets are matched in memory; companies via the name_words index.
  const { facets } = await lookups()
  const facetRows = facets.filter(f => f.key.includes(key)
    || (isCode && f.kind === 'code' && (f.digits ?? '').startsWith(digits))
    || (isZip && f.kind === 'city' && (f.zips ?? '').includes(` ${digits}`)))
  const [byName, byCvr] = await Promise.all([
    longest
      ? select(`select c.cvr, c.name, c.city, c.employees
                from (select cvr from name_words where word >= :a and word < :b limit 500) w join companies c on c.cvr = w.cvr`,
        { a: longest, b: longest + UPPER })
      : Promise.resolve([]),
    /^\d{4,8}$/.test(digits)
      ? select(`select cvr, name, city, employees from companies where cvr >= :a and cvr < :b limit 5`, { a: digits, b: digits + UPPER })
      : Promise.resolve([]),
  ].map(p => p.catch((e: Error) => { console.error('[suggest]', e.message); return [] as any[] })))

  const of = (kind: string) => facetRows.filter(r => r.kind === kind)
  const forms = of('type').slice(0, 4).map(r => ({ legal_form: r.value, name: r.label, n: r.n }))
  const codes = of('code').slice(0, 5).map(r => ({ code: r.value, name: r.label, n: r.n }))
  const codePrefix = [{ n: of('code').filter(r => String(r.digits ?? '').startsWith(digits)).reduce((a, r) => a + Number(r.n), 0) }]
  const places = facetRows.filter(r => r.kind === 'city' || r.kind === 'kommune').slice(0, 4)
    .map(r => ({ place: r.value, kind: r.kind, muni: r.muni, region: r.region, lat: r.lat, lon: r.lon, n: r.n }))
  const groups = of('group').map(r => ({ g: r.value, n: r.n }))
  const nameMatches = byName
    .filter(c => words.every(w => nameWords(c.name).some(x => x.startsWith(w))))
    .sort((a, b) => Number(String(b.name).toLowerCase().startsWith(key)) - Number(String(a.name).toLowerCase().startsWith(key))
      || Number(b.employees ?? -1) - Number(a.employees ?? -1))
  const seen = new Set<string>()
  const companies = [...byCvr, ...nameMatches].filter(c => !seen.has(c.cvr) && seen.add(c.cvr)).slice(0, 5)

  for (const f of forms) {
    out.push({ group: 'Company type (virksomhedsform)', label: f.name && f.name !== f.legal_form ? `${f.name} (${f.legal_form})` : f.legal_form, meta: `${f.n} companies`, filter: { kind: 'type', value: f.legal_form, label: f.legal_form } })
  }
  if (isCode && digits.length <= 4 && codePrefix[0]?.n) {
    const pretty = digits.replace(/^(\d\d)(\d\d?)$/, '$1.$2')
    out.push({ group: 'Branchekode (DB25)', label: `All codes starting with ${pretty}`, meta: `${codePrefix[0].n} companies`, filter: { kind: 'code', value: digits, label: `${pretty}…` } })
  }
  for (const c of codes) {
    out.push({ group: 'Branchekode (DB25)', label: `${c.code} ${c.name}`, meta: `${c.n} companies`, filter: { kind: 'code', value: c.code, label: `${c.code} ${String(c.name).split(' ').slice(0, 2).join(' ').replace(/[,;]$/, '')}…` } })
  }
  for (const [k, t] of Object.entries(SECTIONS)) {
    if (t.toLowerCase().includes(raw.toLowerCase()) || k.toLowerCase() === raw.toLowerCase()) {
      out.push({ group: 'Hovedafdeling', label: `${k} ${t}`, meta: '', filter: { kind: 'section', value: k, label: `${k} ${t.split(/[ ,]/)[0]}` } })
    }
  }
  for (const pl of places) {
    out.push({ group: 'Places', label: pl.place, meta: pl.kind === 'kommune' ? `Kommune · ${pl.region ?? ''} · ${pl.n}` : `By i ${pl.muni ?? ''} · ${pl.n}`, filter: { kind: 'place', value: pl.place, label: pl.place }, flyTo: pl.lat ? [Number(pl.lat), Number(pl.lon), pl.kind === 'kommune' ? 10.5 : 12] : undefined })
  }
  for (const g of groups) out.push({ group: 'Industries', label: g.g, meta: `${g.n} companies`, filter: { kind: 'group', value: g.g, label: g.g } })
  for (const c of companies) out.push({ group: 'Companies', label: c.name, meta: `${c.city ?? ''} · CVR ${c.cvr}`, cvr: c.cvr })
  out.push({ group: '', label: `Search all fields for “${raw}”`, meta: 'Enter', filter: { kind: 'text', value: raw, label: raw } })
  return out
}
