// Real CVR data. The map list is ranked in the browser from static files (src/data/mapdata.ts);
// company details, search suggestions and new companies come from /api (server/api.ts → Turso).
import type { CompanyProvider } from './provider'
import type { Company, CompanyQuery, QueryResult, Suggestion } from './types'
import { DEFAULT_LIKED_GROUPS } from '../../shared/dk'
import { queryMap } from './mapdata'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error ?? `API ${res.status} on ${path}`)
  }
  return res.json()
}

const likedQs = () => DEFAULT_LIKED_GROUPS.map(g => `liked=${encodeURIComponent(g)}`).join('&')

export class ApiProvider implements CompanyProvider {
  readonly label = 'CVR data'
  private cache = new Map<string, Company>()

  // List rows are compact (no street, website or history), so they aren't cached; getCompany loads the full record.
  query(q: CompanyQuery): Promise<QueryResult> {
    return queryMap(q, q.liked ?? DEFAULT_LIKED_GROUPS)
  }

  async getCompany(cvr: string) {
    const hit = this.cache.get(cvr)
    if (hit) return hit
    const c = await request<Company>(`/company/${encodeURIComponent(cvr)}?${likedQs()}`).catch(() => undefined)
    if (c) this.cache.set(cvr, c)
    return c
  }

  suggest(text: string) {
    return request<Suggestion[]>(`/suggest?q=${encodeURIComponent(text)}`)
  }

  recent(days: number) {
    return request<Company[]>(`/recent?days=${days}&${likedQs()}`)
  }
}
