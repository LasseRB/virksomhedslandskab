// Provider backed by the /api endpoints (server/api.ts → Postgres with real CVR data).
import type { CompanyProvider } from './provider'
import type { Company, CompanyQuery, QueryResult, Suggestion } from './types'
import { DEFAULT_LIKED_GROUPS } from '../../shared/dk'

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

  // List rows leave out employee history, so they aren't cached; getCompany loads the full record.
  async query(q: CompanyQuery): Promise<QueryResult> {
    return request<QueryResult>('/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...q, liked: q.liked ?? DEFAULT_LIKED_GROUPS }),
    })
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
