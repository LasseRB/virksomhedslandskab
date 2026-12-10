// Ranks companies for the map in the browser, from the static files in public/map/ (see shared/mapdata.ts).
//
// A zoomed-in view loads the tiles it covers (complete and exact). A wide view (more than ~300,000
// companies, e.g. a large part of Denmark) uses
// the overview, the biggest companies of each signal combination in each region, which is enough to find the top
// prospects without downloading everything. Filters that need every company (text, branchekode, place,
// size, age, region, website) load all tiles once; the browser caches them.
import { COORD_SCALE, type MapMeta, type MapTile } from '../../shared/mapdata'
import { SIGNAL_BITS, sectionOf, type StoredSignal } from '../../shared/dk'
import { AGE_BANDS, EMPLOYEE_BANDS, GROSS_PROFIT_BANDS } from './reference'
import type { Company, CompanyQuery, QueryResult, ScoredCompany, SignalKey, Signals } from './types'

const BASE = '/map'
const MAX_ROWS = 2000
/** Views with more companies than this use the overview (about 7 MB of tiles, compressed). */
const WIDE_VIEW_COMPANIES = 300_000
const STORED = Object.keys(SIGNAL_BITS) as StoredSignal[]

/** A tile with CVR numbers decoded and a few derived columns. */
interface Tile extends MapTile { cvrAbs: number[] }

const norm = (s: string) => s.toLowerCase().normalize('NFKD')
const digitsOnly = (s: string) => s.replace(/[.\s]/g, '')

let metaPromise: Promise<MapMeta> | undefined
const tilePromises = new Map<string, Promise<Tile>>()

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`)
  if (!res.ok) throw new Error(`Couldn't load map data (${path}: ${res.status}).`)
  return res.json()
}
export function loadMeta() {
  metaPromise ??= getJson<MapMeta>('meta.json').catch((err) => { metaPromise = undefined; throw err })
  return metaPromise
}
function loadTile(meta: MapMeta, file: string): Promise<Tile> {
  const key = `v/${meta.version}/${file}`
  let p = tilePromises.get(key)
  if (!p) {
    p = getJson<MapTile>(key).then((t) => {
      const cvrAbs: number[] = new Array(t.cvr.length)
      let acc = 0
      for (let i = 0; i < t.cvr.length; i++) cvrAbs[i] = acc += t.cvr[i]
      return { ...t, cvrAbs }
    })
    p.catch(() => tilePromises.delete(key))
    tilePromises.set(key, p)
  }
  return p
}

const ymd = (d: number) => (d ? `${String(d).slice(0, 4)}-${String(d).slice(4, 6)}-${String(d).slice(6, 8)}` : '')
function yearsAgoYmd(years: number) {
  const now = new Date()
  const t = new Date(now.getFullYear() - Math.floor(years), now.getMonth(), now.getDate() - Math.round((years % 1) * 365))
  return t.getFullYear() * 10000 + (t.getMonth() + 1) * 100 + t.getDate()
}

