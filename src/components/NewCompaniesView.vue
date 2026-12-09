<script setup lang="ts">
import { MapPinIcon } from '@lucide/vue'
import { computed, ref, watchEffect } from 'vue'
import { Button } from '@/components/ui/button'
import { useAppState } from '@/composables/useAppState'
import { scoreTone, useCompanies } from '@/composables/useCompanies'
import { scoreCompany } from '@/data/provider'
import type { Company } from '@/data/types'

const { activeProfile, selectedCvr, view, flyTarget } = useAppState()
const { provider } = useCompanies()
const TONE_TEXT = { strong: 'text-strong', possible: 'text-possible', low: 'text-low' }
const DAYS = 90

const recent = ref<Company[]>([])
watchEffect(async () => { recent.value = await provider.recent(DAYS) })
const rows = computed(() => recent.value.map(c => ({ c, score: scoreCompany(c, activeProfile.value.weights) })))

function showOnMap(c: Company) {
  view.value = 'map'
  selectedCvr.value = c.cvr
  flyTarget.value = { lat: c.lat, lon: c.lon, zoom: 12, offset: true }
}
</script>

<template>
  <div class="flex h-full flex-col gap-3 overflow-hidden">
    <p class="text-muted-foreground text-sm">
      Companies founded in the last {{ DAYS }} days, newest first. With real CVR data this becomes "new since last week" for each saved search.
    </p>
    <div class="flex-1 overflow-auto rounded-2xl border bg-card">
      <table class="w-full text-left text-[13px]">
        <thead class="text-muted-foreground bg-card sticky top-0 border-b text-xs">
          <tr>
            <th class="px-3 py-2 font-medium">Company</th>
            <th class="px-3 py-2 font-medium">Founded</th>
            <th class="px-3 py-2 font-medium">Industry</th>
            <th class="px-3 py-2 font-medium">{{ activeProfile.name }} score</th>
            <th class="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ c, score } in rows" :key="c.cvr" class="border-b last:border-b-0">
            <td class="px-3 py-2">
              <div class="font-semibold">{{ c.name }}</div>
              <div class="text-muted-foreground text-xs">CVR {{ c.cvr }} · {{ c.city }} · {{ c.legalForm.code }}</div>
            </td>
            <td class="px-3 py-2 tabular-nums">{{ c.foundedOn }}</td>
            <td class="px-3 py-2">{{ c.industryGroup }}</td>
            <td class="px-3 py-2 font-bold tabular-nums" :class="TONE_TEXT[scoreTone(score)]">{{ score }}</td>
            <td class="px-3 py-2"><Button variant="outline" size="icon-sm" aria-label="Show on map" @click="showOnMap(c)"><MapPinIcon /></Button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
