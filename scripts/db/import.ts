// `npm run db:import` — loads data/cvr/companies.ndjson into Postgres (DATABASE_URL in .env).
// Creates the schema if needed and upserts by CVR number, so it is safe to re-run after each fetch.
// Coordinates come from the geocoder cache (data/geo/postcodes.json, see `npm run geo:postcodes`).
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import pg from 'pg'
import { industryGroupOf, isDanishPostcode, legalFormCode, regionOfKommune, sectionOf } from '../../shared/dk.ts'

// Optional input file; any other arguments (e.g. fetch options passed along by data:refresh) are ignored.
const INPUT = process.argv.slice(2).find(a => a.endsWith('.ndjson')) ?? 'data/cvr/companies.ndjson'
if (!process.env.DATABASE_URL) {
  console.error('Missing DATABASE_URL. Set it in .env (see .env.example).')
  process.exit(1)
}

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
  'region', 'lat', 'lon', 'geo_quality', 's_growth', 's_size', 's_age', 's_newly', 's_name', 's_legal',
  's_locations', 's_moved', 's_noweb', 's_b2c', 'cvr_updated_at',
]

function toRow(r: any): unknown[] {
  const p = r.zip ? postcodes[r.zip] : null
  const [lat, lon] = p ? jitter(r.cvr, p.lat, p.lon) : [null, null]
  const s = r.signals ?? {}
  return [
    r.cvr, r.name ?? `CVR ${r.cvr}`, r.previous_name, r.status, legalFormCode(r.legal_form), r.legal_form_name,
    r.founded_on, r.industry_db25, r.industry_name, industryGroupOf(r.industry_db25), sectionOf(r.industry_db25),
    r.employees_count, r.employees_period, r.employees_as_of, JSON.stringify(r.employee_history ?? []),
    r.website, !!r.ad_protected, r.street, r.zip, r.city, r.municipality_code, titleCase(r.municipality),
    regionOfKommune(r.municipality_code), lat, lon, p ? 'postcode' : null,
    !!s.growth, !!s.size, !!s.age, !!s.newly, !!s.name, !!s.legal, !!s.locations, !!s.moved, !!s.noweb, !!s.b2c,
    r.updated_at,
  ]
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
await client.query(await readFile('db/schema.sql', 'utf8'))

const updates = COLUMNS.filter(c => c !== 'cvr').map(c => `${c} = excluded.${c}`).join(', ')
async function flush(rows: unknown[][]) {
  if (!rows.length) return
  const values: unknown[] = []
  const tuples = rows.map((row) => {
    const start = values.length
    values.push(...row)
    return `(${row.map((_, i) => `$${start + i + 1}`).join(',')})`
  })
  await client.query(
    `insert into companies (${COLUMNS.join(',')}) values ${tuples.join(',')}
     on conflict (cvr) do update set ${updates}, imported_at = now()`,
    values,
  )
}

let batch: unknown[][] = []
let n = 0
let noGeo = 0
let skipped = 0
const started = Date.now()
for await (const line of createInterface({ input: createReadStream(INPUT), crlfDelay: Infinity })) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (!isDanishPostcode(r.zip)) { skipped++; continue }
  const row = toRow(r)
  if (row[23] === null) noGeo++
  batch.push(row)
  n++
  if (batch.length === 500) {
    await flush(batch)
    batch = []
    if (n % 10000 === 0) console.log(`  ${n.toLocaleString('da-DK')} rows`)
  }
}
await flush(batch)
await client.query('analyze companies')
await client.query('refresh materialized view search_facets')
const { rows: [{ total }] } = await client.query('select count(*)::int as total from companies')
await client.end()

console.log(`✓ Imported ${n.toLocaleString('da-DK')} companies in ${Math.round((Date.now() - started) / 1000)}s; the table now has ${total.toLocaleString('da-DK')}.`)
if (skipped) console.log(`  Skipped ${skipped.toLocaleString('da-DK')} companies outside Denmark (Greenland, Faroe Islands) or without a postcode.`)
if (noGeo) console.log(`  ${noGeo} have no map position yet. Run \`npm run geo:postcodes\`, then import again.`)
