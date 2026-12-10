// `npm run map:export` — writes the static map files in public/map/ from data/cvr/companies.ndjson.
// Run it after each data refresh and commit public/map/ so Netlify serves the new data.
// See shared/mapdata.ts for the format.
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { isDanishPostcode } from '../../shared/dk.ts'
import { COORD_SCALE, type MapMeta, type MapTile } from '../../shared/mapdata.ts'
import { col, loadPostcodes, toRow } from '../db/rows.ts'

const INPUT = process.argv.slice(2).find(a => a.endsWith('.ndjson')) ?? 'data/cvr/companies.ndjson'
const OUT = 'public/map'
const MAX_PER_TILE = 12_000
const OVERVIEW_PER_SIG = 200 // per region

const postcodes = await loadPostcodes()

// Gross profit from the latest annual report (npm run accounts:fetch), when it has been fetched.
const ACCOUNTS = 'data/accounts/accounts.ndjson'
const TO_DKK: Record<string, number> = { DKK: 1, EUR: 7.46 }
const grossProfit = new Map<number, { end: string, gp: number }>()
if (existsSync(ACCOUNTS)) {
  for await (const line of createInterface({ input: createReadStream(ACCOUNTS), crlfDelay: Infinity })) {
    if (!line) continue
    let a
    try { a = JSON.parse(line) } catch { continue }
    const gp = a.cur?.grossProfit
    const rate = TO_DKK[a.currency ?? 'DKK']
    if (gp == null || !rate) continue
    const old = grossProfit.get(a.cvr)
    if (!old || a.end > old.end) grossProfit.set(a.cvr, { end: a.end, gp: Math.round((gp * rate) / 1000) })
  }
  console.log(`  ${grossProfit.size.toLocaleString('da-DK')} companies with gross profit from annual reports`)
}

function dict() {
  const index = new Map<string, number>()
  const values: string[] = []
  const id = (v: unknown) => {
    if (v == null || v === '') return -1
    const k = String(v)
    let i = index.get(k)
    if (i === undefined) { i = values.length; index.set(k, i); values.push(k) }
    return i
  }
  return { id, values }
}
const groups = dict()
const forms = dict()
const formNames = new Map<string, string>()
const codes = dict()
const codeNames = new Map<string, string>()
const cities = dict()
const munis = dict()
const regions = dict()
const muniRegion: number[] = []

type Rec = { cvr: number, name: string, lat: number, lon: number, sig: number, g: number, f: number, c: number, ci: number, m: number, e: number, d: number, fl: number, zip: number, gp: number | null }
const recs: Rec[] = []
const C = {
  cvr: col('cvr'), name: col('name'), lat: col('lat'), lon: col('lon'), sig: col('sig'), group: col('industry_group'),
  form: col('legal_form'), formName: col('legal_form_name'), code: col('industry_db25'), codeName: col('industry_name'),
  city: col('city'), muni: col('municipality'), region: col('region'), emp: col('employees'), founded: col('founded_on'),
  ad: col('ad_protected'), web: col('website'), zip: col('zip'),
}

let skipped = 0
for await (const line of createInterface({ input: createReadStream(INPUT), crlfDelay: Infinity })) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (!isDanishPostcode(r.zip)) { skipped++; continue }
  const row = toRow(r, postcodes)
  if (row[C.lat] == null) { skipped++; continue }
  const f = forms.id(row[C.form])
  if (row[C.formName]) formNames.set(String(row[C.form]), String(row[C.formName]))
  const c = codes.id(row[C.code])
  if (row[C.codeName]) codeNames.set(String(row[C.code]), String(row[C.codeName]))
  const m = munis.id(row[C.muni])
  if (m >= 0) muniRegion[m] = regions.id(row[C.region])
  recs.push({
    cvr: Number(row[C.cvr]),
    name: String(row[C.name]),
    lat: Math.round(Number(row[C.lat]) * COORD_SCALE),
    lon: Math.round(Number(row[C.lon]) * COORD_SCALE),
    sig: Number(row[C.sig]),
    g: groups.id(row[C.group]),
    f,
    c,
    ci: cities.id(row[C.city]),
    m,
    e: row[C.emp] == null ? -1 : Number(row[C.emp]),
    d: row[C.founded] ? Number(String(row[C.founded]).slice(0, 10).replaceAll('-', '')) : 0,
    fl: (row[C.ad] ? 1 : 0) | (row[C.web] ? 2 : 0),
    zip: Number(row[C.zip]) || 0,
    gp: grossProfit.get(Number(row[C.cvr]))?.gp ?? null,
  })
}
console.log(`  ${recs.length.toLocaleString('da-DK')} companies with a map position (${skipped.toLocaleString('da-DK')} skipped).`)

