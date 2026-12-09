// `npm run cvr:normalize -- [FILE]` — turns raw CVR records (from cvr:fetch) into flat
// company rows shaped like the `companies` + `company_signals` tables in supabase/schema.sql.
//
// Input:  the newest data/cvr/virksomhed-*.ndjson.gz, or the FILE you pass.
// Output: data/cvr/companies.ndjson (one JSON object per line) and a short summary.
//
// Options:
//   --include-inactive   Keep dissolved/bankrupt companies too (default: only active ones).
//
// CVR field names follow Erhvervsstyrelsen's documented record layout. Every lookup is
// defensive, so an unexpected field gives an empty value rather than a crash; check the
// "missing" counts in the summary after the first real run.
import { createReadStream, createWriteStream } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'include-inactive': { type: 'boolean', default: false } },
})

async function newestRaw() {
  const files = (await readdir('data/cvr').catch(() => [])).filter(f => /^virksomhed-.*\.ndjson\.gz$/.test(f)).sort()
  if (!files.length) {
    console.error('No raw CVR file found. Run `npm run cvr:fetch` first.')
    process.exit(1)
  }
  return `data/cvr/${files.at(-1)}`
}

const input = positionals[0] ?? await newestRaw()
const output = 'data/cvr/companies.ndjson'
const TODAY = new Date()
const YEAR_AGO = new Date(TODAY.getTime() - 365 * 24 * 3600 * 1000)
const ACTIVE = new Set(['NORMAL', 'AKTIV'])
const B2C_PREFIXES = ['47', '55', '56', '86', '93', '96'] // retail, hotels, restaurants, health, sport, personal services

const recent = (p) => {
  const from = p?.periode?.gyldigFra
  return !!from && new Date(from) >= YEAR_AGO
}
const current = list => (list ?? []).filter(x => !x?.periode?.gyldigTil)
const prettyCode = c => (c && /^\d{6}$/.test(String(c)) ? String(c).replace(/^(\d\d)(\d\d)(\d\d)$/, '$1.$2.$3') : c ?? null)

// Employee figures: prefer the most recent of monthly, quarterly and yearly counts.
function employees(v) {
  const m = v.virksomhedMetadata ?? {}
  const pick = (x) => {
    if (!x) return null
    if (typeof x.antalAnsatte === 'number') return x.antalAnsatte
    const iv = /ANTAL_(\d+)_/.exec(x.intervalKodeAntalAnsatte ?? '')
    return iv ? Number(iv[1]) : null
  }
  const stamp = x => (x ? `${x.aar ?? 0}-${String(x.maaned ?? (x.kvartal ? x.kvartal * 3 : 12)).padStart(2, '0')}` : '')
  const candidates = [
    { x: m.nyesteErstMaanedsbeskaeftigelse, period: 'month' },
    { x: m.nyesteMaanedsbeskaeftigelse, period: 'month' },
    { x: m.nyesteKvartalsbeskaeftigelse, period: 'quarter' },
    { x: m.nyesteAarsbeskaeftigelse, period: 'year' },
  ].filter(c => pick(c.x) !== null).sort((a, b) => stamp(b.x).localeCompare(stamp(a.x)))
  const best = candidates[0]
  return best ? { count: pick(best.x), period: best.period, asOf: stamp(best.x) } : { count: null, period: null, asOf: null }
}

const countOf = x => (typeof x?.antalAnsatte === 'number' ? x.antalAnsatte : Number(/ANTAL_(\d+)_/.exec(x?.intervalKodeAntalAnsatte ?? '')?.[1] ?? NaN))

// Monthly series, newest data first by source: ERST's current series, then the older CVR one.
function monthlySeries(v) {
  const byMonth = new Map()
  for (const list of [v.maanedsbeskaeftigelse, v.erstMaanedsbeskaeftigelse]) {
    for (const x of list ?? []) {
      const n = countOf(x)
      if (x.aar && x.maaned && Number.isFinite(n)) byMonth.set(x.aar * 12 + (x.maaned - 1), n)
    }
  }
  return [...byMonth.entries()].sort((a, b) => a[0] - b[0]) // [monthIndex, count]
}

// Yearly history for the card's chart: the last reported month of each year, else the yearly figure.
function employeeHistory(v, monthly) {
  const years = new Map()
  for (const x of v.aarsbeskaeftigelse ?? []) {
    const n = countOf(x)
    if (x.aar && Number.isFinite(n)) years.set(x.aar, n)
  }
  for (const [mi, n] of monthly) years.set(Math.floor(mi / 12), n)
  return [...years.entries()].sort((a, b) => a[0] - b[0]).slice(-5).map(([year, count]) => ({ year, count }))
}

// Growth: latest monthly figure vs. the one about a year earlier, only if the latest is recent.
function growthSignal(monthly) {
  if (!monthly.length) return false
  const nowIdx = TODAY.getFullYear() * 12 + TODAY.getMonth()
  const [lastIdx, last] = monthly.at(-1)
  if (nowIdx - lastIdx > 18) return false
  const before = monthly.filter(([mi]) => mi <= lastIdx - 11).at(-1)
  if (!before || lastIdx - before[0] > 15) return false
  const [, prev] = before
  return prev > 0 ? last / prev >= 1.3 : last >= 4
}

