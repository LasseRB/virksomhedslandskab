<script setup lang="ts">
import { CopyIcon, RotateCcwIcon, Trash2Icon } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { useAppState } from '@/composables/useAppState'
import { SIGNALS } from '@/data/reference'
import type { SignalKey } from '@/data/types'

const open = defineModel<boolean>('open', { default: false })
const { profiles, activeProfileId, activeProfile, upsertProfile, deleteProfile, resetProfiles } = useAppState()

const total = computed(() => SIGNALS.reduce((s, x) => s + (activeProfile.value.weights[x.key] ?? 0), 0))

function setWeight(key: SignalKey, v: number[] | undefined) {
  const p = activeProfile.value
  upsertProfile({ ...p, weights: { ...p.weights, [key]: v?.[0] ?? 0 } })
}
function rename(name: string | number) {
  upsertProfile({ ...activeProfile.value, name: String(name) })
}
function duplicate() {
  const p = activeProfile.value
  const id = crypto.randomUUID()
  upsertProfile({ id, name: `${p.name} (copy)`, weights: { ...p.weights } })
  activeProfileId.value = id
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Scoring profiles</DialogTitle>
        <DialogDescription>
          A profile turns the signals into a 0–100 score for one kind of offer. The score is the share of the profile's
          weight that a company hits. Changes apply to the map right away.
        </DialogDescription>
      </DialogHeader>

      <div class="flex flex-wrap gap-1.5">
        <Button
          v-for="p in profiles" :key="p.id" size="sm" variant="outline"
          :class="p.id === activeProfileId && 'bg-strong-bg border-strong-line text-strong'"
          @click="activeProfileId = p.id"
        >
          {{ p.name }}
        </Button>
      </div>

      <div class="flex items-center gap-2">
        <Input :model-value="activeProfile.name" aria-label="Profile name" class="flex-1" @update:model-value="rename" />
        <Button variant="outline" size="sm" @click="duplicate"><CopyIcon /> Copy</Button>
        <Button v-if="!activeProfile.builtIn" variant="destructive" size="sm" @click="deleteProfile(activeProfile.id)"><Trash2Icon /> Delete</Button>
      </div>

      <div class="flex max-h-[50vh] flex-col gap-3 overflow-auto pr-1">
        <div v-for="s in SIGNALS" :key="s.key" class="grid grid-cols-[160px_1fr_56px] items-center gap-3">
          <div class="flex flex-col">
            <span class="text-[13px] font-medium">{{ s.label }}</span>
            <span class="text-muted-foreground text-[11px] leading-tight">{{ s.help }}</span>
          </div>
          <Slider
            :model-value="[activeProfile.weights[s.key] ?? 0]" :min="0" :max="40" :step="5"
            :aria-label="`${s.label} weight`"
            @update:model-value="v => setWeight(s.key, v)"
          />
          <span class="text-right text-[13px] tabular-nums">
            {{ activeProfile.weights[s.key] ?? 0 }}
            <small class="text-muted-foreground">{{ total ? `${Math.round(((activeProfile.weights[s.key] ?? 0) / total) * 100)}%` : '' }}</small>
          </span>
        </div>
      </div>

      <div class="text-muted-foreground flex items-center justify-between text-xs">
        <span>Total weight {{ total }}. Only the ratio between weights matters.</span>
        <Button variant="ghost" size="sm" @click="resetProfiles"><RotateCcwIcon /> Reset to starter profiles</Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
