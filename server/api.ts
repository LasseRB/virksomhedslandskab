// The company API. One web-standard handler (Request → Response) used two ways:
//   - in production as a Netlify Function (netlify/functions/api.ts), and
//   - in development, mounted on the Vite dev server (see vite.config.ts).
// It reads from Postgres via DATABASE_URL and never exposes credentials to the browser.
//
// Routes:
//   POST /api/query              CompanyQuery (+ bbox, liked)  → QueryResult
//   GET  /api/company/:cvr                                     → Company
//   GET  /api/suggest?q=…                                      → Suggestion[]
//   GET  /api/recent?days=90                                   → Company[]
import pg from 'pg'
import { DEFAULT_LIKED_GROUPS, INDUSTRY_GROUP_NAMES } from '../shared/dk.ts'
import type { Company, CompanyQuery, QueryResult, SignalKey, Suggestion } from '../src/data/types.ts'

const SIGNAL_KEYS: SignalKey[] = ['growth', 'size', 'age', 'newly', 'name', 'legal', 'locations', 'moved', 'noweb', 'b2c', 'fit']
const MAX_ROWS = 2000

const SECTIONS: Record<string, string> = {
  A: 'Landbrug, skovbrug og fiskeri', C: 'Fremstillingsaktiviteter', F: 'Bygge- og anlægsaktiviteter',
  G: 'Engroshandel og detailhandel', H: 'Transport og godshåndtering', I: 'Overnatningsfaciliteter og restaurationsaktiviteter',
  J: 'Udgivelse, radio- og tv-udsendelse', K: 'Telekommunikation, computerprogrammering, it-konsulentaktiviteter mv.',
  L: 'Finansierings- og forsikringsvirksomhed', M: 'Fast ejendom', N: 'Liberale, videnskabelige og tekniske aktiviteter',
  O: 'Administrative tjenesteydelser og hjælpetjenester', Q: 'Undervisning', R: 'Aktiviteter inden for sundheds- og socialvæsen',
  S: 'Kultur, sport og fritidsaktiviteter', T: 'Andre serviceydelser',
}

let pool: pg.Pool | undefined
function db() {
  if (!pool) {
    const url = process.env.DATABASE_URL
    if (!url) throw new HttpError(500, 'DATABASE_URL is not set on the server.')
    pool = new pg.Pool({ connectionString: url, max: 5 })
  }
  return pool
}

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
    if (req.method === 'GET' && path === '/health') {
      const { rows } = await db().query('select count(*)::int as n from companies')
      return json({ ok: true, companies: rows[0].n })
    }
    return json({ error: 'Not found' }, 404)
  }
  catch (err) {
    const status = err instanceof HttpError ? err.status : 500
    console.error('[api]', err)
    return json({ error: err instanceof Error ? err.message : String(err) }, status)
  }
}

// ---------------------------------------------------------------------------

function rowToCompany(r: any): Company {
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
    foundedOn: r.founded_on ? new Date(r.founded_on).toISOString().slice(0, 10) : '',
    employees: r.employees ?? 0,
    employeesKnown: r.employees !== null,
    employeesAsOf: r.employees_as_of ?? undefined,
    employeeHistory: r.employee_history ?? [],
    website: r.website ?? undefined,
    websiteSource: r.website ? 'CVR' : undefined,
    adProtected: r.ad_protected,
    contacts: [],
    signals: {
      growth: r.s_growth, size: r.s_size, age: r.s_age, newly: r.s_newly, name: r.s_name, legal: r.s_legal,
      locations: r.s_locations, moved: r.s_moved, noweb: r.s_noweb, b2c: r.s_b2c, fit: !!r.s_fit,
    },
  }
}

