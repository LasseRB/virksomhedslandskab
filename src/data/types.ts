// Shared domain types. Field names follow the plan's Postgres `companies` table
// where they overlap, so a Supabase/CVR-backed provider can map rows 1:1.

export type SignalKey =
  | 'growth'
  | 'size'
  | 'age'
  | 'newly'
  | 'name'
  | 'legal'
  | 'locations'
  | 'moved'
  | 'noweb'
  | 'b2c'
  | 'fit'

export type Signals = Record<SignalKey, boolean>

export interface LegalForm {
  code: string // e.g. "ApS"
  name: string // e.g. "Anpartsselskab"
}

export interface Contact {
  name: string
  role: string
  source: 'CVR' | 'Website'
}

export interface LinkedInInfo {
  employeeRange: string
  rangeMatchesCvr: boolean
  websiteMatches: boolean
  monthsSinceLastPost: number
  followers: number
}

export interface Company {
  cvr: string
  name: string
  previousName?: string
  legalForm: LegalForm
  industryDb25: string
  industryName: string
  industrySection: string // hovedafdeling letter
  industryGroup: string // readable group, e.g. "Restaurants and cafés"
  street: string
  zip: string
  city: string
  municipality: string
  region: string
  lat: number
  lon: number
  geoQuality: 'exact' | 'rough'
  movedFrom?: [number, number] // [lat, lon] of previous address
  foundedOn: string // ISO date
  employees: number
  employeesKnown?: boolean // false when CVR has no employee figure
  employeesAsOf?: string // e.g. '2026-06'
  employeeHistory: { year: number; count: number }[]
  website?: string
  websiteSource?: 'CVR' | 'Domain check'
  adProtected: boolean
  contacts: Contact[]
  linkedin?: LinkedInInfo
  signals: Signals
}

export type FilterKind = 'text' | 'type' | 'group' | 'code' | 'section' | 'place'

export interface Filter {
  kind: FilterKind
  value: string
  label: string
}

export interface CompanyQuery {
  filters: Filter[]
  employeeBands: string[]
  /** Gross profit bands (GROSS_PROFIT_BANDS); only the static map data supports it. */
  profitBands?: string[]
  regions: string[]
  ageBands: string[]
  presence: string[]
  hideAdProtected: boolean
  weights: Partial<Record<SignalKey, number>>
  limit?: number
  /** Visible map area [west, south, east, north]; omitted means everywhere. */
  bbox?: [number, number, number, number]
  /** Industry groups that count as "Industry fit". */
  liked?: string[]
}

export interface ScoredCompany {
  company: Company
  score: number
}

export interface QueryResult {
  items: ScoredCompany[]
  total: number // matches before `limit`
  /** True when `total` is a lower bound (the server stopped counting at the limit). */
  totalIsMin?: boolean
  datasetSize: number
}

export interface Suggestion {
  group: string
  label: string
  meta: string
  // Either a filter to add, or a company to open.
  filter?: Filter
  cvr?: string
  flyTo?: [number, number, number] // lat, lon, zoom
}

export interface ScoringProfile {
  id: string
  name: string
  weights: Partial<Record<SignalKey, number>>
  builtIn?: boolean
}

export type ShortlistStatus = 'new' | 'researching' | 'contacted' | 'client' | 'not_relevant'

export type LinkType = 'website' | 'linkedin' | 'facebook' | 'instagram' | 'other'

export interface CompanyLink {
  id: string
  type: LinkType
  url: string
  /** Optional text to show instead of the address. */
  label?: string
}

/** Your own notes and links for a company, keyed by CVR. */
export interface CompanyNotes {
  note: string
  links: CompanyLink[]
  updatedAt: string
}

export interface ShortlistEntry {
  cvr: string
  status: ShortlistStatus
  note: string
  updatedAt: string
}
