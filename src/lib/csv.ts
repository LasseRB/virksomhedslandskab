import type { CompanyNotes, ScoredCompany } from '@/data/types'

const cell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportCsv(items: ScoredCompany[], profileName: string, notes: Record<string, CompanyNotes> = {}) {
  const linksOf = (cvr: string, linkedin: boolean) =>
    (notes[cvr]?.links ?? []).filter(l => (l.type === 'linkedin') === linkedin).map(l => l.url).join(' ')
  const header = ['cvr', 'name', 'legal_form', 'industry_db25', 'industry', 'street', 'zip', 'city', 'municipality', 'employees', 'founded_on', 'website', 'ad_protected', `${profileName} score`, 'my_note', 'my_linkedin', 'my_links']
  const lines = items.map(({ company: c, score }) => [
    c.cvr, c.name, c.legalForm.code, c.industryDb25, c.industryName, c.street, c.zip, c.city, c.municipality,
    c.employees, c.foundedOn, c.website, c.adProtected ? 'yes' : 'no', score,
    notes[c.cvr]?.note ?? '', linksOf(c.cvr, true), linksOf(c.cvr, false),
  ].map(cell).join(','))
  const blob = new Blob(['﻿' + [header.map(cell).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `virksomhedslandskabet-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
