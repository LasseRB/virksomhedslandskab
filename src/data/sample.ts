// Deterministic sample data generator. Produces companies shaped like the
// eventual CVR-backed rows so the UI can be built before real data is synced.
// Names, CVR numbers, people and LinkedIn figures are all made up.
import type { Company, Contact, LegalForm } from './types'
import {
  B2C_GROUPS, DB25, DEFAULT_LIKED_GROUPS, INDUSTRY_GROUPS, LEGAL_FORMS, PLACES, sectionOf,
} from './reference'

const FIRST = ['Mette', 'Anders', 'Sofie', 'Jonas', 'Camilla', 'Rasmus', 'Line', 'Mikkel', 'Louise', 'Frederik', 'Ida', 'Kasper', 'Maria', 'Thomas', 'Nanna', 'Peter', 'Emma', 'Søren']
const LAST = ['Holm', 'Kjær', 'Lund', 'Brandt', 'Vinther', 'Dahl', 'Bach', 'Krogh', 'Møller', 'Skov', 'Lauridsen', 'Thygesen', 'Juhl', 'Bech', 'Winther', 'Kragh']
const PREFIX = ['Nord', 'Syd', 'Vest', 'Øst', 'Fjord', 'Kyst', 'Skov', 'Havne', 'Bakke', 'Lind', 'Bøg', 'Eg', 'Mølle', 'Strand', 'Lyng', 'Sol', 'Rav', 'Klint', 'Hede', 'Eng', 'Brygge', 'Ager', 'Sø', 'Bølge', 'Lys']
const STREETS = ['Hovedgaden', 'Østergade', 'Vestergade', 'Søndergade', 'Nørregade', 'Industrivej', 'Havnevej', 'Stationsvej', 'Torvet', 'Skolegade', 'Kirkevej', 'Strandvejen']

export const SAMPLE_TODAY = new Date('2026-12-09T00:00:00Z')

function rng(seed: number) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

const toDomain = (s: string) =>
  s.toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'oe').replace(/å/g, 'aa').replace(/[^a-z0-9]+/g, '') + '.dk'

