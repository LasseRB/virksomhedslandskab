<script setup lang="ts">
import { BookmarkCheckIcon, BookmarkPlusIcon, ExternalLinkIcon, ShieldAlertIcon, XIcon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import CompanyLinksEditor from './CompanyLinksEditor.vue'
import LinkTypeIcon from './LinkTypeIcon.vue'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAppState } from '@/composables/useAppState'
import { initials, scoreTone, shortName, useCompanies } from '@/composables/useCompanies'
import { LINK_TYPE_LABEL, linkText, useCompanyNotes } from '@/composables/useCompanyNotes'
import { getAccounts, type Accounts } from '@/data/accounts'
import { SIGNALS } from '@/data/reference'
import { companyAgeYears } from '@/data/sample'

const { selectedCvr, activeProfile, shortlist, toggleShortlist } = useAppState()
const { selectedCompany: c, selectedScore: score, selectedRank: rank, result } = useCompanies()

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const TONE_TEXT = { strong: 'text-strong', possible: 'text-possible', low: 'text-low' }

const growth = computed(() => {
  const h = c.value?.employeeHistory
  if (!h || h.length < 2) return null
  const prev = h[h.length - 2].count
  return prev ? Math.round((h[h.length - 1].count / prev - 1) * 100) : null
})
const age = computed(() => (c.value ? companyAgeYears(c.value) : 0))
const founded = computed(() => {
  if (!c.value) return ''
  const [y, m] = c.value.foundedOn.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
})
const maxEmp = computed(() => Math.max(1, ...(c.value?.employeeHistory.map(h => h.count) ?? [1])))
const usedSignals = computed(() => SIGNALS.filter(s => activeProfile.value.weights[s.key]))
const saved = computed(() => !!(c.value && shortlist.value[c.value.cvr]))

// Your own notes and links for this company.
const { get: getNotes, firstLink, setNote } = useCompanyNotes()
const own = computed(() => (c.value ? getNotes(c.value.cvr) : null))
const ownWebsite = computed(() => (c.value ? firstLink(c.value.cvr, 'website') : undefined))
const ownLinkedin = computed(() => (c.value ? firstLink(c.value.cvr, 'linkedin') : undefined))
const tab = ref('overview')
watch(() => c.value?.cvr, () => { tab.value = 'overview' })

// Key figures from the latest annual report (Erhvervsstyrelsen), loaded when the card opens.
const accounts = ref<Accounts | null>(null)
const accountsFor = ref<string>() // CVR the lookup finished for, so "none" doesn't flash while loading
watch(() => c.value?.cvr, async (cvr) => {
  accounts.value = null
  if (!cvr) return
  const a = await getAccounts(cvr).catch(() => null)
  if (c.value?.cvr !== cvr) return
  accounts.value = a
  accountsFor.value = cvr
}, { immediate: true })
const accountsPeriod = computed(() => {
  const a = accounts.value
  if (!a) return ''
  const [sy, sm] = a.start.split('-')
  const [ey, em] = a.end.split('-')
  return sy === ey ? `${MONTHS[Number(sm) - 1]}–${MONTHS[Number(em) - 1]} ${ey}` : `${MONTHS[Number(sm) - 1]} ${sy}–${MONTHS[Number(em) - 1]} ${ey}`
})
/** Legal forms that must file annual reports, so a missing one is worth pointing out. */
const FILES_ACCOUNTS = new Set(['APS', 'A/S', 'IVS', 'P/S', 'ApS'])
const FIGURE_ROWS = [
  { key: 'revenue', label: 'Revenue', help: 'Omsætning. Most small companies leave it out and only report gross profit.' },
  { key: 'grossProfit', label: 'Gross profit', help: 'Bruttofortjeneste: revenue minus direct costs.' },
  { key: 'operatingProfit', label: 'Operating profit', help: 'Resultat af primær drift (EBIT).' },
  { key: 'profit', label: 'Profit for the year', help: 'Årets resultat.' },
  { key: 'equity', label: 'Equity', help: 'Egenkapital at the end of the year.' },
  { key: 'employees', label: 'Avg. employees', help: 'Gennemsnitligt antal ansatte, from the annual report.' },
] as const
const figureCells = computed(() => {
  const a = accounts.value
  if (!a) return []
  return FIGURE_ROWS.filter(r => a.cur[r.key] != null).map((r) => {
    const v = a.cur[r.key]!
    const p = a.prev?.[r.key]
    const change = p != null && p > 0 && v >= 0 && r.key !== 'equity' ? Math.round((v / p - 1) * 100) : null
    return { ...r, text: r.key === 'employees' ? String(v) : money(v, a.currency), negative: v < 0, change }
  })
})
/** Amounts arrive in thousands. */
function money(k: number, currency: string) {
  const unit = currency === 'DKK' ? 'kr.' : currency
  if (Math.abs(k) >= 1000) return `${(k / 1000).toLocaleString('da-DK', { maximumFractionDigits: Math.abs(k) >= 100_000 ? 0 : 1 })} mio. ${unit}`
  return `${k.toLocaleString('da-DK')} t. ${unit}`
}

