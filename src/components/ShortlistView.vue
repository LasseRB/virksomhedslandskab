<script setup lang="ts">
import { MapPinIcon, ShieldAlertIcon, Trash2Icon } from '@lucide/vue'
import { computed, ref, watchEffect } from 'vue'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import LinkTypeIcon from './LinkTypeIcon.vue'
import { STATUS_LABELS, useAppState } from '@/composables/useAppState'
import { LINK_TYPE_LABEL, linkText, useCompanyNotes } from '@/composables/useCompanyNotes'
import { scoreTone, useCompanies } from '@/composables/useCompanies'
import { scoreCompany } from '@/data/provider'
import type { Company, ShortlistStatus } from '@/data/types'

const { shortlist, updateShortlist, toggleShortlist, activeProfile, selectedCvr, view, flyTarget } = useAppState()
const { provider } = useCompanies()
const { get: getNotes, setNote } = useCompanyNotes()
const TONE_TEXT = { strong: 'text-strong', possible: 'text-possible', low: 'text-low' }

const companies = ref<Record<string, Company>>({})
watchEffect(async () => {
  const out: Record<string, Company> = {}
  for (const cvr of Object.keys(shortlist.value)) {
    const c = await provider.getCompany(cvr)
    if (c) out[cvr] = c
  }
  companies.value = out
})

const statusFilter = ref<ShortlistStatus | 'all'>('all')
const rows = computed(() =>
  Object.values(shortlist.value)
    .filter(e => companies.value[e.cvr] && (statusFilter.value === 'all' || e.status === statusFilter.value))
    .map(e => ({ entry: e, company: companies.value[e.cvr], score: scoreCompany(companies.value[e.cvr], activeProfile.value.weights) }))
    .sort((a, b) => b.score - a.score),
)
const counts = computed(() => {
  const c: Record<string, number> = { all: 0 }
  for (const e of Object.values(shortlist.value)) { c.all++; c[e.status] = (c[e.status] ?? 0) + 1 }
  return c
})

function showOnMap(c: Company) {
  view.value = 'map'
  selectedCvr.value = c.cvr
  flyTarget.value = { lat: c.lat, lon: c.lon, zoom: 12, offset: true }
}
</script>

<template>
  <div class="flex h-full flex-col gap-3 overflow-hidden">
    <div class="flex flex-wrap gap-1.5">
      <Button
        v-for="s in (['all', ...Object.keys(STATUS_LABELS)] as const)" :key="s" size="sm" variant="outline" class="rounded-full"
        :class="statusFilter === s && 'bg-strong-bg border-strong-line text-strong'"
        @click="statusFilter = s as ShortlistStatus | 'all'"
      >
        {{ s === 'all' ? 'All' : STATUS_LABELS[s as ShortlistStatus] }} <span class="text-muted-foreground">{{ counts[s] ?? 0 }}</span>
      </Button>
    </div>

    <div v-if="!rows.length" class="text-muted-foreground grid flex-1 place-items-center rounded-2xl border border-dashed p-10 text-center text-sm">
      <p>No companies here yet. Open a company on the map and choose <b>Add to shortlist</b>.</p>
    </div>

    <div v-else class="flex-1 overflow-auto rounded-2xl border bg-card">
      <table class="w-full text-left text-[13px]">
        <thead class="text-muted-foreground bg-card sticky top-0 border-b text-xs">
          <tr>
            <th class="px-3 py-2 font-medium">Company</th>
            <th class="px-3 py-2 font-medium">{{ activeProfile.name }} score</th>
            <th class="px-3 py-2 font-medium">Status</th>
            <th class="w-[34%] px-3 py-2 font-medium">Note</th>
            <th class="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.entry.cvr" class="border-b align-top last:border-b-0">
            <td class="px-3 py-2.5">
              <div class="font-semibold">{{ r.company.name }}</div>
              <div class="text-muted-foreground text-xs">
                CVR {{ r.company.cvr }} · {{ r.company.city }} · {{ r.company.employees }} employees · {{ r.company.industryGroup }}
              </div>
              <div v-if="r.company.adProtected" class="text-sel mt-0.5 flex items-center gap-1 text-xs">
                <ShieldAlertIcon class="size-3.5" /> Advertising-protected: do not contact for marketing
              </div>
              <div v-if="getNotes(r.entry.cvr).links.length" class="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs">
                <a
                  v-for="l in getNotes(r.entry.cvr).links" :key="l.id" :href="l.url" target="_blank" rel="noopener noreferrer"
                  class="flex max-w-56 items-center gap-1 hover:underline" :title="`${LINK_TYPE_LABEL[l.type]}: ${l.url}`"
                >
                  <LinkTypeIcon :type="l.type" /><span class="truncate">{{ l.label || linkText(l) }}</span>
                </a>
              </div>
            </td>
            <td class="px-3 py-2.5 font-bold tabular-nums" :class="TONE_TEXT[scoreTone(r.score)]">{{ r.score }}</td>
            <td class="px-3 py-2.5">
              <select
                :value="r.entry.status"
                class="bg-background h-8 rounded-lg border px-2 text-[13px]"
                :aria-label="`Status for ${r.company.name}`"
                @change="updateShortlist(r.entry.cvr, { status: ($event.target as HTMLSelectElement).value as ShortlistStatus })"
              >
                <option v-for="(label, key) in STATUS_LABELS" :key="key" :value="key">{{ label }}</option>
              </select>
            </td>
            <td class="px-3 py-2.5">
              <Textarea
                :model-value="getNotes(r.entry.cvr).note" placeholder="Add a note…" class="min-h-9 text-[13px]" rows="1"
                :aria-label="`Note for ${r.company.name}`"
                @update:model-value="v => setNote(r.entry.cvr, String(v))"
              />
            </td>
            <td class="px-3 py-2.5">
              <div class="flex gap-1">
                <Button variant="outline" size="icon-sm" aria-label="Show on map" @click="showOnMap(r.company)"><MapPinIcon /></Button>
                <Button variant="outline" size="icon-sm" aria-label="Remove from shortlist" @click="toggleShortlist(r.entry.cvr)"><Trash2Icon /></Button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
