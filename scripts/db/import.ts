// `npm run db:import` — loads data/cvr/companies.ndjson into the database.
// Local file by default (data/companies.db); set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env to load
// into Turso instead. Creates the schema if needed and only writes companies that are new or changed,
// so an interrupted import can be resumed by running it again (`--full` rewrites everything).
// Coordinates come from the geocoder cache (data/geo/postcodes.json, see `npm run geo:postcodes`).
import { createReadStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createClient, type InStatement } from '@libsql/client'
import {
  SIGNAL_BITS, cellOf, industryGroupOf, isDanishPostcode, legalFormCode, nameWords, regionOfKommune, sectionOf,
} from '../../shared/dk.ts'

// Optional input file; any other arguments (e.g. fetch options passed along by data:refresh) are ignored.
const INPUT = process.argv.slice(2).find(a => a.endsWith('.ndjson')) ?? 'data/cvr/companies.ndjson'
const DB_URL = process.env.TURSO_DATABASE_URL || 'file:data/companies.db'
const remote = !DB_URL.startsWith('file:')
if (!remote) await mkdir('data', { recursive: true })

const postcodes: Record<string, { lat: number, lon: number } | null> =
  JSON.parse(await readFile('data/geo/postcodes.json', 'utf8').catch(() => '{}'))

// Spread companies a little around their postcode centre so they don't sit on one point.
// Deterministic per CVR number, up to ~350 m.
function jitter(cvr: string, lat: number, lon: number): [number, number] {
  let h = 2166136261
  for (const ch of cvr) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const a = ((h >>> 0) % 3600) / 3600 * 2 * Math.PI
  const r = (((h >>> 12) % 1000) / 1000) ** 0.5 * 0.0032
  return [lat + r * Math.sin(a), lon + (r * Math.cos(a)) / Math.cos((lat * Math.PI) / 180)]
}

const titleCase = (s: string | null) =>
  s ? s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase()) : null

const COLUMNS = [
  'cvr', 'name', 'previous_name', 'status', 'legal_form', 'legal_form_name', 'founded_on', 'industry_db25',
  'industry_name', 'industry_group', 'industry_section', 'employees', 'employees_period', 'employees_as_of',
  'employee_history', 'website', 'ad_protected', 'street', 'zip', 'city', 'municipality_code', 'municipality',
  'region', 'lat', 'lon', 'cell', 'geo_quality', 'sig', 'cvr_updated_at',
]

type Value = string | number | null
function toRow(r: any): Value[] {
  const p = r.zip ? postcodes[r.zip] : null
  const [lat, lon] = p ? jitter(r.cvr, p.lat, p.lon) : [null, null]
  const s = r.signals ?? {}
  let sig = 0
  for (const [k, bit] of Object.entries(SIGNAL_BITS)) if (s[k]) sig |= bit
  return [
    r.cvr, r.name ?? `CVR ${r.cvr}`, r.previous_name ?? null, r.status ?? null, legalFormCode(r.legal_form),
    r.legal_form_name ?? null, r.founded_on ?? null, r.industry_db25 ?? null, r.industry_name ?? null,
    industryGroupOf(r.industry_db25), sectionOf(r.industry_db25), r.employees_count ?? null,
    r.employees_period ?? null, r.employees_as_of ?? null, JSON.stringify(r.employee_history ?? []),
    r.website ?? null, r.ad_protected ? 1 : 0, r.street ?? null, r.zip ?? null, r.city ?? null,
    r.municipality_code ?? null, titleCase(r.municipality), regionOfKommune(r.municipality_code),
    lat, lon, cellOf(lat, lon), p ? 'postcode' : null, sig, r.updated_at ?? null,
  ]
}
const LAT = COLUMNS.indexOf('lat')

const db = createClient({ url: DB_URL, authToken: process.env.TURSO_AUTH_TOKEN })
console.log(`→ Importing into ${remote ? 'Turso' : DB_URL}`)
if (!remote) await db.execute('pragma journal_mode = wal')
await db.executeMultiple(await readFile('db/schema.sql', 'utf8'))

// Multi-row statements keep the number of round trips to Turso down.
const ROWS_PER_STMT = 200
const updates = COLUMNS.filter(c => c !== 'cvr').map(c => `${c} = excluded.${c}`).join(', ')
const rowSql = `(${COLUMNS.map(() => '?').join(',')})`
const companyStmt = (rows: Value[][]): InStatement => ({
  sql: `insert into companies (${COLUMNS.join(',')}) values ${rows.map(() => rowSql).join(',')}
        on conflict (cvr) do update set ${updates}, imported_at = datetime('now')`,
  args: rows.flat(),
})
const wordStmt = (pairs: [string, string][]): InStatement =>
  ({ sql: `insert or ignore into name_words (word, cvr) values ${pairs.map(() => '(?,?)').join(',')}`, args: pairs.flat() })

