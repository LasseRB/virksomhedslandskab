// The data layer. The UI only talks to a `CompanyProvider`, so the sample
// provider below can be swapped for a Supabase/CVR-backed one without UI changes.
//
// To add the real source: implement CompanyProvider in e.g. `supabase.ts`
// (calling a Postgres RPC that filters, scores with the given weights and
// limits server-side), then return it from `createProvider()` when
// VITE_DATA_SOURCE=supabase. See README.md and supabase/schema.sql.
import type {
  Company, CompanyQuery, Filter, QueryResult, ScoredCompany, SignalKey, Suggestion,
} from './types'
import {
  AGE_BANDS, DB25, EMPLOYEE_BANDS, INDUSTRY_GROUPS, LEGAL_FORMS, PLACES, SECTIONS, SIGNALS,
} from './reference'
import { companyAgeYears, generateSampleCompanies } from './sample'

export interface CompanyProvider {
  readonly label: string
  query(q: CompanyQuery): Promise<QueryResult>
  getCompany(cvr: string): Promise<Company | undefined>
  suggest(text: string): Promise<Suggestion[]>
  /** Recently founded or changed companies, newest first. */
  recent(days: number): Promise<Company[]>
}

export function scoreCompany(c: Company, weights: Partial<Record<SignalKey, number>>): number {
  let total = 0
  let hit = 0
  for (const { key } of SIGNALS) {
    const w = weights[key] ?? 0
    total += w
    if (c.signals[key]) hit += w
  }
  return total ? Math.round((hit / total) * 100) : 0
}

export const norm = (s: string) => s.toLowerCase().normalize('NFKD')
const digitsOnly = (s: string) => s.replace(/[.\s]/g, '')

function matchesFilter(c: Company, f: Filter): boolean {
  switch (f.kind) {
    case 'text': {
      const hay = norm([
        c.name, c.previousName, c.city, c.municipality, c.industryGroup, c.legalForm.code, c.legalForm.name,
        c.cvr, c.zip, c.industryDb25, c.industryName, c.website, ...c.contacts.map(p => p.name),
      ].filter(Boolean).join(' '))
      return hay.includes(norm(f.value))
    }
    case 'type': return c.legalForm.code === f.value
    case 'group': return c.industryGroup === f.value
    case 'code': return digitsOnly(c.industryDb25).startsWith(digitsOnly(f.value))
    case 'section': return c.industrySection === f.value
    case 'place': return c.city === f.value || c.municipality === f.value
  }
}

function matchesPresence(c: Company, p: string): boolean {
  switch (p) {
    case 'Has website': return !!c.website
    case 'No website': return !c.website
    case 'On LinkedIn': return !!c.linkedin
    case 'Not on LinkedIn': return !c.linkedin
    case 'Has contact from website': return c.contacts.some(x => x.source === 'Website')
    default: return true
  }
}

export class SampleProvider implements CompanyProvider {
  readonly label = 'Sample data'
  private companies: Company[]
  private byCvr: Map<string, Company>

  constructor(companies = generateSampleCompanies()) {
    this.companies = companies
    this.byCvr = new Map(companies.map(c => [c.cvr, c]))
  }

  async query(q: CompanyQuery): Promise<QueryResult> {
    const list: ScoredCompany[] = []
    for (const c of this.companies) {
      if (q.hideAdProtected && c.adProtected) continue
      if (!q.filters.every(f => matchesFilter(c, f))) continue
      if (q.employeeBands.length && !q.employeeBands.some((b) => {
        const band = EMPLOYEE_BANDS.find(x => x[0] === b)!
        return c.employees >= band[1] && c.employees <= band[2]
      })) continue
      if (q.regions.length && !q.regions.includes(c.region)) continue
      if (q.ageBands.length) {
        const age = companyAgeYears(c)
        if (!q.ageBands.some((a) => {
          const band = AGE_BANDS.find(x => x[0] === a)!
          return age >= band[1] && age < band[2]
        })) continue
      }
      if (!q.presence.every(p => matchesPresence(c, p))) continue
      list.push({ company: c, score: scoreCompany(c, q.weights) })
    }
    list.sort((a, b) => b.score - a.score || b.company.employees - a.company.employees)
    return {
      items: q.limit ? list.slice(0, q.limit) : list,
      total: list.length,
      datasetSize: this.companies.length,
    }
  }

  async getCompany(cvr: string) {
    return this.byCvr.get(cvr)
  }

  async recent(days: number) {
    const cutoff = days / 365.25
    return this.companies
      .filter(c => companyAgeYears(c) < cutoff)
      .sort((a, b) => b.foundedOn.localeCompare(a.foundedOn))
  }

