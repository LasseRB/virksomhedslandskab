// Turns a normalized CVR record (data/cvr/companies.ndjson) into a database row. Shared by
// `npm run db:import` and `npm run map:export` so both produce the same values.
import { readFile } from 'node:fs/promises'
import { SIGNAL_BITS, cellOf, industryGroupOf, legalFormCode, regionOfKommune, sectionOf } from '../../shared/dk.ts'

export type Value = string | number | null
export type Postcodes = Record<string, { lat: number, lon: number } | null>

/** Postcode centres from the geocoder cache (data/geo/postcodes.json, see `npm run geo:postcodes`). */
export async function loadPostcodes(): Promise<Postcodes> {
  return JSON.parse(await readFile('data/geo/postcodes.json', 'utf8').catch(() => '{}'))
}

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

export const COLUMNS = [
  'cvr', 'name', 'previous_name', 'status', 'legal_form', 'legal_form_name', 'founded_on', 'industry_db25',
  'industry_name', 'industry_group', 'industry_section', 'employees', 'employees_period', 'employees_as_of',
  'employee_history', 'website', 'ad_protected', 'street', 'zip', 'city', 'municipality_code', 'municipality',
  'region', 'lat', 'lon', 'cell', 'geo_quality', 'sig', 'cvr_updated_at',
] as const
export const col = (name: typeof COLUMNS[number]) => COLUMNS.indexOf(name)

export function toRow(r: any, postcodes: Postcodes): Value[] {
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