/** Builds the SQL score expression: share of the profile's weight a company hits, 0–100. */
function scoreSql(weights: CompanyQuery['weights']): string {
  const parts: string[] = []
  let total = 0
  for (const k of SIGNAL_KEYS) {
    const w = Math.max(0, Math.round(Number(weights?.[k] ?? 0)))
    if (!w) continue
    total += w
    const col = k === 'fit' ? 'industry_group = any($LIKED)' : `s_${k}`
    parts.push(`(case when ${col} then ${w} else 0 end)`)
  }
  if (!total) return '0'
  return `round(100.0 * (${parts.join(' + ')}) / ${total})::int`
}

function likedParam(liked?: string[]) {
  return liked?.length ? liked : DEFAULT_LIKED_GROUPS
}

async function query(q: CompanyQuery & { bbox?: [number, number, number, number], liked?: string[] }): Promise<QueryResult> {
  const params: unknown[] = []
  const p = (v: unknown) => { params.push(v); return `$${params.length}` }
  const where: string[] = ['lat is not null']

  if (q.hideAdProtected) where.push('not ad_protected')
  for (const f of q.filters ?? []) {
    const v = String(f.value)
    switch (f.kind) {
      case 'text': {
        const like = p(`%${v}%`)
        where.push(`(name ilike ${like} or previous_name ilike ${like} or cvr like ${like} or city ilike ${like} or municipality ilike ${like} or industry_name ilike ${like} or website ilike ${like} or zip like ${like})`)
        break
      }
      case 'type': where.push(`legal_form = ${p(v)}`); break
      case 'group': where.push(`industry_group = ${p(v)}`); break
      case 'code': where.push(`replace(industry_db25, '.', '') like ${p(v.replace(/[.\s]/g, '') + '%')}`); break
      case 'section': where.push(`industry_section = ${p(v)}`); break
      case 'place': {
        const val = p(v.toLowerCase())
        where.push(`(lower(city) = ${val} or lower(municipality) = ${val} or zip = ${val})`)
        break
      }
    }
  }
  const BANDS: Record<string, [number, number]> = { '1–4': [1, 4], '5–9': [5, 9], '10–49': [10, 49], '50–249': [50, 249], '250+': [250, 1e9] }
  if (q.employeeBands?.length) {
    where.push(`(${q.employeeBands.map(b => BANDS[b]).filter(Boolean).map(([a, z]) => `employees between ${a} and ${z}`).join(' or ') || 'false'})`)
  }
  if (q.regions?.length) where.push(`region = any(${p(q.regions)})`)
  const AGES: Record<string, [number, number]> = { 'Under 1 year': [0, 1], '1–4 years': [1, 5], '5–10 years': [5, 11], '10+ years': [11, 1000] }
  if (q.ageBands?.length) {
    where.push(`(${q.ageBands.map(a => AGES[a]).filter(Boolean).map(([a, z]) =>
      `(founded_on > current_date - interval '${z} years' and founded_on <= current_date - interval '${a} years')`).join(' or ') || 'false'})`)
  }
  for (const pr of q.presence ?? []) {
    if (pr === 'Has website') where.push('website is not null')
    else if (pr === 'No website') where.push('website is null')
    else if (pr === 'On LinkedIn' || pr === 'Has contact from website') where.push('false') // no such data yet
  }
  if (q.bbox && q.bbox.length === 4) {
    const [w, s, e, n] = q.bbox.map(Number)
    where.push(`lat between ${p(s)} and ${p(n)} and lon between ${p(w)} and ${p(e)}`)
  }

  const liked = p(likedParam(q.liked))
  const score = scoreSql(q.weights).replaceAll('$LIKED', liked)
  const limit = Math.min(Number(q.limit) || MAX_ROWS, MAX_ROWS)
  // Rank on narrow rows first (fast even across the whole country), then load full rows for the winners.
  // The list doesn't need employee_history; the card loads it via /company/:cvr.
  const where_ = where.join(' and ')
  const sql = `
    with ranked as (
      select cvr, ${score} as score, employees
      from companies
      where ${where_}
      order by score desc, employees desc nulls last, cvr
      limit ${limit}
    )
    select c.*, '[]'::jsonb as employee_history, r.score, c.industry_group = any(${liked}) as s_fit
    from ranked r join companies c using (cvr)
    order by r.score desc, c.employees desc nulls last, c.cvr`
  const [{ rows }, { rows: [{ n }] }, size] = await Promise.all([
    db().query(sql, params),
    db().query(`select count(*)::int as n from companies where ${where_}`, params.slice(0, params.length - 1)),
    datasetSize(),
  ])
  return {
    items: rows.map(r => ({ company: rowToCompany(r), score: r.score })),
    total: n,
    datasetSize: size,
  }
}