export function generateSampleCompanies(seed = 7): Company[] {
  const rnd = rng(seed)
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]
  const wpick = () => {
    const total = LEGAL_FORMS.reduce((s, x) => s + x.weight, 0)
    let r = rnd() * total
    for (const x of LEGAL_FORMS) if ((r -= x.weight) < 0) return x
    return LEGAL_FORMS[0]
  }
  const groups = Object.keys(INDUSTRY_GROUPS)
  const nowYear = SAMPLE_TODAY.getUTCFullYear()
  const nowFrac = nowYear + SAMPLE_TODAY.getUTCMonth() / 12
  const out: Company[] = []

  for (const place of PLACES) {
    for (let k = 0; k < place.weight * 2; k++) {
      const group = pick(groups)
      const lf = wpick()
      const legalForm: LegalForm = { code: lf.code, name: lf.name }
      const word = pick(Object.keys(INDUSTRY_GROUPS[group]))
      const base = `${pick(PREFIX)} ${word}`
      const suffix = lf.code === 'Enkeltmandsvirksomhed' ? '' : ` ${lf.code}`
      const fy = nowYear - Math.floor(Math.pow(rnd(), 1.6) * 30)
      const fm = 1 + Math.floor(rnd() * (fy === nowYear ? 11 : 12))
      const age = nowFrac - (fy + (fm - 1) / 12)
      const big = lf.code === 'A/S' || group === 'Manufacturing'
      const latest = Math.max(1, Math.round(Math.pow(rnd(), 2.2) * (big ? 260 : 45) + 1))
      const g = 0.8 + rnd() * 0.7
      const history: { year: number; count: number }[] = []
      for (let y = 4; y >= 0; y--) {
        const yr = nowYear - y
        history.push({ year: yr, count: yr < fy ? 0 : Math.max(1, Math.round(latest / Math.pow(g, y))) })
      }
      const employees = history[4].count
      const lastYear = history[3].count
      const previousName = rnd() < 0.14 ? `${pick(PREFIX)} ${pick(Object.keys(INDUSTRY_GROUPS[group]))}${suffix}` : undefined
      const moved = rnd() < 0.13
      const newUnits = rnd() < 0.16
      const legalChange = rnd() < 0.06 && lf.code !== 'Enkeltmandsvirksomhed'
      let website: string | undefined = rnd() < 0.62 ? toDomain(base) : undefined
      let websiteSource: Company['websiteSource'] = website ? 'CVR' : undefined
      if (!website && rnd() < 0.35) { website = toDomain(base); websiteSource = 'Domain check' }
      const code = INDUSTRY_GROUPS[group][word]
      const lat = place.lat + (rnd() - 0.5) * 0.035
      const lon = place.lon + (rnd() - 0.5) * 0.06
      const adProtected = rnd() < 0.07
      const cvr = String(30000000 + Math.floor(rnd() * 14999999))

      const person = () => `${pick(FIRST)} ${pick(LAST)}`
      const contacts: Contact[] = []
      if (lf.code === 'Enkeltmandsvirksomhed') contacts.push({ name: person(), role: 'Owner', source: 'CVR' })
      else {
        contacts.push({ name: person(), role: 'Managing director (direktør)', source: 'CVR' })
        if (lf.code === 'A/S' || rnd() < 0.25) contacts.push({ name: person(), role: 'Chair of the board', source: 'CVR' })
        if (website && rnd() < 0.6) contacts.push({ name: person(), role: pick(['Marketing manager', 'Co-founder', 'Head of sales', 'Office manager']), source: 'Website' })
      }

      let linkedin: Company['linkedin']
      if (rnd() < 0.7) {
        const ranges: [number, string][] = [[1, '2–10'], [11, '11–50'], [51, '51–200'], [201, '201–500']]
        let i = Math.max(0, ranges.filter(r => employees >= r[0]).length - 1)
        if (rnd() < 0.18) i = Math.min(3, i + 1)
        linkedin = {
          employeeRange: ranges[i][1],
          rangeMatchesCvr: employees >= ranges[i][0] && (i === 3 || employees < ranges[i + 1][0]),
          websiteMatches: website ? rnd() < 0.85 : false,
          monthsSinceLastPost: Math.floor(rnd() * 14),
          followers: Math.round(40 + rnd() * employees * 60),
        }
      }

      const movedFrom: [number, number] | undefined = moved ? [lat + (rnd() - 0.5) * 0.5, lon + (rnd() - 0.5) * 0.7] : undefined
      out.push({
        cvr,
        name: base + suffix,
        previousName,
        legalForm,
        industryDb25: code,
        industryName: DB25[code],
        industrySection: sectionOf(code) ?? "",
        industryGroup: group,
        street: `${pick(STREETS)} ${1 + Math.floor(rnd() * 120)}`,
        zip: place.zip,
        city: place.city,
        municipality: place.municipality,
        region: place.region,
        lat, lon,
        geoQuality: 'exact',
        movedFrom,
        foundedOn: `${fy}-${String(fm).padStart(2, '0')}-01`,
        employees,
        employeeHistory: history,
        website, websiteSource,
        adProtected,
        contacts,
        linkedin,
        signals: {
          growth: lastYear ? employees / lastYear >= 1.3 : employees >= 4,
          size: employees >= 5 && employees <= 49,
          age: age >= 1 && age < 5,
          newly: age < 1,
          name: !!previousName,
          legal: legalChange,
          locations: newUnits,
          moved,
          noweb: !website,
          b2c: B2C_GROUPS.includes(group),
          fit: DEFAULT_LIKED_GROUPS.includes(group),
        },
      })
    }
  }
  return out
}

export function companyAgeYears(c: Company, today = new Date()): number {
  return (today.getTime() - new Date(c.foundedOn).getTime()) / (365.25 * 24 * 3600 * 1000)
}