  async suggest(text: string): Promise<Suggestion[]> {
    const raw = text.trim()
    const v = norm(raw)
    if (!v) return []
    const has = (s?: string) => !!s && norm(s).includes(v)
    const starts = (s: string) => (norm(s).startsWith(v) ? 0 : 1)
    const digits = digitsOnly(v)
    const count = (pred: (c: Company) => boolean) => this.companies.filter(pred).length
    const out: Suggestion[] = []

    // Legal forms (virksomhedsform)
    for (const t of LEGAL_FORMS) {
      if (has(t.code) || has(t.name)) {
        out.push({
          group: 'Company type (virksomhedsform)',
          label: t.code === t.name ? t.name : `${t.name} (${t.code})`,
          meta: `${count(c => c.legalForm.code === t.code)} companies`,
          filter: { kind: 'type', value: t.code, label: t.code },
        })
      }
    }

    // DB25 branchekoder: by digits prefix or by title text
    const isCodeQuery = /^\d{2,}$/.test(digits)
    const codePrefixHits = isCodeQuery ? Object.keys(DB25).filter(k => digitsOnly(k).startsWith(digits)) : []
    if (isCodeQuery && digits.length <= 4 && codePrefixHits.length > 1) {
      const pretty = digits.replace(/^(\d\d)(\d\d?)$/, '$1.$2')
      out.push({
        group: 'Branchekode (DB25)',
        label: `All codes starting with ${pretty}`,
        meta: `${count(c => digitsOnly(c.industryDb25).startsWith(digits))} companies`,
        filter: { kind: 'code', value: digits, label: `${pretty}…` },
      })
    }
    Object.entries(DB25)
      .filter(([k, t]) => (isCodeQuery && digitsOnly(k).startsWith(digits)) || has(t))
      .slice(0, 5)
      .forEach(([k, t]) => out.push({
        group: 'Branchekode (DB25)',
        label: `${k} ${t}`,
        meta: `${count(c => c.industryDb25 === k)} companies`,
        filter: { kind: 'code', value: k, label: `${k} ${t.split(' ').slice(0, 2).join(' ').replace(/[,;]$/, '')}…` },
      }))

    // Hovedafdeling
    Object.entries(SECTIONS)
      .filter(([k, t]) => has(t) || norm(k) === v)
      .slice(0, 2)
      .forEach(([k, t]) => out.push({
        group: 'Hovedafdeling',
        label: `${k} ${t}`,
        meta: `${count(c => c.industrySection === k)} companies`,
        filter: { kind: 'section', value: k, label: `${k} ${t.split(/[ ,]/)[0]}` },
      }))

    // Places (by, kommune, postnummer)
    const seen = new Set<string>()
    PLACES
      .filter(p => has(p.city) || has(p.municipality) || p.zip.startsWith(v))
      .sort((a, b) => Math.min(starts(a.city), starts(a.municipality)) - Math.min(starts(b.city), starts(b.municipality)))
      .forEach((p) => {
        if (seen.has(p.city) || seen.size >= 4) return
        seen.add(p.city)
        out.push({
          group: 'Places',
          label: p.city,
          meta: p.municipality === p.city ? `Kommune · ${p.region}` : `By i ${p.municipality} Kommune`,
          filter: { kind: 'place', value: p.city, label: p.city },
          flyTo: [p.lat, p.lon, 10.5],
        })
      })

    // Industry groups
    Object.keys(INDUSTRY_GROUPS)
      .filter(g => has(g) || Object.keys(INDUSTRY_GROUPS[g]).some(w => has(w)))
      .slice(0, 3)
      .forEach(g => out.push({
        group: 'Industries',
        label: g,
        meta: `${count(c => c.industryGroup === g)} companies`,
        filter: { kind: 'group', value: g, label: g },
      }))

    // Companies by name, former name or CVR
    this.companies
      .filter(c => has(c.name) || has(c.previousName) || c.cvr.startsWith(digits || '\u0000'))
      .sort((a, b) => starts(a.name) - starts(b.name))
      .slice(0, 5)
      .forEach(c => out.push({ group: 'Companies', label: c.name, meta: `${c.city} · CVR ${c.cvr}`, cvr: c.cvr }))

    out.push({
      group: '',
      label: `Search all fields for “${raw}”`,
      meta: 'Enter',
      filter: { kind: 'text', value: raw, label: raw },
    })
    return out
  }
}

let instance: CompanyProvider | undefined
export function createProvider(): CompanyProvider {
  if (instance) return instance
  const source = import.meta.env.VITE_DATA_SOURCE ?? 'sample'
  switch (source) {
    // case 'supabase': instance = new SupabaseProvider(...); break
    default:
      instance = new SampleProvider()
  }
  return instance
}