let sizeCache: { n: number, at: number } | undefined
async function datasetSize() {
  if (sizeCache && Date.now() - sizeCache.at < 60_000) return sizeCache.n
  const { rows } = await db().query('select count(*)::int as n from companies')
  sizeCache = { n: rows[0].n, at: Date.now() }
  return sizeCache.n
}

async function company(cvr: string, liked: string[]) {
  const { rows } = await db().query('select *, industry_group = any($2) as s_fit from companies where cvr = $1', [cvr, likedParam(liked)])
  return rows[0] ? rowToCompany(rows[0]) : undefined
}

async function recent(days: number, liked: string[]) {
  const { rows } = await db().query(
    `select *, industry_group = any($2) as s_fit from companies
     where founded_on >= current_date - make_interval(days => $1) and lat is not null
     order by founded_on desc limit 300`,
    [Math.min(Math.max(days, 1), 3650), likedParam(liked)],
  )
  return rows.map(rowToCompany)
}

async function suggest(text: string): Promise<Suggestion[]> {
  const raw = text.trim()
  if (!raw) return []
  const like = `%${raw}%`
  const digits = raw.replace(/[.\s]/g, '')
  const isCode = /^\d{2,6}$/.test(digits)
  const cvrLike = /^\d{3,8}$/.test(digits)
  const out: Suggestion[] = []
  const q = (sql: string, params: unknown[]) => db().query(sql, params).then(r => r.rows)

  // Facet lookups hit the small pre-counted search_facets view; only the company lookup touches the big table.
  const [forms, codes, codePrefix, places, groups, companies] = await Promise.all([
    q(`select value as legal_form, label as name, n from search_facets
       where kind = 'type' and (value ilike $1 or label ilike $1) order by n desc limit 4`, [like]),
    q(`select value as code, label as name, n from search_facets
       where kind = 'code' and (${isCode ? `replace(value, '.', '') like $2 or ` : ''}label ilike $1)
       order by n desc limit 5`, isCode ? [like, `${digits}%`] : [like]),
    isCode && digits.length <= 4
      ? q(`select coalesce(sum(n), 0)::int as n from search_facets where kind = 'code' and replace(value, '.', '') like $1`, [`${digits}%`])
      : Promise.resolve([{ n: 0 }]),
    q(`select value as place, kind, muni, region, lat, lon, n from search_facets
       where (kind = 'city' and (value ilike $1 or ${/^\d{2,4}$/.test(digits) ? `zips ~ ('(^| )' || $2)` : 'false'}))
          or (kind = 'kommune' and value ilike $1)
       order by n desc limit 4`, [like, digits]),
    q(`select value as g, n from search_facets where kind = 'group' and value = any($1)`,
      [INDUSTRY_GROUP_NAMES.filter(g => g.toLowerCase().includes(raw.toLowerCase()))]),
    q(`select cvr, name, city from companies where name ilike $1 or previous_name ilike $1 ${cvrLike ? 'or cvr like $3' : ''}
       order by (name ilike $2) desc, employees desc nulls last limit 5`,
      cvrLike ? [like, `${raw}%`, `${digits}%`] : [like, `${raw}%`]),
  ].map(p => p.catch((e) => { console.error('[suggest]', e.message); return [] as any[] })))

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
