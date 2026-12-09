// Danish reference mappings shared by the import scripts, the API and the app.
// No imports and only erasable TypeScript, so Node can run it directly.

/** Kommune code → region. */
export function regionOfKommune(code: number | null | undefined): string | null {
  if (!code) return null
  const hovedstaden = [101, 147, 151, 153, 155, 157, 159, 161, 163, 165, 167, 169, 173, 175, 183, 185, 187, 190, 201, 210, 217, 219, 223, 230, 240, 250, 260, 270, 400, 411]
  const sjaelland = [253, 259, 265, 269, 306, 316, 320, 326, 329, 330, 336, 340, 350, 360, 370, 376, 390]
  const syddanmark = [410, 420, 430, 440, 450, 461, 479, 480, 482, 492, 510, 530, 540, 550, 561, 563, 573, 575, 580, 607, 621, 630]
  const midtjylland = [615, 657, 661, 665, 671, 706, 707, 710, 727, 730, 740, 741, 746, 751, 756, 760, 766, 779, 791]
  const nordjylland = [773, 787, 810, 813, 820, 825, 840, 846, 849, 851, 860]
  if (hovedstaden.includes(code)) return 'Hovedstaden'
  if (sjaelland.includes(code)) return 'Sjælland'
  if (syddanmark.includes(code)) return 'Syddanmark'
  if (midtjylland.includes(code)) return 'Midtjylland'
  if (nordjylland.includes(code)) return 'Nordjylland'
  return null
}

/** CVR's short legal-form codes → the labels the app uses. */
const LEGAL_FORMS: Record<string, string> = {
  'APS': 'ApS',
  'A/S': 'A/S',
  'ENK': 'Enkeltmandsvirksomhed',
  'I/S': 'I/S',
  'K/S': 'K/S',
  'P/S': 'P/S',
  'AMBA': 'A.m.b.A.',
  'A.M.B.A.': 'A.m.b.A.',
  'IVS': 'IVS',
  'FOR': 'Forening',
  'FMA': 'F.m.b.A.',
  'SMA': 'S.m.b.A.',
  'FON': 'Fond',
  'ERF': 'Erhvervsdrivende fond',
}
export function legalFormCode(cvrShort: string | null | undefined): string {
  if (!cvrShort) return 'Ukendt'
  return LEGAL_FORMS[cvrShort.toUpperCase()] ?? cvrShort
}

/** Readable industry groups, by DB25 code prefix (first match wins). */
export const INDUSTRY_GROUP_PREFIXES: [string, string[]][] = [
  ['Restaurants and cafés', ['56', '10.71']],
  ['Hospitality', ['55']],
  ['Retail', ['47']],
  ['Wholesale', ['46']],
  ['Health and beauty', ['86', '87', '96.2']],
  ['Fitness', ['93', '85.51']],
  ['Construction and trades', ['41', '42', '43']],
  ['IT and software', ['62', '63']],
  ['Media and creative', ['58', '59', '60', '74', '90']],
  ['Professional services', ['69', '70', '71', '72', '73', '78', '82']],
  ['Real estate', ['68']],
  ['Finance and holding', ['64', '65', '66']],
  ['Transport and logistics', ['49', '50', '51', '52', '53']],
  ['Education', ['85']],
  ['Agriculture and fishing', ['01', '02', '03']],
  ['Manufacturing', ['10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33']],
]
export const INDUSTRY_GROUP_NAMES = [...INDUSTRY_GROUP_PREFIXES.map(g => g[0]), 'Other services']

export function industryGroupOf(code: string | null | undefined): string {
  if (!code) return 'Other services'
  for (const [name, prefixes] of INDUSTRY_GROUP_PREFIXES) {
    if (prefixes.some(p => code.startsWith(p))) return name
  }
  return 'Other services'
}

