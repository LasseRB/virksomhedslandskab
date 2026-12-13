<script setup lang="ts">
import { GlobeIcon, LinkIcon } from '@lucide/vue'
import type { LinkType } from '@/data/types'

defineProps<{ type: LinkType }>()
// Lucide has no brand logos, so social sites get a small lettered badge in their colour.
const BADGES: Partial<Record<LinkType, { text: string; class: string }>> = {
  linkedin: { text: 'in', class: 'bg-[#0a66c2] text-white' },
  facebook: { text: 'f', class: 'bg-[#1877f2] text-white' },
  instagram: { text: 'ig', class: 'bg-gradient-to-tr from-[#f9a825] via-[#e1306c] to-[#833ab4] text-white' },
}
</script>

<template>
  <span
    v-if="BADGES[type]"
    class="inline-grid size-3.5 shrink-0 place-items-center rounded-[3px] text-[8.5px] leading-none font-bold"
    :class="BADGES[type]!.class"
    aria-hidden="true"
  >{{ BADGES[type]!.text }}</span>
  <GlobeIcon v-else-if="type === 'website'" class="size-3.5 shrink-0" aria-hidden="true" />
  <LinkIcon v-else class="size-3.5 shrink-0" aria-hidden="true" />
</template>
