<script setup lang="ts">
import { SearchIcon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useAppState } from '@/composables/useAppState'
import { useCompanies } from '@/composables/useCompanies'
import type { Suggestion } from '@/data/types'

const { query, selectedCvr, flyTarget } = useAppState()
const { provider } = useCompanies()

const text = ref('')
const open = ref(false)
const active = ref(0)
const options = ref<Suggestion[]>([])

let seq = 0
watch(text, async (v) => {
  const mine = ++seq
  const r = await provider.suggest(v)
  if (mine !== seq) return
  options.value = r
  active.value = 0
  open.value = r.length > 0
})

const grouped = computed(() => {
  const out: { group: string; items: { s: Suggestion; i: number }[] }[] = []
  options.value.forEach((s, i) => {
    const last = out[out.length - 1]
    if (last && last.group === s.group) last.items.push({ s, i })
    else out.push({ group: s.group, items: [{ s, i }] })
  })
  return out
})

async function choose(i: number) {
  const s = options.value[i]
  if (!s) return
  if (s.cvr) {
    selectedCvr.value = s.cvr
    const c = await provider.getCompany(s.cvr)
    if (c) flyTarget.value = { lat: c.lat, lon: c.lon, zoom: 11, offset: true }
  }
  else if (s.filter) {
    if (!query.filters.some(f => f.kind === s.filter!.kind && f.value === s.filter!.value))
      query.filters.push(s.filter)
    if (s.flyTo) flyTarget.value = { lat: s.flyTo[0], lon: s.flyTo[1], zoom: s.flyTo[2] }
  }
  text.value = ''
  open.value = false
}

function onKey(e: KeyboardEvent) {
  if (!open.value) return
  if (e.key === 'ArrowDown') { active.value = Math.min(active.value + 1, options.value.length - 1); e.preventDefault() }
  else if (e.key === 'ArrowUp') { active.value = Math.max(active.value - 1, 0); e.preventDefault() }
  else if (e.key === 'Enter') { choose(active.value); e.preventDefault() }
  else if (e.key === 'Escape') { open.value = false }
}
</script>

<template>
  <div class="relative">
    <SearchIcon class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
    <input
      v-model="text"
      type="search"
      autocomplete="off"
      placeholder="Name, CVR, town, branchekode or company type"
      aria-label="Search companies"
      role="combobox"
      :aria-expanded="open"
      aria-controls="search-suggestions"
      class="bg-background border-input focus-visible:border-strong focus-visible:ring-strong-bg h-10 w-full rounded-lg border pr-3 pl-9 text-sm outline-none focus-visible:ring-3"
      @keydown="onKey"
      @focus="open = options.length > 0"
      @blur="open = false"
    >
    <div
      v-if="open"
      id="search-suggestions"
      role="listbox"
      class="bg-popover text-popover-foreground absolute top-11 right-0 left-0 z-20 max-h-96 overflow-auto rounded-lg border p-1.5 shadow-lg"
    >
      <template v-for="g in grouped" :key="g.group + g.items[0].i">
        <div v-if="g.group" class="text-muted-foreground px-2 pt-2 pb-1 text-[11px] font-semibold">
          {{ g.group }}
        </div>
        <button
          v-for="{ s, i } in g.items"
          :key="i"
          role="option"
          :aria-selected="i === active"
          class="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px]"
          :class="i === active ? 'bg-muted' : 'hover:bg-muted'"
          @mousedown.prevent="choose(i)"
          @mousemove="active = i"
        >
          <span class="min-w-0 flex-1 truncate">{{ s.label }}</span>
          <small class="text-muted-foreground shrink-0 text-xs">{{ s.meta }}</small>
        </button>
      </template>
    </div>
  </div>
</template>