function columns(rows: Rec[]): MapTile {
  const sorted = [...rows].sort((a, b) => a.cvr - b.cvr)
  const t: MapTile = { cvr: [], name: [], lat: [], lon: [], sig: [], g: [], f: [], c: [], ci: [], m: [], e: [], d: [], fl: [], zip: [], gp: [] }
  let prev = 0
  for (const r of sorted) {
    t.cvr.push(r.cvr - prev)
    prev = r.cvr
    t.name.push(r.name)
    t.lat.push(r.lat); t.lon.push(r.lon); t.sig.push(r.sig); t.g.push(r.g); t.f.push(r.f); t.c.push(r.c)
    t.ci.push(r.ci); t.m.push(r.m); t.e.push(r.e); t.d.push(r.d); t.fl.push(r.fl); t.zip.push(r.zip); t.gp!.push(r.gp)
  }
  return t
}

// Split Denmark into tiles of at most MAX_PER_TILE companies (a quadtree, so dense cities get small tiles).
const tiles: { id: string, w: number, s: number, e: number, n: number, rows: Rec[] }[] = []
function split(rows: Rec[], w: number, s: number, e: number, n: number, id: string) {
  if (!rows.length) return
  if (rows.length <= MAX_PER_TILE || id.length >= 14) { tiles.push({ id: id || 'all', w, s, e, n, rows }); return }
  const mx = (w + e) / 2
  const my = (s + n) / 2
  const q: Rec[][] = [[], [], [], []]
  for (const r of rows) q[(r.lon >= mx ? 1 : 0) + (r.lat >= my ? 2 : 0)].push(r)
  split(q[0], w, s, mx, my, `${id}0`)
  split(q[1], mx, s, e, my, `${id}1`)
  split(q[2], w, my, mx, n, `${id}2`)
  split(q[3], mx, my, e, n, `${id}3`)
}
split(recs, 7.0 * COORD_SCALE, 54.0 * COORD_SCALE, 16.0 * COORD_SCALE, 58.0 * COORD_SCALE, '')

// Overview: the biggest companies of each signal combination in each region, so wide views of a
// region (not only of all Denmark) still show its top prospects.
const bySig = new Map<string, Rec[]>()
for (const r of recs) {
  const k = `${r.sig}:${muniRegion[r.m] ?? -1}`
  let list = bySig.get(k)
  if (!list) bySig.set(k, list = [])
  list.push(r)
}
const overview: Rec[] = []
for (const list of bySig.values()) {
  list.sort((a, b) => b.e - a.e || a.cvr - b.cvr)
  overview.push(...list.slice(0, OVERVIEW_PER_SIG))
}

// Write a new version folder, point meta.json at it, then remove older versions.
const version = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
const dir = `${OUT}/v/${version}`
await mkdir(`${dir}/t`, { recursive: true })
let bytes = 0
const write = async (path: string, data: unknown) => {
  const s = JSON.stringify(data)
  bytes += s.length
  await writeFile(path, s)
}
await write(`${dir}/overview.json`, columns(overview))
for (const t of tiles) await write(`${dir}/t/${t.id}.json`, columns(t.rows))
const meta: MapMeta = {
  version,
  total: recs.length,
  groups: groups.values,
  forms: forms.values.map(code => [code, formNames.get(code) ?? code]),
  codes: codes.values.map(code => [code, codeNames.get(code) ?? '']),
  cities: cities.values,
  munis: munis.values,
  regions: regions.values,
  muniRegion,
  tiles: tiles.map(t => [t.id, t.w / COORD_SCALE, t.s / COORD_SCALE, t.e / COORD_SCALE, t.n / COORD_SCALE, t.rows.length]),
  overviewPerSig: OVERVIEW_PER_SIG,
}
await write(`${OUT}/meta.json`, meta)
for (const name of await readdir(`${OUT}/v`)) {
  if (name !== version) await rm(`${OUT}/v/${name}`, { recursive: true })
}
for (const name of await readdir(OUT)) {
  if (/^\d{14}$/.test(name)) await rm(`${OUT}/${name}`, { recursive: true }) // older layout
}
console.log(`✓ Wrote ${tiles.length} tiles and an overview of ${overview.length.toLocaleString('da-DK')} companies to ${dir} (${(bytes / 1e6).toFixed(0)} MB before compression).`)
console.log('  Commit public/map/ and push so Netlify serves the new data.')
