import { computed, ref, shallowRef, watch } from 'vue'
import { createProvider, scoreCompany } from '@/data/provider'
import type { Company, QueryResult } from '@/data/types'
import { useAppState } from './useAppState'

const provider = createProvider()
const result = shallowRef<QueryResult>({ items: [], total: 0, datasetSize: 0 })
const loading = ref(false)
const error = ref<string | null>(null)
const selectedCompany = shallowRef<Company | undefined>()
let started = false

export function useCompanies() {
  const { query, activeProfile, selectedCvr } = useAppState()

  if (!started) {
    started = true
    let seq = 0
    watch(
      () => [JSON.stringify(query), JSON.stringify(activeProfile.value.weights)],
      async () => {
        const mine = ++seq
        loading.value = true
        try {
          const r = await provider.query({ ...query, weights: activeProfile.value.weights })
          if (mine === seq) {
            result.value = r
            error.value = null
          }
        }
        catch (err) {
          if (mine === seq) error.value = err instanceof Error ? err.message : String(err)
        }
        finally {
          if (mine === seq) loading.value = false
        }
      },
      { immediate: true },
    )
    watch(selectedCvr, async (cvr) => {
      selectedCompany.value = cvr ? await provider.getCompany(cvr) : undefined
    }, { immediate: true })
  }

  const selectedScore = computed(() =>
    selectedCompany.value ? scoreCompany(selectedCompany.value, activeProfile.value.weights) : 0,
  )
  const selectedRank = computed(() => {
    const i = result.value.items.findIndex(x => x.company.cvr === selectedCvr.value)
    return i >= 0 ? i + 1 : null
  })

  return { provider, result, loading, error, selectedCompany, selectedScore, selectedRank }
}

export function scoreTone(score: number): 'strong' | 'possible' | 'low' {
  return score >= 60 ? 'strong' : score >= 35 ? 'possible' : 'low'
}

export const shortName = (n: string) => n.replace(/ (ApS|A\/S|I\/S|K\/S|P\/S|A\.m\.b\.A\.)$/, '')
export const initials = (n: string) =>
  shortName(n).split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()
