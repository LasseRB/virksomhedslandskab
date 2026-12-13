<script setup lang="ts">
import { SlidersHorizontalIcon, StickyNoteIcon, XIcon } from '@lucide/vue'
import { ref } from 'vue'
import LinkTypeIcon from './LinkTypeIcon.vue'
import SearchBox from './SearchBox.vue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useAppState } from '@/composables/useAppState'
import { initials, scoreTone, useCompanies } from '@/composables/useCompanies'
import { LINK_TYPE_LABEL, useCompanyNotes } from '@/composables/useCompanyNotes'
import { AGE_BANDS, EMPLOYEE_BANDS, GROSS_PROFIT_BANDS, PRESENCE, REGIONS } from '@/data/reference'
import type { FilterKind } from '@/data/types'

const { query, selectedCvr, flyTarget } = useAppState()
const { result, provider, error } = useCompanies()
const { get: getNotes } = useCompanyNotes()
/** One icon per link type you've added, so a row stays compact. */
const linkTypes = (cvr: string) => [...new Set(getNotes(cvr).links.map(l => l.type))]
const showFilters = ref(false)

const KIND_LABEL: Record<FilterKind, string> = {
  text: 'Text', type: 'Type', group: 'Industry', place: 'Place', code: 'Branchekode', section: 'Hovedafdeling',
}
const TONE_TEXT = { strong: 'text-strong', possible: 'text-possible', low: 'text-low' }

type ListKey = 'employeeBands' | 'profitBands' | 'regions' | 'ageBands' | 'presence'
const facets: { title: string; key: ListKey; options: string[] }[] = [
  { title: 'Employees', key: 'employeeBands', options: EMPLOYEE_BANDS.map(b => b[0]) },
  { title: 'Gross profit (latest annual report)', key: 'profitBands', options: GROSS_PROFIT_BANDS.map(b => b[0]) },
  { title: 'Region', key: 'regions', options: REGIONS },
  { title: 'Company age', key: 'ageBands', options: AGE_BANDS.map(b => b[0]) },
  { title: 'Online presence', key: 'presence', options: PRESENCE },
]
function toggle(key: ListKey, v: string) {
  const a = query[key]
  const i = a.indexOf(v)
  if (i >= 0) a.splice(i, 1)
  else a.push(v)
}
const activeFacetCount = () => facets.reduce((n, f) => n + query[f.key].length, 0)

function open(cvr: string, lat: number, lon: number) {
  selectedCvr.value = cvr
  flyTarget.value = { lat, lon, zoom: 11, offset: true }
}
const typeShort = (code: string) => (code === 'Enkeltmandsvirksomhed' ? 'Enkeltmands.' : code)
</script>

