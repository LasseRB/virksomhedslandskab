// Your own notes and links per company, keyed by CVR. Stored in localStorage
// like the shortlist, so they stay in this browser.
import { useStorage } from '@vueuse/core'
import type { CompanyLink, CompanyNotes, LinkType } from '@/data/types'

const store = useStorage<Record<string, CompanyNotes>>('vl.companyNotes', {})

export const LINK_TYPES: { key: LinkType; label: string }[] = [
  { key: 'website', label: 'Website' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'other', label: 'Other' },
]
export const LINK_TYPE_LABEL = Object.fromEntries(LINK_TYPES.map(t => [t.key, t.label])) as Record<LinkType, string>

/** Adds https:// when missing. Returns null for text that isn't a usable web address. */
export function normalizeUrl(input: string): string | null {
  const s = input.trim()
  if (!s || /\s/.test(s)) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`
  try {
    const u = new URL(withScheme)
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.')) return null
    return u.href
  }
  catch {
    return null
  }
}

function host(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase() }
  catch { return '' }
}

/** Guesses the link type from the address: social sites by domain, everything else counts as a website. */
export function detectLinkType(input: string): LinkType {
  const h = host(normalizeUrl(input) ?? '')
  if (!h) return 'website'
  const is = (d: string) => h === d || h.endsWith(`.${d}`)
  if (is('linkedin.com') || h === 'lnkd.in') return 'linkedin'
  if (is('facebook.com') || h === 'fb.com' || h === 'fb.me') return 'facebook'
  if (is('instagram.com')) return 'instagram'
  return 'website'
}

/** Short text to show for a link: its label, or the address without https:// and www. */
export function linkText(l: CompanyLink) {
  if (l.label) return l.label
  return l.url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
}

const EMPTY: CompanyNotes = { note: '', links: [], updatedAt: '' }

export function useCompanyNotes() {
  function get(cvr: string): CompanyNotes {
    return store.value[cvr] ?? EMPTY
  }
  function has(cvr: string) {
    const n = store.value[cvr]
    return !!n && (!!n.note.trim() || n.links.length > 0)
  }
  function put(cvr: string, next: Omit<CompanyNotes, 'updatedAt'>) {
    if (!next.note && !next.links.length) {
      const { [cvr]: _removed, ...rest } = store.value
      store.value = rest
      return
    }
    store.value = { ...store.value, [cvr]: { ...next, updatedAt: new Date().toISOString() } }
  }

  function setNote(cvr: string, note: string) {
    put(cvr, { ...get(cvr), note })
  }
  function addLink(cvr: string, link: Omit<CompanyLink, 'id'>) {
    const cur = get(cvr)
    put(cvr, { ...cur, links: [...cur.links, { ...link, id: crypto.randomUUID() }] })
  }
  function updateLink(cvr: string, id: string, patch: Partial<Omit<CompanyLink, 'id'>>) {
    const cur = get(cvr)
    put(cvr, { ...cur, links: cur.links.map(l => (l.id === id ? { ...l, ...patch } : l)) })
  }
  function removeLink(cvr: string, id: string) {
    const cur = get(cvr)
    put(cvr, { ...cur, links: cur.links.filter(l => l.id !== id) })
  }
  /** First link of a type, e.g. the LinkedIn page you added. */
  function firstLink(cvr: string, type: LinkType) {
    return get(cvr).links.find(l => l.type === type)
  }

  return { notes: store, get, has, setNote, addLink, updateLink, removeLink, firstLink }
}

// Shortlist notes used to live on the shortlist entry. Copy them here once, so
// there's a single note per company whether or not it's on the shortlist.
if (typeof localStorage !== 'undefined' && !localStorage.getItem('vl.notesMigrated')) {
  try {
    const old = JSON.parse(localStorage.getItem('vl.shortlist') ?? '{}') as Record<string, { note?: string }>
    for (const [cvr, e] of Object.entries(old)) {
      if (e.note?.trim() && !store.value[cvr]?.note) {
        store.value = { ...store.value, [cvr]: { note: e.note, links: store.value[cvr]?.links ?? [], updatedAt: new Date().toISOString() } }
      }
    }
  }
  catch { /* unreadable old data: nothing to copy */ }
  localStorage.setItem('vl.notesMigrated', '1')
}
