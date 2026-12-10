// Loads a company's key figures from its latest annual report (static files, see shared/accounts.ts).
import { FIGURES, shardOf, type AccountsMeta, type AccountsRow, type FigureKey } from '../../shared/accounts'

const BASE = '/accounts'

export type Figures = Partial<Record<FigureKey, number>>
export interface Accounts {
  start: string
  end: string
  currency: string
  /** Amounts in thousands; employees as a head count. */
  cur: Figures
  prev?: Figures
  prevEnd?: string
}

let meta: Promise<AccountsMeta | null> | undefined
const shards = new Map<string, Promise<Record<string, AccountsRow>>>()

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}/${path}`)
  if (!res.ok) throw new Error(`Couldn't load accounts (${path}: ${res.status}).`)
  return res.json()
}

const decode = (f: (number | null)[]) => {
  const out: Figures = {}
  FIGURES.forEach((k, i) => { if (f[i] != null) out[k] = f[i]! })
  return out
}

/** Null when the company has no annual report with figures (or the files aren't there). */
export async function getAccounts(cvr: string): Promise<Accounts | null> {
  meta ??= getJson<AccountsMeta>('meta.json').catch(() => { meta = undefined; return null })
  const m = await meta
  if (!m) return null
  const key = `v/${m.version}/${shardOf(cvr)}.json`
  let shard = shards.get(key)
  if (!shard) {
    shard = getJson<Record<string, AccountsRow>>(key)
    shard.catch(() => shards.delete(key))
    shards.set(key, shard)
  }
  const row = (await shard)[String(Number(cvr))]
  if (!row) return null
  return {
    start: row.s,
    end: row.e,
    currency: row.c ?? 'DKK',
    cur: decode(row.f),
    prev: row.p && decode(row.p),
    prevEnd: row.pe,
  }
}
