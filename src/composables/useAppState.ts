// App-wide state. Profiles, shortlist and saved searches persist in
// localStorage for the MVP; they map to the plan's `scoring_profiles`,
// `shortlist` and `saved_searches` tables once Supabase is added.
import { useDark, useStorage } from '@vueuse/core'
import { computed, reactive, ref } from 'vue'
import { STARTER_PROFILES } from '@/data/reference'
import type {
  Filter, ScoringProfile, ShortlistEntry, ShortlistStatus,
} from '@/data/types'

const profiles = useStorage<ScoringProfile[]>('vl.profiles', structuredClone(STARTER_PROFILES))
const activeProfileId = useStorage('vl.activeProfile', 'branding')
const shortlist = useStorage<Record<string, ShortlistEntry>>('vl.shortlist', {})
const savedSearches = useStorage<{ id: string; name: string; filters: Filter[]; createdAt: string }[]>('vl.savedSearches', [])

const query = reactive({
  filters: [{ kind: 'type', value: 'ApS', label: 'ApS' }] as Filter[],
  employeeBands: [] as string[],
  profitBands: [] as string[],
  regions: [] as string[],
  ageBands: [] as string[],
  presence: [] as string[],
  hideAdProtected: true,
  // Visible map area, set by MapView; the list and map show the top companies inside it.
  bbox: undefined as [number, number, number, number] | undefined,
})

const selectedCvr = ref<string | null>(null)
// Set to move the map; MapView consumes it.
const flyTarget = ref<{ lat: number; lon: number; zoom: number; offset?: boolean } | null>(null)
const view = ref<'map' | 'shortlist' | 'new'>('map')
const isDark = useDark({ storageKey: 'vl.theme' })

export const STATUS_LABELS: Record<ShortlistStatus, string> = {
  new: 'New',
  researching: 'Researching',
  contacted: 'Contacted',
  client: 'Client',
  not_relevant: 'Not relevant',
}

export function useAppState() {
  const activeProfile = computed(
    () => profiles.value.find(p => p.id === activeProfileId.value) ?? profiles.value[0],
  )

  function upsertProfile(p: ScoringProfile) {
    const i = profiles.value.findIndex(x => x.id === p.id)
    if (i >= 0) profiles.value.splice(i, 1, p)
    else profiles.value.push(p)
  }
  function deleteProfile(id: string) {
    profiles.value = profiles.value.filter(p => p.id !== id)
    if (activeProfileId.value === id) activeProfileId.value = profiles.value[0]?.id
  }
  function resetProfiles() {
    profiles.value = structuredClone(STARTER_PROFILES)
    activeProfileId.value = 'branding'
  }

  function toggleShortlist(cvr: string) {
    if (shortlist.value[cvr]) {
      const { [cvr]: _removed, ...rest } = shortlist.value
      shortlist.value = rest
    }
    else {
      shortlist.value = { ...shortlist.value, [cvr]: { cvr, status: 'new', note: '', updatedAt: new Date().toISOString() } }
    }
  }
  function updateShortlist(cvr: string, patch: Partial<Pick<ShortlistEntry, 'status' | 'note'>>) {
    const e = shortlist.value[cvr]
    if (!e) return
    shortlist.value = { ...shortlist.value, [cvr]: { ...e, ...patch, updatedAt: new Date().toISOString() } }
  }

  function saveSearch(name: string) {
    savedSearches.value.push({ id: crypto.randomUUID(), name, filters: JSON.parse(JSON.stringify(query.filters)), createdAt: new Date().toISOString() })
  }

  return {
    profiles, activeProfileId, activeProfile, upsertProfile, deleteProfile, resetProfiles,
    shortlist, toggleShortlist, updateShortlist,
    savedSearches, saveSearch,
    query, selectedCvr, view, isDark, flyTarget,
  }
}
