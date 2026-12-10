// Minimal parser for Danish annual reports in XBRL (Erhvervsstyrelsen's FSA taxonomy, plus IFRS
// for the large companies that report under it). It only reads the handful of key figures we show,
// for the report's own year and the year before.

/** Our field → element names, in order of preference. FSA first, then IFRS. */
const FIELDS = {
  revenue: ['Revenue', 'RevenueFromContractsWithCustomers'],
  grossProfit: ['GrossProfitLoss', 'GrossResult', 'GrossProfit'],
  operatingProfit: ['ProfitLossFromOrdinaryOperatingActivities', 'ProfitLossFromOperatingActivities'],
  profit: ['ProfitLoss'],
  staffCosts: ['EmployeeBenefitsExpense'],
  employees: ['AverageNumberOfEmployees'],
  equity: ['Equity'],
  assets: ['Assets'],
} as const
type Field = keyof typeof FIELDS
const INSTANT: Field[] = ['equity', 'assets']

export type Figures = Partial<Record<Field, number>>
export interface Parsed { currency?: string, cur: Figures, prev: Figures, prevEnd?: string }

interface Ctx { start?: string, end: string, instant: boolean, dims: boolean }

export function parseXbrl(xml: string, _start: string, end: string): Parsed | null {
  // Prefixes vary from file to file, so resolve them from the namespace declarations.
  const prefixes = new Set<string>()
  for (const m of xml.matchAll(/xmlns:([\w-]+)="([^"]+)"/g)) {
    if (/xbrl\.dcca\.dk\/fsa$/.test(m[2]) || /ifrs-full$/.test(m[2])) prefixes.add(m[1])
  }
  if (!prefixes.size) return null

  const contexts = new Map<string, Ctx>()
  for (const m of xml.matchAll(/<(?:[\w-]+:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?context>/g)) {
    const body = m[2]
    const dims = /<(?:[\w-]+:)?(segment|scenario)\b/.test(body)
    const instant = /<(?:[\w-]+:)?instant>\s*([\d-]+)/.exec(body)
    if (instant) { contexts.set(m[1], { end: instant[1], instant: true, dims }); continue }
    const s = /<(?:[\w-]+:)?startDate>\s*([\d-]+)/.exec(body)
    const e = /<(?:[\w-]+:)?endDate>\s*([\d-]+)/.exec(body)
    if (e) contexts.set(m[1], { start: s?.[1], end: e[1], instant: false, dims })
  }

  const units = new Map<string, string>()
  for (const m of xml.matchAll(/<(?:[\w-]+:)?unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?unit>/g)) {
    const measure = /<(?:[\w-]+:)?measure>\s*(?:[\w-]+:)?(\w+)/.exec(m[2])
    if (measure) units.set(m[1], measure[1])
  }

  const wanted = new Map<string, Field>()
  for (const [field, names] of Object.entries(FIELDS) as [Field, readonly string[]][]) {
    for (const n of names) if (!wanted.has(n)) wanted.set(n, field)
  }

  // field → period end → value (first, i.e. most preferred element, wins)
  const found = new Map<Field, Map<string, { rank: number, value: number }>>()
  let currency: string | undefined
  for (const m of xml.matchAll(/<([\w-]+):(\w+)\b([^>]*?)>([^<]*)</g)) {
    if (!prefixes.has(m[1])) continue
    const field = wanted.get(m[2])
    if (!field) continue
    const attrs = m[3]
    const ctxId = /contextRef="([^"]+)"/.exec(attrs)?.[1]
    const ctx = ctxId && contexts.get(ctxId)
    if (!ctx || ctx.dims || ctx.instant !== INSTANT.includes(field)) continue
    const value = Number(m[4].trim())
    if (!Number.isFinite(value) || m[4].trim() === '') continue
    if (field !== 'employees') {
      const unit = units.get(/unitRef="([^"]+)"/.exec(attrs)?.[1] ?? '')
      if (unit && /^[A-Z]{3}$/.test(unit)) currency ??= unit
    }
    const rank = FIELDS[field].indexOf(m[2] as never)
    let byEnd = found.get(field)
    if (!byEnd) found.set(field, byEnd = new Map())
    const old = byEnd.get(ctx.end)
    if (!old || rank < old.rank) byEnd.set(ctx.end, { rank, value })
  }
  if (!found.size) return null

  // The year before is the latest period end before this one (usually exactly a year earlier).
  let prevEnd: string | undefined
  for (const byEnd of found.values()) {
    for (const e of byEnd.keys()) if (e < end && (!prevEnd || e > prevEnd)) prevEnd = e
  }
  const cur: Figures = {}
  const prev: Figures = {}
  for (const [field, byEnd] of found) {
    const c = byEnd.get(end)
    if (c) cur[field] = c.value
    const p = prevEnd && byEnd.get(prevEnd)
    if (p) prev[field] = p.value
  }
  if (!Object.keys(cur).length) return null
  return { currency, cur, prev, prevEnd }
}