<template>
  <div class="bg-panel absolute top-3.5 left-3.5 z-10 flex max-h-[calc(100%-28px)] w-[340px] flex-col gap-2.5 rounded-2xl border p-3 shadow-lg backdrop-blur max-md:right-3.5 max-md:w-auto max-md:max-h-[46%]">
    <SearchBox />

    <div v-if="query.filters.length" class="flex flex-wrap gap-1.5">
      <span
        v-for="(f, i) in query.filters"
        :key="f.kind + f.value"
        class="bg-strong-bg border-strong-line text-strong inline-flex h-6.5 max-w-full items-center gap-1.5 overflow-hidden rounded-full border pr-1 pl-2.5 text-xs font-medium whitespace-nowrap"
      >
        <span class="text-muted-foreground font-normal">{{ KIND_LABEL[f.kind] }}</span>
        <span class="truncate">{{ f.label }}</span>
        <button class="grid size-5 place-items-center rounded-full hover:bg-black/5" :aria-label="`Remove filter ${f.label}`" @click="query.filters.splice(i, 1)">
          <XIcon class="size-3" />
        </button>
      </span>
    </div>

    <div class="flex items-center justify-between gap-2">
      <Button
        variant="outline" size="sm" :aria-pressed="showFilters"
        :class="showFilters && 'bg-strong-bg border-strong-line text-strong'"
        @click="showFilters = !showFilters"
      >
        <SlidersHorizontalIcon /> More filters<span v-if="activeFacetCount()" class="text-strong">· {{ activeFacetCount() }}</span>
      </Button>
      <label class="text-muted-foreground flex items-center gap-2 text-xs">
        <Checkbox v-model="query.hideAdProtected" />
        Hide advertising-protected
      </label>
    </div>

    <div v-if="showFilters" class="bg-background flex flex-col gap-2 rounded-xl border p-2.5">
      <div v-for="f in facets" :key="f.key" class="flex flex-col gap-1.5">
        <p class="text-muted-foreground text-[11px] font-semibold">{{ f.title }}</p>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="o in f.options" :key="o"
            class="h-6.5 rounded-full border px-2.5 text-[11px] font-medium"
            :class="query[f.key].includes(o) ? 'bg-strong-bg border-strong-line text-strong' : 'hover:bg-muted'"
            :aria-pressed="query[f.key].includes(o)"
            @click="toggle(f.key, o)"
          >
            {{ o }}
          </button>
        </div>
      </div>
    </div>

    <div class="flex items-center justify-between text-sm font-semibold">
      Top prospects
      <small class="text-muted-foreground text-xs font-normal">
        {{ result.total.toLocaleString('da-DK') }}{{ result.totalIsMin ? '+' : '' }} in view of {{ result.datasetSize.toLocaleString('da-DK') }}{{ provider.label === 'Sample data' ? ' sample' : '' }} companies
      </small>
    </div>

    <div class="-mx-1 flex min-h-0 flex-col gap-0.5 overflow-auto px-1">
      <button
        v-for="{ company: c, score } in result.items.slice(0, 50)"
        :key="c.cvr"
        class="flex w-full items-center gap-2.5 rounded-xl border border-transparent p-2 text-left"
        :class="selectedCvr === c.cvr ? 'bg-strong-bg border-strong-line' : 'hover:bg-muted'"
        @click="open(c.cvr, c.lat, c.lon)"
      >
        <span class="bg-muted grid size-8.5 shrink-0 place-items-center rounded-full border text-xs font-semibold" :class="TONE_TEXT[scoreTone(score)]">
          {{ initials(c.name) }}
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <b class="truncate text-[13px] font-semibold">{{ c.name }}</b>
          <small class="text-muted-foreground truncate text-[11.5px]">
            {{ c.city }} · {{ typeShort(c.legalForm.code) }} · {{ c.employees }} {{ c.employees === 1 ? 'employee' : 'employees' }}
          </small>
          <small
            v-if="getNotes(c.cvr).note.trim() || getNotes(c.cvr).links.length"
            class="text-foreground/80 mt-0.5 flex min-w-0 items-center gap-1 text-[11.5px]"
          >
            <LinkTypeIcon v-for="t in linkTypes(c.cvr)" :key="t" :type="t" :title="LINK_TYPE_LABEL[t]" />
            <StickyNoteIcon v-if="getNotes(c.cvr).note.trim()" class="text-possible size-3.5 shrink-0" aria-label="Has a note" />
            <span class="truncate italic">{{ getNotes(c.cvr).note.trim().split('\n')[0] }}</span>
          </small>
        </span>
        <span class="shrink-0 text-[13px] font-bold tabular-nums" :class="TONE_TEXT[scoreTone(score)]">{{ score }}</span>
      </button>
      <p v-if="error" class="text-sel px-1 py-2.5 text-[13px]">Couldn't load companies: {{ error }}</p>
      <p v-else-if="!result.items.length" class="text-muted-foreground px-1 py-2.5 text-[13px]">
        No companies match. Remove a filter or search for something else.
      </p>
    </div>
  </div>
</template>
