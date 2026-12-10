// Format of the static map files in public/map/ (written by `npm run map:export`, read by the browser).
//
// The map ranks companies in the browser instead of in the database: Turso is slow at reading
// thousands of scattered rows, but the compact data for all of Denmark is only ~20 MB, served
// compressed from Netlify's CDN and cached by the browser.
//
//   public/map/meta.json             MapMeta: dictionaries, tile list, the current data version
//   public/map/v/<version>/overview.json  MapTile: the 200 biggest companies of each signal combination in each region,
//                                    enough to rank the whole country without loading every tile
//   public/map/v/<version>/t/<id>.json MapTile: all companies in one tile (at most ~12,000)

export interface MapMeta {
  version: string
  total: number
  groups: string[]
  forms: [code: string, name: string][]
  codes: [code: string, name: string][]
  cities: string[]
  munis: string[]
  regions: string[]
  /** Region index for each municipality index. */
  muniRegion: number[]
  /** [id, west, south, east, north, companies] */
  tiles: [string, number, number, number, number, number][]
  /** Overview companies per signal combination and region. */
  overviewPerSig: number
}

/** Columnar rows; all arrays have the same length. */
export interface MapTile {
  /** CVR numbers, delta-encoded (each value is the difference to the previous one; rows sorted by CVR). */
  cvr: number[]
  name: string[]
  /** Latitude and longitude × 100,000. */
  lat: number[]
  lon: number[]
  sig: number[]
  /** Index into meta.groups / forms / codes / cities / munis (-1 = none). */
  g: number[]
  f: number[]
  c: number[]
  ci: number[]
  m: number[]
  /** Employees, -1 when unknown. */
  e: number[]
  /** Founded as yyyymmdd, 0 when unknown. */
  d: number[]
  /** Bit 1: advertising-protected, bit 2: has a website. */
  fl: number[]
  zip: number[]
  /** Gross profit (bruttofortjeneste) in thousands of DKK from the latest annual report, null when unknown.
   * Missing in files exported before annual reports were added. */
  gp?: (number | null)[]
}

export const COORD_SCALE = 100_000