/** DB25 code → hovedafdeling letter (NACE rev. 2.1 sections). */
export function sectionOf(code: string | null | undefined): string | null {
  if (!code) return null
  const n = Number(code.slice(0, 2))
  if (n <= 3) return 'A'
  if (n <= 9) return 'B'
  if (n <= 33) return 'C'
  if (n === 35) return 'D'
  if (n <= 39) return 'E'
  if (n <= 43) return 'F'
  if (n <= 47) return 'G'
  if (n <= 53) return 'H'
  if (n <= 56) return 'I'
  if (n <= 60) return 'J'
  if (n <= 63) return 'K'
  if (n <= 66) return 'L'
  if (n === 68) return 'M'
  if (n <= 75) return 'N'
  if (n <= 82) return 'O'
  if (n === 84) return 'P'
  if (n === 85) return 'Q'
  if (n <= 88) return 'R'
  if (n <= 93) return 'S'
  if (n <= 96) return 'T'
  return 'U'
}

export const B2C_GROUPS = ['Restaurants and cafés', 'Retail', 'Health and beauty', 'Hospitality', 'Fitness']
export const DEFAULT_LIKED_GROUPS = ['Restaurants and cafés', 'Retail', 'Hospitality', 'Health and beauty']

/**
 * True for Danish postcodes (1000–9999) outside Greenland (39xx). CVR also holds companies in
 * Greenland and the Faroe Islands (3-digit postcodes), which this app leaves out.
 */
export function isDanishPostcode(zip: string | number | null | undefined): boolean {
  const n = Number(zip)
  return Number.isInteger(n) && n >= 1000 && n <= 9999 && !(n >= 3900 && n <= 3999)
}

/** Bit per stored prospect signal, packed into the `sig` column. `fit` is computed per request. */
export const SIGNAL_BITS = {
  growth: 1, size: 2, age: 4, newly: 8, name: 16, legal: 32, locations: 64, moved: 128, noweb: 256, b2c: 512,
} as const
export type StoredSignal = keyof typeof SIGNAL_BITS

/**
 * Grid square of about 11 × 12 km (0.1° latitude × 0.2° longitude) covering Denmark, used to read
 * only the companies near a map view. Returns null outside the grid.
 */
export const CELL = { lat0: 54.0, lat1: 58.0, lon0: 7.0, lon1: 16.0, dLat: 0.1, dLon: 0.2 }
export function cellOf(lat: number | null | undefined, lon: number | null | undefined): number | null {
  if (lat == null || lon == null) return null
  if (lat < CELL.lat0 || lat >= CELL.lat1 || lon < CELL.lon0 || lon >= CELL.lon1) return null
  return Math.floor((lat - CELL.lat0) / CELL.dLat) * 100 + Math.floor((lon - CELL.lon0) / CELL.dLon)
}
/** All grid squares touching a bounding box [west, south, east, north]. */
export function cellsInBbox([w, s, e, n]: [number, number, number, number]): number[] {
  const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b)
  const r0 = Math.floor((clamp(s, CELL.lat0, CELL.lat1 - 1e-9) - CELL.lat0) / CELL.dLat)
  const r1 = Math.floor((clamp(n, CELL.lat0, CELL.lat1 - 1e-9) - CELL.lat0) / CELL.dLat)
  const c0 = Math.floor((clamp(w, CELL.lon0, CELL.lon1 - 1e-9) - CELL.lon0) / CELL.dLon)
  const c1 = Math.floor((clamp(e, CELL.lon0, CELL.lon1 - 1e-9) - CELL.lon0) / CELL.dLon)
  const out: number[] = []
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * 100 + c)
  return out
}

const LEGAL_WORDS = new Set(['aps', 'as', 'is', 'ks', 'ps', 'ivs', 'smba', 'amba', 'fmba', 'iværksætterselskab'])
/** Lower-cased words of a company name for prefix search (legal-form suffixes and 1-letter bits left out). */
export function nameWords(name: string | null | undefined): string[] {
  if (!name) return []
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 && !LEGAL_WORDS.has(w))
  return [...new Set(words)].slice(0, 8)
}
