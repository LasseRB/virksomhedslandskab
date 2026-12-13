<script setup lang="ts">
import { PlusIcon, Trash2Icon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import LinkTypeIcon from './LinkTypeIcon.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { detectLinkType, LINK_TYPES, linkText, normalizeUrl, useCompanyNotes } from '@/composables/useCompanyNotes'
import type { LinkType } from '@/data/types'

const props = defineProps<{ cvr: string; companyName: string }>()
const { get, setNote, addLink, updateLink, removeLink } = useCompanyNotes()
const entry = computed(() => get(props.cvr))

// New link form. The type follows the address until you pick one yourself.
const url = ref('')
const label = ref('')
const type = ref<LinkType>('website')
const typeTouched = ref(false)
const error = ref('')
watch(url, (v) => {
  error.value = ''
  if (!typeTouched.value && v.trim()) type.value = detectLinkType(v)
})
watch(() => props.cvr, () => resetForm())
function resetForm() {
  url.value = ''
  label.value = ''
  type.value = 'website'
  typeTouched.value = false
  error.value = ''
}
function submit() {
  const u = normalizeUrl(url.value)
  if (!u) {
    error.value = url.value.trim() ? 'That doesn\'t look like a web address.' : 'Paste a web address first.'
    return
  }
  if (entry.value.links.some(l => l.url === u)) {
    error.value = 'That link is already added.'
    return
  }
  addLink(props.cvr, { url: u, type: type.value, label: label.value.trim() || undefined })
  resetForm()
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-1.5">
      <label :for="`note-${cvr}`" class="text-muted-foreground text-[11px] font-semibold">Notes</label>
      <Textarea
        :id="`note-${cvr}`"
        :model-value="entry.note"
        placeholder="Anything worth remembering: who you spoke to, next step, impressions…"
        class="max-h-40 min-h-16 text-[13px]"
        @update:model-value="v => setNote(cvr, String(v))"
      />
    </div>

    <div class="flex flex-col gap-1.5">
      <p class="text-muted-foreground text-[11px] font-semibold">Links</p>
      <ul v-if="entry.links.length" class="flex flex-col overflow-hidden rounded-xl border">
        <li v-for="l in entry.links" :key="l.id" class="flex items-center gap-2 border-b px-2.5 py-1.5 last:border-b-0">
          <LinkTypeIcon :type="l.type" />
          <a :href="l.url" target="_blank" rel="noopener noreferrer" class="min-w-0 flex-1 truncate text-[13px] hover:underline" :title="l.url">{{ linkText(l) }}</a>
          <select
            :value="l.type"
            class="bg-background h-7 rounded-md border px-1.5 text-xs"
            :aria-label="`Type of link ${linkText(l)}`"
            @change="updateLink(cvr, l.id, { type: ($event.target as HTMLSelectElement).value as LinkType })"
          >
            <option v-for="t in LINK_TYPES" :key="t.key" :value="t.key">{{ t.label }}</option>
          </select>
          <Button variant="ghost" size="icon-sm" :aria-label="`Remove link ${linkText(l)}`" @click="removeLink(cvr, l.id)">
            <Trash2Icon />
          </Button>
        </li>
      </ul>

      <form class="flex flex-wrap items-center gap-1.5" @submit.prevent="submit">
        <Input
          v-model="url" type="text" inputmode="url" autocomplete="off" placeholder="Paste a link, e.g. linkedin.com/company/…"
          class="h-8 min-w-48 flex-[2] text-[13px]" :aria-invalid="!!error || undefined" :aria-label="`New link for ${companyName}`"
        />
        <select
          v-model="type"
          class="bg-background h-8 rounded-lg border px-2 text-[13px]"
          aria-label="Link type"
          @change="typeTouched = true"
        >
          <option v-for="t in LINK_TYPES" :key="t.key" :value="t.key">{{ t.label }}</option>
        </select>
        <Input v-model="label" placeholder="Label (optional)" class="h-8 min-w-28 flex-1 text-[13px]" aria-label="Link label" />
        <Button type="submit" variant="outline" size="sm"><PlusIcon /> Add</Button>
      </form>
      <p v-if="error" class="text-sel text-[11.5px]" role="alert">{{ error }}</p>
      <p v-else class="text-muted-foreground text-[11.5px]">
        LinkedIn, Facebook and Instagram addresses are recognised automatically. Notes and links are saved in this browser.
      </p>
    </div>
  </div>
</template>