async function flush(rows: Value[][], words: [string, string][]) {
  if (!rows.length) return
  const stmts: InStatement[] = []
  for (let i = 0; i < rows.length; i += ROWS_PER_STMT) stmts.push(companyStmt(rows.slice(i, i + ROWS_PER_STMT)))
  for (let i = 0; i < words.length; i += 1000) stmts.push(wordStmt(words.slice(i, i + 1000)))
  for (let attempt = 1; ; attempt++) {
    try { await db.batch(stmts, 'write'); return }
    catch (err) {
      if (!remote || attempt >= 6) throw err
      console.warn(`  Retrying a batch after: ${(err as Error).message}`)
      await new Promise(r => setTimeout(r, 1000 * 2 ** attempt))
    }
  }
}

// Resume and refresh: only write companies that are new or whose data changed. Turso's free plan
// limits writes, so an interrupted import can simply be started again, and a monthly refresh only
// writes what CVR changed. `--full` rewrites everything.
const INT_COLS = new Set(['employees', 'ad_protected', 'municipality_code', 'cell', 'sig'])
const REAL_COLS = new Set(['lat', 'lon'])
/** Same fingerprint for a row we are about to write and the same row read back from the database. */
function fingerprint(values: unknown[]): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  const text = JSON.stringify(values.map((v, i) => {
    if (v == null) return null
    const col = COLUMNS[i]
    return INT_COLS.has(col) || REAL_COLS.has(col) ? Number(v) : String(v)
  }))
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2 ^ c, 2246822519)
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)
}

const existing = new Map<string, string>()
if (!process.argv.includes('--full')) {
  const t0 = Date.now()
  let after = ''
  for (;;) {
    const page = (await db.execute({ sql: `select ${COLUMNS.join(',')} from companies where cvr > ? order by cvr limit 10000`, args: [after] })).rows
    if (!page.length) break
    for (const r of page) existing.set(String(r.cvr), fingerprint(COLUMNS.map(c => r[c])))
    after = String(page[page.length - 1].cvr)
    if (existing.size % 100000 === 0) console.log(`  Checked ${existing.size.toLocaleString('da-DK')} companies already in the database…`)
  }
  if (existing.size) console.log(`  ${existing.size.toLocaleString('da-DK')} companies already in the database (${Math.round((Date.now() - t0) / 1000)}s); only new or changed ones are written.`)
}

const BATCH = remote ? 2000 : 5000
const PARALLEL = remote ? 4 : 1 // overlap network round trips to Turso
const inFlight = new Set<Promise<void>>()
async function queue(rows: Value[][], words: [string, string][]) {
  const p = flush(rows, words).finally(() => inFlight.delete(p))
  inFlight.add(p)
  if (inFlight.size >= PARALLEL) await Promise.race(inFlight)
}

let rows: Value[][] = []
let words: [string, string][] = []
let n = 0
let written = 0
let unchanged = 0
let noGeo = 0
let skipped = 0
const started = Date.now()
for await (const line of createInterface({ input: createReadStream(INPUT), crlfDelay: Infinity })) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (!isDanishPostcode(r.zip)) { skipped++; continue }
  const row = toRow(r)
  if (row[LAT] === null) noGeo++
  n++
  if (n % 50000 === 0) console.log(`  ${n.toLocaleString('da-DK')} read, ${written.toLocaleString('da-DK')} written (${Math.round((Date.now() - started) / 1000)}s)`)
  if (existing.get(String(r.cvr)) === fingerprint(row)) { unchanged++; continue }
  rows.push(row)
  for (const w of nameWords(r.name)) words.push([w, r.cvr])
  written++
  if (rows.length === BATCH) {
    await queue(rows, words)
    rows = []
    words = []
  }
}
await queue(rows, words)
await Promise.all(inFlight)

// Rebuild the small pre-counted tables that the API reads instead of the big one.
console.log('  Counting search facets…')
const lower = (s: unknown) => (s == null ? '' : String(s).toLowerCase())
const agg = async (sql: string) => (await db.execute(sql)).rows as any[]
const facets: Value[][] = []
const facet = (kind: string, value: unknown, label: unknown, key: string, extra: Partial<Record<'digits' | 'muni' | 'region' | 'lat' | 'lon' | 'zips', Value>>, count: unknown) =>
  facets.push([kind, value as Value, (label ?? value) as Value, key, extra.digits ?? null, extra.muni ?? null, extra.region ?? null, extra.lat ?? null, extra.lon ?? null, extra.zips ?? null, Number(count)])