let outsideDk = 0
const missing = { name: 0, address: 0, industry: 0, founded: 0, employees: 0 }

function normalize(doc) {
  const v = doc.Vrvirksomhed ?? doc
  const m = v.virksomhedMetadata ?? {}
  const status = m.sammensatStatus ?? null
  const active = status ? ACTIVE.has(String(status).toUpperCase()) : current(v.livsforloeb).length > 0
  if (!active && !args['include-inactive']) return null

  const addr = m.nyesteBeliggenhedsadresse ?? {}
  // Leave out Greenland (39xx) and the Faroe Islands (3-digit postcodes).
  const zipN = Number(addr.postnummer)
  if (!(zipN >= 1000 && zipN <= 9999) || (zipN >= 3900 && zipN <= 3999)) { outsideDk++; return null }
  const names = (v.navne ?? []).slice().sort((a, b) => (a.periode?.gyldigFra ?? '').localeCompare(b.periode?.gyldigFra ?? ''))
  const latestName = names.at(-1)
  const previousName = names.length > 1 ? names.at(-2)?.navn : null
  const forms = v.virksomhedsform ?? []
  const addresses = v.beliggenhedsadresse ?? []
  const website = current(v.hjemmeside)[0]?.kontaktoplysning ?? null
  const emp = employees(v)
  const monthly = monthlySeries(v)
  const history = employeeHistory(v, monthly)
  const industry = prettyCode(m.nyesteHovedbranche?.branchekode)
  const foundedOn = m.stiftelsesDato ?? null
  const ageYears = foundedOn ? (TODAY - new Date(foundedOn)) / (365.25 * 24 * 3600 * 1000) : null

  if (!m.nyesteNavn?.navn) missing.name++
  if (!addr.postnummer) missing.address++
  if (!industry) missing.industry++
  if (!foundedOn) missing.founded++
  if (emp.count === null) missing.employees++

  return {
    cvr: String(v.cvrNummer),
    name: m.nyesteNavn?.navn ?? latestName?.navn ?? null,
    previous_name: previousName ?? null,
    status,
    legal_form: m.nyesteVirksomhedsform?.kortBeskrivelse ?? null,
    legal_form_name: m.nyesteVirksomhedsform?.langBeskrivelse ?? null,
    founded_on: foundedOn,
    industry_db25: industry,
    industry_name: m.nyesteHovedbranche?.branchetekst ?? null,
    employees_count: emp.count,
    employees_period: emp.period,
    employees_as_of: emp.asOf,
    employee_history: history,
    website,
    ad_protected: !!v.reklamebeskyttet,
    street: [addr.vejnavn, [addr.husnummerFra, addr.bogstavFra].filter(Boolean).join('')].filter(Boolean).join(' ') || null,
    zip: addr.postnummer ? String(addr.postnummer) : null,
    city: addr.postdistrikt ?? null,
    municipality_code: addr.kommune?.kommuneKode ?? null,
    municipality: addr.kommune?.kommuneNavn ?? null,
    // Coordinates come from the DAR geocoding step (not built yet): CVR addresses have none.
    lat: null,
    lon: null,
    geo_quality: null,
    updated_at: v.sidstOpdateret ?? null,
    signals: {
      growth: growthSignal(monthly),
      size: emp.count !== null && emp.count >= 5 && emp.count <= 49,
      age: ageYears !== null && ageYears >= 1 && ageYears < 5,
      newly: ageYears !== null && ageYears < 1,
      name: names.length > 1 && recent(latestName),
      legal: forms.length > 1 && recent(forms.slice().sort((a, b) => (a.periode?.gyldigFra ?? '').localeCompare(b.periode?.gyldigFra ?? '')).at(-1)),
      locations: (v.penheder ?? []).some(recent),
      moved: addresses.length > 1 && addresses.some(recent),
      noweb: !website,
      b2c: !!industry && B2C_PREFIXES.some(p => industry.startsWith(p)),
      fit: false, // set by the app from your own liked-industries list
    },
  }
}

const rl = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity })
const out = createWriteStream(output)
let read = 0
let kept = 0
let bad = 0
for await (const line of rl) {
  if (!line.trim()) continue
  read++
  let row
  try { row = normalize(JSON.parse(line)) }
  catch { bad++; continue }
  if (!row) continue
  kept++
  if (!out.write(JSON.stringify(row) + '\n')) await new Promise(r => out.once('drain', r))
}
out.end()
await new Promise(r => out.on('close', r))

console.log(`Read ${read.toLocaleString('da-DK')} records from ${input}`)
console.log(`✓ Wrote ${kept.toLocaleString('da-DK')} ${args['include-inactive'] ? '' : 'active '}companies to ${output}${bad ? ` (${bad} unreadable lines skipped)` : ''}`)
if (outsideDk) console.log(`  Left out ${outsideDk.toLocaleString('da-DK')} companies outside Denmark (Greenland, Faroe Islands) or without a postcode`)
console.log('  Missing values among kept companies:', Object.entries(missing).map(([k, n]) => `${k} ${n}`).join(', '))
