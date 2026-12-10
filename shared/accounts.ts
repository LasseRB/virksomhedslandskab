// Key figures from each company's latest annual report, as static files in public/accounts/.
// Written by `npm run accounts:export` (from data/accounts/accounts.ndjson, see scripts/accounts/),
// read by src/data/accounts.ts when a company card opens.
//
// One file per CVR number modulo SHARDS (public/accounts/<v>/<cvr % SHARDS>.json), each a map
// from CVR number to an AccountsRow. Amounts are in thousands of the report's currency.

export const SHARDS = 1000
export const shardOf = (cvr: number | string) => String(Number(cvr) % SHARDS).padStart(3, '0')

/** Field order of the figures arrays. */
export const FIGURES = ['revenue', 'grossProfit', 'operatingProfit', 'profit', 'equity', 'assets', 'employees', 'staffCosts'] as const
export type FigureKey = (typeof FIGURES)[number]

export interface AccountsRow {
  /** Period start and end, YYYY-MM-DD. */
  s: string
  e: string
  /** Currency when not DKK. */
  c?: string
  /** This year's figures in FIGURES order; null when not reported. Employees are a head count, the rest thousands. */
  f: (number | null)[]
  /** End of the comparison year and its figures, when the report has them. */
  pe?: string
  p?: (number | null)[]
}

export interface AccountsMeta { version: string, count: number }