const li = (path: string) => `https://www.linkedin.com/search/results/${path}`
</script>

<template>
  <div
    v-if="c"
    class="bg-panel absolute right-3.5 bottom-3.5 z-10 flex w-[560px] max-w-[calc(100%-28px)] flex-col gap-3.5 rounded-2xl border px-4.5 py-4 shadow-lg backdrop-blur max-md:left-3.5 max-md:w-auto"
    aria-live="polite"
  >
    <div class="flex flex-col gap-2.5">
      <div class="flex items-start justify-between gap-3">
        <h2 class="min-w-0 text-base leading-snug font-semibold">{{ c.name }}</h2>
        <Button variant="outline" size="icon-sm" class="-mt-0.5 shrink-0" aria-label="Close" @click="selectedCvr = null">
          <XIcon />
        </Button>
      </div>
      <div class="text-muted-foreground -mt-1.5 flex flex-col gap-0.5 text-xs">
        <p>CVR {{ c.cvr }} · {{ c.legalForm.name }} · {{ c.industryGroup }}</p>
        <p>
          {{ c.street ? `${c.street}, ` : '' }}{{ c.zip }} {{ c.city }}
          <span v-if="c.geoQuality === 'rough'" title="Placed at the postcode's centre until exact address geocoding is added"> · approximate map position</span>
        </p>
        <p>
          Branchekode
          <a :href="`https://erst.virk.dk/branchekode/stamside/linkKode/${c.industryDb25}`" target="_blank" rel="noopener" class="underline-offset-2 hover:underline">{{ c.industryDb25 }} {{ c.industryName }}</a>
          · hovedafdeling {{ c.industrySection }}
        </p>
        <p v-if="c.previousName">Formerly {{ c.previousName }}</p>
        <p v-if="c.adProtected" class="text-sel mt-0.5 flex items-center gap-1 font-medium">
          <ShieldAlertIcon class="size-3.5" /> Advertising-protected (reklamebeskyttet): no direct marketing
        </p>
      </div>
      <div class="flex flex-wrap gap-1.5">
        <Button
          variant="outline" size="sm" :disabled="c.adProtected && !saved"
          :class="saved && 'bg-strong-bg border-strong-line text-strong'"
          :aria-pressed="saved"
          @click="toggleShortlist(c.cvr)"
        >
          <BookmarkCheckIcon v-if="saved" /><BookmarkPlusIcon v-else />
          {{ saved ? 'On shortlist' : 'Add to shortlist' }}
        </Button>
        <Button variant="outline" size="sm" as="a" :href="`https://datacvr.virk.dk/enhed/virksomhed/${c.cvr}`" target="_blank" rel="noopener">
          CVR <ExternalLinkIcon />
        </Button>
        <Button variant="outline" size="sm" as="a" :href="`https://www.proff.dk/regnskab/-/-/-/${c.cvr}`" target="_blank" rel="noopener" title="Accounts and key figures on proff.dk">
          Regnskab <ExternalLinkIcon />
        </Button>
        <Button
          v-for="l in own?.links ?? []" :key="l.id"
          variant="outline" size="sm" as="a" :href="l.url" target="_blank" rel="noopener noreferrer"
          class="max-w-52" :title="`${LINK_TYPE_LABEL[l.type]}: ${l.url}`"
        >
          <LinkTypeIcon :type="l.type" />
          <span class="truncate">{{ l.label || (l.type === 'other' || l.type === 'website' ? linkText(l) : LINK_TYPE_LABEL[l.type]) }}</span>
        </Button>
      </div>
      <button
        v-if="own?.note.trim() && tab !== 'notes'"
        class="text-muted-foreground bg-muted/60 line-clamp-2 rounded-lg px-2.5 py-1.5 text-left text-xs whitespace-pre-line hover:text-foreground"
        title="Edit note"
        @click="tab = 'notes'"
      >
        {{ own.note }}
      </button>
    </div>

    <Tabs v-model="tab" class="gap-3">
      <TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="contacts">Contacts ({{ c.contacts.length }})</TabsTrigger>
        <TabsTrigger value="web">Website and links{{ own?.links.length ? ` (${own.links.length})` : '' }}</TabsTrigger>
        <TabsTrigger value="notes">Notes{{ own?.note.trim() ? ' (1)' : '' }}</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" class="flex flex-col gap-3.5">
        <div class="grid grid-cols-4 gap-3 max-md:grid-cols-2">
          <div class="flex flex-col gap-0.5">
            <small class="text-muted-foreground text-[11px]">{{ activeProfile.name }} score</small>
            <strong class="text-[22px] leading-tight tracking-tight" :class="TONE_TEXT[scoreTone(score)]">{{ score }}</strong>
            <em class="text-muted-foreground text-[11px] not-italic">{{ rank ? `Rank ${rank} of ${result.total}` : 'Outside current filters' }}</em>
          </div>
          <div class="flex flex-col gap-0.5">
            <small class="text-muted-foreground text-[11px]">Employees</small>
            <strong class="text-[22px] leading-tight tracking-tight">{{ c.employeesKnown === false ? '–' : c.employees }}</strong>
            <em v-if="c.employeesKnown === false" class="text-muted-foreground text-[11px] not-italic">Not reported to CVR</em>
            <em v-else-if="growth !== null" class="text-[11px] not-italic" :class="growth >= 0 ? 'text-strong' : 'text-sel'">
              {{ `${growth >= 0 ? '↗' : '↘'} ${Math.abs(growth)}% in a year` }}
            </em>
            <em v-else class="text-muted-foreground text-[11px] not-italic">{{ c.employeesAsOf ? `As of ${c.employeesAsOf}` : 'No history yet' }}</em>
          </div>
          <div class="flex flex-col gap-0.5">
            <small class="text-muted-foreground text-[11px]">Company age</small>
            <strong class="text-[22px] leading-tight tracking-tight">{{ age < 1 ? '< 1 yr' : `${Math.floor(age)} yrs` }}</strong>
            <em class="text-muted-foreground text-[11px] not-italic">Founded {{ founded }}</em>
          </div>
          <div class="flex min-w-0 flex-col gap-0.5">
            <small class="text-muted-foreground text-[11px]">Website</small>
            <strong class="text-[22px] leading-tight tracking-tight">{{ c.website || ownWebsite ? 'Yes' : 'None' }}</strong>
            <em class="truncate text-[11px] not-italic" :class="c.website || ownWebsite ? 'text-muted-foreground' : 'text-sel'">
              {{ c.website ? `${c.website} · ${c.websiteSource}` : ownWebsite ? `${linkText(ownWebsite)} · added by you` : 'None found' }}
            </em>
          </div>
        </div>

        <div v-if="accounts" class="flex flex-col gap-1.5">
          <small class="text-muted-foreground text-[11px]">
            Annual report {{ accountsPeriod }}
            <span title="Key figures from the XBRL annual report filed with Erhvervsstyrelsen"> · Erhvervsstyrelsen</span>
          </small>
          <div class="grid grid-cols-3 gap-x-3 gap-y-2 max-md:grid-cols-2">
            <div v-for="f in figureCells" :key="f.key" class="flex min-w-0 flex-col" :title="f.help">
              <small class="text-muted-foreground text-[11px]">{{ f.label }}</small>
              <span class="text-sm font-semibold tabular-nums" :class="f.negative && 'text-sel'">
                {{ f.text }}
                <em v-if="f.change !== null" class="text-[11px] font-normal not-italic" :class="f.change >= 0 ? 'text-strong' : 'text-sel'">
                  {{ `${f.change >= 0 ? '↗' : '↘'} ${Math.abs(f.change)}%` }}
                </em>
              </span>
            </div>
          </div>
        </div>
        <p v-else-if="accountsFor === c.cvr && FILES_ACCOUNTS.has(c.legalForm.code)" class="text-muted-foreground text-[11.5px]">
          No annual report with figures from the last two years.
        </p>

        <div class="flex items-end gap-3">
          <div v-if="c.employeeHistory.length" class="flex flex-col gap-1">
            <small class="text-muted-foreground text-[11px]">Employees over time</small>
            <div class="flex h-10 items-end gap-1" role="img" :aria-label="c.employeeHistory.map(h => `${h.year}: ${h.count}`).join(', ')">
              <div v-for="h in c.employeeHistory" :key="h.year" class="flex flex-col items-center gap-0.5">
                <div class="bg-strong/70 w-6 rounded-sm" :style="{ height: `${Math.max(2, (h.count / maxEmp) * 30)}px` }" :title="`${h.year}: ${h.count}`" />
                <span class="text-muted-foreground text-[9px] tabular-nums">{{ String(h.year).slice(2) }}</span>
              </div>
            </div>
          </div>
          <div class="flex flex-1 flex-wrap gap-1.5">
            <span
              v-for="s in usedSignals" :key="s.key" :title="s.help"
              class="rounded-full border px-2.5 py-0.5 text-[11px]"
              :class="c.signals[s.key] ? 'bg-strong-bg border-strong-line text-strong' : 'text-muted-foreground'"
            >
              {{ c.signals[s.key] ? '✓ ' : '' }}{{ s.label }} · {{ activeProfile.weights[s.key] }}
            </span>
          </div>
        </div>
      </TabsContent>

      <TabsContent value="contacts" class="flex flex-col gap-2.5">
        <p v-if="!c.contacts.length" class="text-muted-foreground rounded-xl border border-dashed p-3 text-[13px]">
          No contacts yet. People from CVR (directors, board) and from the company's website aren't imported yet.
        </p>
        <div v-else class="flex flex-col overflow-hidden rounded-xl border">
          <div v-for="p in c.contacts" :key="p.name + p.role" class="flex items-center gap-2.5 border-b px-3 py-2 last:border-b-0">
            <span class="bg-muted grid size-7.5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold">{{ initials(p.name) }}</span>
            <span class="flex min-w-0 flex-1 flex-col">
              <b class="truncate text-[13px] font-semibold">{{ p.name }}</b>
              <small class="text-muted-foreground truncate text-[11.5px]">{{ p.role }}</small>
            </span>
            <span class="text-muted-foreground rounded-full border px-2 py-0.5 text-[11px] whitespace-nowrap">{{ p.source === 'CVR' ? 'CVR, management' : 'Company website' }}</span>
            <a
              class="text-xs font-medium whitespace-nowrap text-[#0a66c2] dark:text-[#70b5f9]" target="_blank" rel="noopener"
              :href="li(`people/?keywords=${encodeURIComponent(`${p.name} ${shortName(c.name)}`)}`)"
            >LinkedIn ↗</a>
          </div>
        </div>
        <p class="text-muted-foreground text-[11.5px]">
          <template v-if="c.legalForm.code === 'Enkeltmandsvirksomhed'">Sole proprietorship: the owner is a private person, so GDPR applies. Keep only what you need. </template>
          Names come from CVR management and the company's own website. LinkedIn links open a search on LinkedIn; nothing is scraped. {{ c.linkedin ? 'Sample names.' : '' }}
        </p>
      </TabsContent>

      <TabsContent value="web" class="flex flex-col gap-2.5">
        <div class="grid grid-cols-[22px_1fr_auto] items-center gap-x-2 gap-y-1 text-[13px]">
          <span :class="c.website || ownWebsite ? 'text-strong' : 'text-sel'">{{ c.website || ownWebsite ? '✓' : '!' }}</span>
          <span>Website</span>
          <em class="text-muted-foreground text-xs not-italic">
            <template v-if="c.website">
              <a :href="`https://${c.website}`" target="_blank" rel="noopener" class="hover:underline">{{ c.website }}</a>
              {{ c.websiteSource === 'CVR' ? ' · registered in CVR' : ' · found by domain check' }}
            </template>
            <template v-else-if="ownWebsite"><a :href="ownWebsite.url" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ linkText(ownWebsite) }}</a> · added by you</template>
            <template v-else>none in CVR or by domain check</template>
          </em>
          <span :class="c.linkedin || ownLinkedin ? 'text-strong' : 'text-sel'">{{ c.linkedin || ownLinkedin ? '✓' : '!' }}</span>
          <span>LinkedIn company page</span>
          <em class="text-muted-foreground text-xs not-italic">
            <template v-if="ownLinkedin"><a :href="ownLinkedin.url" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ linkText(ownLinkedin) }}</a> · added by you</template>
            <template v-else>{{ c.linkedin ? `found · ${c.linkedin.followers} followers` : 'no page found' }}</template>
          </em>
          <template v-if="c.linkedin">
            <span :class="c.linkedin.rangeMatchesCvr ? 'text-strong' : 'text-sel'">{{ c.linkedin.rangeMatchesCvr ? '✓' : '!' }}</span>
            <span>Employees on LinkedIn</span>
            <em class="text-muted-foreground text-xs not-italic">{{ c.linkedin.employeeRange }} · CVR says {{ c.employees }}{{ c.linkedin.rangeMatchesCvr ? '' : ' (check which is current)' }}</em>
            <span :class="!c.website ? 'text-muted-foreground' : c.linkedin.websiteMatches ? 'text-strong' : 'text-sel'">{{ !c.website ? '–' : c.linkedin.websiteMatches ? '✓' : '!' }}</span>
            <span>Website on LinkedIn</span>
            <em class="text-muted-foreground text-xs not-italic">{{ !c.website ? 'no website to compare' : c.linkedin.websiteMatches ? 'matches' : `differs from ${c.website}` }}</em>
            <span :class="c.linkedin.monthsSinceLastPost < 6 ? 'text-strong' : 'text-sel'">{{ c.linkedin.monthsSinceLastPost < 6 ? '✓' : '!' }}</span>
            <span>Last LinkedIn post</span>
            <em class="text-muted-foreground text-xs not-italic">{{ c.linkedin.monthsSinceLastPost === 0 ? 'this month' : `${c.linkedin.monthsSinceLastPost} months ago` }}</em>
          </template>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" as="a" target="_blank" rel="noopener" :href="li(`companies/?keywords=${encodeURIComponent(shortName(c.name))}`)">
            Find on LinkedIn <ExternalLinkIcon />
          </Button>
        </div>
        <CompanyLinksEditor :cvr="c.cvr" :company-name="c.name" />
        <p class="text-muted-foreground text-[11.5px]">
          {{ c.linkedin ? 'LinkedIn figures here are sample data.' : 'No LinkedIn data yet.' }} Automatic website checks and LinkedIn matching by name, address and domain come later.
        </p>
      </TabsContent>

      <TabsContent value="notes" class="flex flex-col gap-1.5">
        <Textarea
          :model-value="own?.note ?? ''"
          :aria-label="`Notes about ${c.name}`"
          placeholder="Anything worth remembering: who you spoke to, next step, impressions…"
          class="max-h-48 min-h-24 text-[13px]"
          @update:model-value="v => setNote(c!.cvr, String(v))"
        />
        <p class="text-muted-foreground text-[11.5px]">Saved automatically in this browser. Also shown in the results list and on the shortlist.</p>
      </TabsContent>
    </Tabs>
  </div>
</template>
