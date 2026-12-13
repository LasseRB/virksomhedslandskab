<script setup lang="ts">
import {
  BookmarkIcon, DownloadIcon, GlobeIcon, MoonIcon, SaveIcon, SlidersHorizontalIcon, SparklesIcon, SunIcon,
} from '@lucide/vue'
import { ref } from 'vue'
import CompanyCard from '@/components/CompanyCard.vue'
import MapView from '@/components/MapView.vue'
import NewCompaniesView from '@/components/NewCompaniesView.vue'
import ProfileEditor from '@/components/ProfileEditor.vue'
import ProspectPanel from '@/components/ProspectPanel.vue'
import ShortlistView from '@/components/ShortlistView.vue'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppState } from '@/composables/useAppState'
import { useCompanies } from '@/composables/useCompanies'
import { useCompanyNotes } from '@/composables/useCompanyNotes'
import { exportCsv } from '@/lib/csv'

const { profiles, activeProfileId, activeProfile, view, isDark, saveSearch, savedSearches, query, shortlist } = useAppState()
const { result, provider } = useCompanies()
const { notes } = useCompanyNotes()
const editorOpen = ref(false)

const NAV = [
  { id: 'map', label: 'Map', icon: GlobeIcon },
  { id: 'shortlist', label: 'Shortlist', icon: BookmarkIcon },
  { id: 'new', label: 'New companies', icon: SparklesIcon },
] as const

const TITLES = { map: 'Prospect map', shortlist: 'Shortlist', new: 'New companies' }

function onSaveSearch() {
  const name = window.prompt('Name this search', query.filters.map(f => f.label).join(', ') || 'All companies')
  if (name) saveSearch(name)
}
function applySaved(id: string) {
  const s = savedSearches.value.find(x => x.id === id)
  if (s) query.filters = JSON.parse(JSON.stringify(s.filters))
}
</script>

<template>
  <TooltipProvider :delay-duration="200">
    <div class="bg-stage flex h-screen">
      <nav class="bg-background flex w-15 shrink-0 flex-col items-center gap-1.5 border-r pt-17 pb-3.5 max-md:hidden" aria-label="Sections">
        <Tooltip v-for="n in NAV" :key="n.id">
          <TooltipTrigger as-child>
            <button
              class="grid size-10 place-items-center rounded-xl"
              :class="view === n.id ? 'bg-strong-bg text-strong' : 'text-muted-foreground hover:bg-strong-bg hover:text-strong'"
              :aria-label="n.label" :aria-current="view === n.id ? 'page' : undefined"
              @click="view = n.id"
            >
              <component :is="n.icon" class="size-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">{{ n.label }}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger as-child>
            <button class="text-muted-foreground hover:bg-strong-bg hover:text-strong grid size-10 place-items-center rounded-xl" aria-label="Scoring profiles" @click="editorOpen = true">
              <SlidersHorizontalIcon class="size-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Scoring profiles</TooltipContent>
        </Tooltip>
      </nav>

      <div class="flex min-w-0 flex-1 flex-col">
        <header class="bg-background flex flex-wrap items-center gap-5.5 border-b px-5">
          <div class="flex items-center gap-2.5 py-3 text-[15px] font-semibold">
            <div class="grid size-7 place-items-center rounded-lg bg-yellow-400 font-bold text-zinc-900">V</div>
            Virksomhedslandskabet
          </div>
          <div class="flex gap-5 max-md:order-last max-md:w-full max-md:gap-4">
            <button
              v-for="n in NAV" :key="n.id"
              class="border-b-2 py-4 text-sm max-md:py-2.5"
              :class="view === n.id ? 'border-strong text-foreground' : 'text-muted-foreground border-transparent hover:text-foreground'"
              @click="view = n.id"
            >
              {{ n.label }}<span v-if="n.id === 'shortlist' && Object.keys(shortlist).length" class="text-muted-foreground"> · {{ Object.keys(shortlist).length }}</span>
            </button>
          </div>
          <div class="ml-auto flex items-center gap-3">
            <Button variant="outline" size="icon" :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'" @click="isDark = !isDark">
              <SunIcon v-if="isDark" /><MoonIcon v-else />
            </Button>
            <div class="grid size-8 place-items-center rounded-full bg-orange-600 text-[13px] font-semibold text-white">L</div>
          </div>
        </header>

        <div class="flex flex-wrap items-center gap-2.5 px-5 pt-3.5 pb-2.5">
          <h1 class="text-2xl leading-tight font-semibold tracking-tight">{{ TITLES[view] }}</h1>
          <div class="flex flex-wrap gap-1.5" role="group" aria-label="Scoring profile">
            <Button
              v-for="p in profiles" :key="p.id" variant="outline" size="sm" class="rounded-full"
              :aria-pressed="p.id === activeProfileId"
              :class="p.id === activeProfileId && 'bg-strong-bg border-strong-line text-strong'"
              @click="activeProfileId = p.id"
            >
              {{ p.name }}
            </Button>
            <Button variant="ghost" size="sm" class="rounded-full" @click="editorOpen = true">
              <SlidersHorizontalIcon /> Edit weights
            </Button>
          </div>
          <div v-if="view === 'map'" class="ml-auto flex items-center gap-2">
            <select
              v-if="savedSearches.length"
              class="bg-background h-8 rounded-lg border px-2 text-[13px]"
              aria-label="Saved searches"
              @change="applySaved(($event.target as HTMLSelectElement).value); ($event.target as HTMLSelectElement).value = ''"
            >
              <option value="">Saved searches…</option>
              <option v-for="s in savedSearches" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <Button variant="outline" @click="onSaveSearch"><SaveIcon /> Save search</Button>
            <Button @click="exportCsv(result.items, activeProfile.name, notes)"><DownloadIcon /> Export CSV</Button>
          </div>
        </div>

        <main class="relative mx-5 mb-5 flex-1 overflow-hidden max-md:mx-2.5 max-md:mb-2.5" :class="view === 'map' && 'rounded-2xl border'">
          <div v-show="view === 'map'" class="absolute inset-0">
            <MapView :left-inset="360" />
            <ProspectPanel />
            <div class="bg-panel text-muted-foreground absolute top-3.5 right-14 z-10 flex flex-col gap-1.5 rounded-2xl border px-3 py-2.5 text-[11.5px] shadow-lg max-md:hidden">
              <b class="text-foreground font-semibold">{{ activeProfile.name }} score</b>
              <span class="flex items-center gap-2"><i class="bg-strong size-2.5 rounded-full" />60–100 strong</span>
              <span class="flex items-center gap-2"><i class="bg-possible size-2.5 rounded-full" />35–59 possible</span>
              <span class="flex items-center gap-2"><i class="bg-low size-2.5 rounded-full" />Under 35</span>
              <span class="flex items-center gap-2"><i class="border-sel w-2.5 border-t-2 border-dashed" />Moved address</span>
            </div>
            <CompanyCard />
            <div class="text-muted-foreground absolute bottom-2.5 left-3.5 z-0 text-[11px] max-md:hidden">
              {{ provider.label }} · {{ result.total }} shown of {{ result.datasetSize }}
            </div>
          </div>
          <ShortlistView v-if="view === 'shortlist'" />
          <NewCompaniesView v-if="view === 'new'" />
        </main>
      </div>
    </div>
    <ProfileEditor v-model:open="editorOpen" />
  </TooltipProvider>
</template>