export async function queryMap(q: CompanyQuery, liked: string[]): Promise<QueryResult> {
  const meta = await loadMeta()
  const limit = Math.min(q.limit || MAX_ROWS, MAX_ROWS)
  const bbox = q.bbox
  const inView = bbox
    ? meta.tiles.filter(([, w, s, e, n]) => e >= bbox[0] && w <= bbox[2] && n >= bbox[1] && s <= bbox[3])
    : meta.tiles
  const needsAll = q.filters.some(f => f.kind !== 'type' && f.kind !== 'group')
    || q.employeeBands.length > 0 || !!q.profitBands?.length || q.ageBands.length > 0 || q.regions.length > 0 || q.presence.length > 0
  const inViewCount = inView.reduce((a, t) => a + t[5], 0)
  const useOverview = inViewCount > WIDE_VIEW_COMPANIES && !needsAll
  const tiles = await Promise.all(useOverview
    ? [loadTile(meta, 'overview.json')]
    : inView.map(([id]) => loadTile(meta, `t/${id}.json`)))

  // --- Scores: depend only on the signal bits and industry fit, so precompute them per combination.
  const w = {} as Record<SignalKey, number>
  let total = 0
  for (const k of [...STORED, 'fit'] as SignalKey[]) total += w[k] = Math.max(0, Math.round(Number(q.weights[k] ?? 0)))
  const scoreOf = (sig: number, fit: boolean) => {
    if (!total) return 0
    let s = fit ? w.fit : 0
    for (const k of STORED) if (sig & SIGNAL_BITS[k]) s += w[k]
    return Math.round((100 * s) / total)
  }
  const s0 = new Int16Array(1024)
  const s1 = new Int16Array(1024)
  for (let sig = 0; sig < 1024; sig++) { s0[sig] = scoreOf(sig, false); s1[sig] = scoreOf(sig, true) }
  const likedIdx = new Set(liked.map(g => meta.groups.indexOf(g)).filter(i => i >= 0))

  // --- Filters, translated to dictionary indexes once.
  const tests: ((t: Tile, i: number) => boolean)[] = []
  for (const f of q.filters) {
    const v = String(f.value)
    switch (f.kind) {
      case 'type': { const i = meta.forms.findIndex(([code]) => code === v); tests.push((t, r) => t.f[r] === i); break }
      case 'group': { const i = meta.groups.indexOf(v); tests.push((t, r) => t.g[r] === i); break }
      case 'code': {
        const d = digitsOnly(v)
        const ok = new Set(meta.codes.map(([code], i) => (digitsOnly(code).startsWith(d) ? i : -1)).filter(i => i >= 0))
        tests.push((t, r) => ok.has(t.c[r]))
        break
      }
      case 'section': {
        const ok = new Set(meta.codes.map(([code], i) => (sectionOf(code) === v ? i : -1)).filter(i => i >= 0))
        tests.push((t, r) => ok.has(t.c[r]))
        break
      }
      case 'place': {
        const ci = meta.cities.indexOf(v)
        const m = meta.munis.indexOf(v)
        const zip = /^\d{4}$/.test(v) ? Number(v) : -2
        tests.push((t, r) => t.ci[r] === ci || t.m[r] === m || t.zip[r] === zip)
        break
      }
      case 'text': {
        const needle = norm(v)
        const digits = digitsOnly(v)
        const cityHit = new Set(meta.cities.map((c, i) => (norm(c).includes(needle) ? i : -1)).filter(i => i >= 0))
        const muniHit = new Set(meta.munis.map((c, i) => (norm(c).includes(needle) ? i : -1)).filter(i => i >= 0))
        const isNum = /^\d+$/.test(digits)
        tests.push((t, r) => norm(t.name[r]).includes(needle) || cityHit.has(t.ci[r]) || muniHit.has(t.m[r])
          || (isNum && (String(t.cvrAbs[r]).startsWith(digits) || String(t.zip[r]).startsWith(digits))))
        break
      }
    }
  }
  if (q.hideAdProtected) tests.push((t, r) => (t.fl[r] & 1) === 0)
  if (q.employeeBands.length) {
    const bands = EMPLOYEE_BANDS.filter(b => q.employeeBands.includes(b[0]))
    tests.push((t, r) => bands.some(([, a, z]) => t.e[r] >= a && t.e[r] <= z))
  }
  if (q.profitBands?.length) {
    const bands = GROSS_PROFIT_BANDS.filter(b => q.profitBands!.includes(b[0]))
    tests.push((t, r) => {
      const gp = t.gp?.[r]
      return gp != null && bands.some(([, a, z]) => gp >= a && gp <= z)
    })
  }
  if (q.regions.length) {
    const ok = new Set(q.regions.map(r => meta.regions.indexOf(r)))
    tests.push((t, r) => ok.has(meta.muniRegion[t.m[r]] ?? -1))
  }
  if (q.ageBands.length) {
    const ranges = AGE_BANDS.filter(b => q.ageBands.includes(b[0])).map(([, a, z]) => [yearsAgoYmd(Math.min(z, 500)), yearsAgoYmd(a)])
    tests.push((t, r) => t.d[r] > 0 && ranges.some(([from, to]) => t.d[r] > from && t.d[r] <= to))
  }
  for (const p of q.presence) {
    if (p === 'Has website') tests.push((t, r) => (t.fl[r] & 2) !== 0)
    else if (p === 'No website') tests.push((t, r) => (t.fl[r] & 2) === 0)
    else if (p === 'On LinkedIn' || p === 'Has contact from website') tests.push(() => false) // no such data yet
  }
  const [bw, bs, be, bn] = bbox ? bbox.map(x => Math.round(x * COORD_SCALE)) : [-Infinity, -Infinity, Infinity, Infinity]

  // --- Match and rank.
  const hitTile: number[] = []
  const hitRow: number[] = []
  const hitScore: number[] = []
  tiles.forEach((t, ti) => {
    rows: for (let r = 0; r < t.sig.length; r++) {
      const lat = t.lat[r]
      const lon = t.lon[r]
      if (lat < bs || lat > bn || lon < bw || lon > be) continue
      for (const test of tests) if (!test(t, r)) continue rows
      hitTile.push(ti)
      hitRow.push(r)
      hitScore.push((likedIdx.has(t.g[r]) ? s1 : s0)[t.sig[r]])
    }
  })
  const order = Array.from(hitTile.keys())
  order.sort((a, b) => hitScore[b] - hitScore[a]
    || tiles[hitTile[b]].e[hitRow[b]] - tiles[hitTile[a]].e[hitRow[a]]
    || tiles[hitTile[a]].cvrAbs[hitRow[a]] - tiles[hitTile[b]].cvrAbs[hitRow[b]])

  const items: ScoredCompany[] = order.slice(0, limit).map(k => ({
    company: toCompany(meta, tiles[hitTile[k]], hitRow[k], likedIdx),
    score: hitScore[k],
  }))
  return { items, total: order.length, totalIsMin: useOverview, datasetSize: meta.total }
}