for (const r of await agg(`select legal_form v, max(legal_form_name) l, count(*) n from companies group by 1`)) {
  facet('type', r.v, r.l, `${lower(r.v)} ${lower(r.l)}`, {}, r.n)
}
for (const r of await agg(`select industry_db25 v, max(industry_name) l, count(*) n from companies where industry_db25 is not null group by 1`)) {
  facet('code', r.v, r.l, lower(r.l), { digits: String(r.v).replace(/\./g, '') }, r.n)
}
for (const r of await agg(`select industry_section v, count(*) n from companies where industry_section is not null group by 1`)) {
  facet('section', r.v, r.v, lower(r.v), {}, r.n)
}
for (const r of await agg(`select city v, max(municipality) m, max(region) rg, avg(lat) la, avg(lon) lo, group_concat(distinct zip) z, count(*) n
                           from companies where city is not null group by 1`)) {
  facet('city', r.v, r.v, lower(r.v), { muni: r.m, region: r.rg, lat: r.la, lon: r.lo, zips: ` ${String(r.z ?? '').split(',').join(' ')}` }, r.n)
}
for (const r of await agg(`select municipality v, max(region) rg, avg(lat) la, avg(lon) lo, count(*) n from companies where municipality is not null group by 1`)) {
  facet('kommune', r.v, r.v, lower(r.v), { muni: r.v, region: r.rg, lat: r.la, lon: r.lo }, r.n)
}
for (const r of await agg(`select industry_group v, count(*) n from companies where industry_group is not null group by 1`)) {
  facet('group', r.v, r.v, lower(r.v), {}, r.n)
}
for (const r of await agg(`select case when employees >= 250 then '250+' when employees >= 50 then '50–249' when employees >= 10 then '10–49'
                                when employees >= 5 then '5–9' else '1–4' end v, count(*) n from companies where employees >= 1 group by 1`)) {
  facet('band', r.v, r.v, lower(r.v), {}, r.n)
}
for (const r of await agg(`select case when founded_on > date('now', '-1 years') then 'Under 1 year' when founded_on > date('now', '-5 years') then '1–4 years'
                                when founded_on > date('now', '-11 years') then '5–10 years' else '10+ years' end v, count(*) n
                           from companies where founded_on is not null group by 1`)) {
  facet('age', r.v, r.v, lower(r.v), {}, r.n)
}
const stmts: InStatement[] = [{ sql: 'delete from search_facets', args: [] }]
for (let i = 0; i < facets.length; i += 200) {
  const chunk = facets.slice(i, i + 200)
  stmts.push({
    sql: `insert into search_facets (kind, value, label, key, digits, muni, region, lat, lon, zips, n)
          values ${chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?)').join(',')}`,
    args: chunk.flat(),
  })
}
const cellRows = (await agg('select cell, count(*) n from companies where cell is not null group by cell')).map(r => [Number(r.cell), Number(r.n)])
const sigRows = (await agg('select sig, count(*) n from companies group by sig')).map(r => [Number(r.sig), Number(r.n)])
stmts.push({ sql: 'delete from cell_list', args: [] })
for (let i = 0; i < cellRows.length; i += 400) {
  const chunk = cellRows.slice(i, i + 400)
  stmts.push({ sql: `insert into cell_list (cell, n) values ${chunk.map(() => '(?,?)').join(',')}`, args: chunk.flat() })
}
stmts.push({ sql: 'delete from sig_list', args: [] })
for (let i = 0; i < sigRows.length; i += 400) {
  const chunk = sigRows.slice(i, i + 400)
  stmts.push({ sql: `insert into sig_list (sig, n) values ${chunk.map(() => '(?,?)').join(',')}`, args: chunk.flat() })
}

// Also keep a copy in the repo, which the API falls back to if the tables can't be written
// (e.g. when Turso's monthly write limit is reached). Commit it after an import.
const FACET_KEYS = ['kind', 'value', 'label', 'key', 'digits', 'muni', 'region', 'lat', 'lon', 'zips', 'n']
await writeFile('server/summary.json', JSON.stringify({
  facets: facets.map(f => Object.fromEntries(FACET_KEYS.map((k, i) => [k, f[i]]))),
  sigs: sigRows,
  cells: cellRows,
}))
console.log('  Wrote server/summary.json (commit it so the deployed API has a fallback).')

try { await db.batch(stmts, 'write') }
catch (err) {
  console.warn(`  Could not write the summary tables (${(err as Error).message}). The API will use server/summary.json.`)
}
await db.execute('analyze').catch(() => {})

const { rows: [{ total }] } = await db.execute('select count(*) as total from companies')
db.close()

console.log(`✓ Imported ${n.toLocaleString('da-DK')} companies in ${Math.round((Date.now() - started) / 1000)}s: ${written.toLocaleString('da-DK')} new or changed, ${unchanged.toLocaleString('da-DK')} unchanged. The table now has ${Number(total).toLocaleString('da-DK')}.`)
if (skipped) console.log(`  Skipped ${skipped.toLocaleString('da-DK')} companies outside Denmark (Greenland, Faroe Islands) or without a postcode.`)
if (noGeo) console.log(`  ${noGeo} have no map position yet. Run \`npm run geo:postcodes\`, then import again.`)