function toCompany(meta: MapMeta, t: Tile, r: number, likedIdx: Set<number>): Company {
  const sig = t.sig[r]
  const signals = Object.fromEntries(STORED.map(k => [k, (sig & SIGNAL_BITS[k]) !== 0])) as unknown as Signals
  signals.fit = likedIdx.has(t.g[r])
  const [code, codeName] = meta.codes[t.c[r]] ?? ['', '']
  const [form, formName] = meta.forms[t.f[r]] ?? ['', '']
  const muni = meta.munis[t.m[r]] ?? ''
  return {
    cvr: String(t.cvrAbs[r]),
    name: t.name[r],
    legalForm: { code: form, name: formName || form },
    industryDb25: code,
    industryName: codeName || 'Unknown industry',
    industrySection: (code && sectionOf(code)) || '',
    industryGroup: meta.groups[t.g[r]] ?? 'Other services',
    street: '',
    zip: t.zip[r] ? String(t.zip[r]) : '',
    city: meta.cities[t.ci[r]] ?? '',
    municipality: muni,
    region: meta.regions[meta.muniRegion[t.m[r]]] ?? '',
    lat: t.lat[r] / COORD_SCALE,
    lon: t.lon[r] / COORD_SCALE,
    geoQuality: 'rough',
    foundedOn: ymd(t.d[r]),
    employees: Math.max(t.e[r], 0),
    employeesKnown: t.e[r] >= 0,
    employeeHistory: [],
    adProtected: (t.fl[r] & 1) !== 0,
    contacts: [],
    signals,
  }
}
