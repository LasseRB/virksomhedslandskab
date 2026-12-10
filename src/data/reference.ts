// Reference data: signals, starter profiles, legal forms, DB25 codes, places.
// DB25 titles as listed by Erhvervsstyrelsen (erst.virk.dk/branchekode).
import type { LegalForm, ScoringProfile, SignalKey } from './types'

export const SIGNALS: { key: SignalKey; label: string; help: string }[] = [
  { key: 'growth', label: 'Employee growth', help: '+30% or a jump to a higher band in 12 months' },
  { key: 'size', label: '5–49 employees', help: 'Latest employment figure in the 5–49 band' },
  { key: 'age', label: '1–4 years old', help: 'Years since founding' },
  { key: 'newly', label: 'Newly founded', help: 'Founded in the last 12 months' },
  { key: 'name', label: 'Name change', help: 'New name in the last 12 months' },
  { key: 'legal', label: 'Legal form change', help: 'e.g. ApS to A/S' },
  { key: 'locations', label: 'New locations', help: 'New production units in the last 12 months' },
  { key: 'moved', label: 'Moved address', help: 'New registered address in the last 12 months' },
  { key: 'noweb', label: 'No website', help: 'No website in CVR and none found by domain check' },
  { key: 'b2c', label: 'Consumer-facing', help: 'Industry sells to private customers' },
  { key: 'fit', label: 'Industry fit', help: 'Industries you like working with' },
]

export const STARTER_PROFILES: ScoringProfile[] = [
  { id: 'branding', name: 'Branding', builtIn: true, weights: { growth: 25, size: 20, age: 15, name: 15, legal: 10, locations: 5, noweb: 5, fit: 5 } },
  { id: 'website', name: 'Website', builtIn: true, weights: { growth: 15, size: 10, newly: 20, name: 15, noweb: 30, fit: 10 } },
  { id: 'ads', name: 'Ads and marketing', builtIn: true, weights: { growth: 20, size: 10, newly: 15, locations: 20, moved: 10, b2c: 25 } },
  { id: 'signage', name: 'Signage and print', builtIn: true, weights: { size: 10, newly: 20, name: 15, locations: 30, moved: 25 } },
]

export const LEGAL_FORMS: (LegalForm & { weight: number })[] = [
  { code: 'ApS', name: 'Anpartsselskab', weight: 46 },
  { code: 'A/S', name: 'Aktieselskab', weight: 10 },
  { code: 'I/S', name: 'Interessentskab', weight: 6 },
  { code: 'Enkeltmandsvirksomhed', name: 'Enkeltmandsvirksomhed', weight: 28 },
  { code: 'K/S', name: 'Kommanditselskab', weight: 3 },
  { code: 'P/S', name: 'Partnerselskab', weight: 4 },
  { code: 'A.m.b.A.', name: 'Andelsselskab', weight: 3 },
]

export const DB25: Record<string, string> = {
  '56.11.10': 'Servering af mad i restauranter og caféer',
  '56.30.10': 'Udskænkning af ikke-alkoholiske drikkevarer',
  '10.71.20': 'Fremstilling af friske bageriprodukter',
  '47.71.10': 'Detailhandel med tøj',
  '47.54.00': 'Detailhandel med elektriske husholdningsapparater',
  '47.25.00': 'Detailhandel med drikkevarer',
  '47.61.00': 'Detailhandel med bøger',
  '47.76.10': 'Detailhandel med blomster og planter',
  '47.64.00': 'Detailhandel med spil og legetøj',
  '86.21.00': 'Alment praktiserende lægers aktiviteter',
  '86.95.00': 'Fysio- og ergoterapi',
  '96.21.00': 'Drift af frisør- og barbersaloner',
  '86.23.00': 'Tandlægers aktiviteter',
  '96.22.00': 'Skønhedspleje og anden skønhedsbehandling',
  '86.96.00': 'Traditionelle, komplementære og alternative behandlingsformer',
  '55.10.00': 'Drift af hoteller og lignende overnatningsfaciliteter',
  '55.30.00': 'Drift af campingpladser',
  '55.20.00': 'Drift af ferieboliger og andre overnatningsfaciliteter til kortvarige ophold',
  '93.13.00': 'Drift af fitnesscentre',
  '85.51.00': 'Undervisning inden for sport og fritid',
  '93.11.00': 'Drift af sportsanlæg',
  '43.32.00': 'Tømrer- og bygningssnedkeraktiviteter',
  '43.21.00': 'El-installation',
  '43.22.00': 'Installation af vvs-, varme- og klimaanlæg',
  '43.91.00': 'Murerarbejde',
  '43.41.00': 'Tagdækningsaktiviteter',
  '43.34.10': 'Maleraktiviteter',
  '62.10.00': 'Computerprogrammering',
  '62.20.00': 'Computerkonsulentbistand og forvaltning af computerfaciliteter',
  '69.20.00': 'Bogføring og revision; skatterådgivning',
  '70.20.00': 'Virksomhedsrådgivning og anden ledelsesrådgivning',
  '69.10.00': 'Juridiske aktiviteter',
  '71.11.00': 'Arkitektaktiviteter',
  '74.12.00': 'Grafisk design og visuel kommunikation',
  '52.10.00': 'Oplagring og opbevaring',
  '25.11.00': 'Fremstilling af metalkonstruktioner og dele heraf',
  '22.26.00': 'Fremstilling af andre plastprodukter',
  '16.23.00': 'Fremstilling af bygningstømmer og snedkeriartikler i øvrigt',
  '28.29.00': 'Fremstilling af andre maskiner til generelle formål i.a.n.',
  '17.21.00': 'Fremstilling af bølgepap, pap og emballage af papir og pap',
  '31.00.00': 'Fremstilling af møbler',
}

export { sectionOf } from '../../shared/dk'

// DB25 hovedafdelinger (NACE rev. 2.1 sections).
export const SECTIONS: Record<string, string> = {
  A: 'Landbrug, skovbrug og fiskeri',
  B: 'Råstofindvinding',
  C: 'Fremstillingsaktiviteter',
  D: 'Forsyning af el, gas, damp og køling',
  E: 'Vandforsyning, kloakvæsen, affaldshåndtering og rensning',
  F: 'Bygge- og anlægsaktiviteter',
  G: 'Engroshandel og detailhandel',
  H: 'Transport og godshåndtering',
  I: 'Overnatningsfaciliteter og restaurationsaktiviteter',
  J: 'Udgivelse, radio- og tv-udsendelse samt produktion og distribution af indhold',
  K: 'Telekommunikation, computerprogrammering, it-konsulentaktiviteter mv.',
  L: 'Finansierings- og forsikringsvirksomhed',
  M: 'Fast ejendom',
  N: 'Liberale, videnskabelige og tekniske aktiviteter',
  O: 'Administrative tjenesteydelser og hjælpetjenester',
  P: 'Offentlig administration og forsvar; socialsikring',
  Q: 'Undervisning',
  R: 'Aktiviteter inden for sundheds- og socialvæsen',
  S: 'Kultur, sport og fritidsaktiviteter',
  T: 'Andre serviceydelser',
  U: 'Private husholdninger med ansat medhjælp',
}

// Readable industry groups: name words used by the sample generator, each tied to a DB25 code.
export const INDUSTRY_GROUPS: Record<string, Record<string, string>> = {
  'Restaurants and cafés': { Bistro: '56.11.10', Kaffebar: '56.30.10', Pizzeria: '56.11.10', Spisehus: '56.11.10', Bageri: '10.71.20', Burger: '56.11.10' },
  'Retail': { Boutique: '47.71.10', Isenkram: '47.54.00', Vinhandel: '47.25.00', Bøger: '47.61.00', Blomster: '47.76.10', Legetøj: '47.64.00' },
  'Health and beauty': { Lægehus: '86.21.00', Fysio: '86.95.00', Frisør: '96.21.00', Tandklinik: '86.23.00', Hudpleje: '96.22.00', Massage: '86.96.00' },
  'Hospitality': { Kro: '55.10.00', Hotel: '55.10.00', Camping: '55.30.00', Feriecenter: '55.20.00' },
  'Fitness': { Fitness: '93.13.00', Yoga: '85.51.00', Crossfit: '93.13.00', Padel: '93.11.00' },
  'Construction and trades': { Tømrer: '43.32.00', 'El-service': '43.21.00', VVS: '43.22.00', Murer: '43.91.00', Tagdækning: '43.41.00', Maler: '43.34.10' },
  'IT and software': { Data: '62.20.00', Digital: '62.10.00', Software: '62.10.00', Kode: '62.10.00', IT: '62.20.00', Web: '62.10.00' },
  'Professional services': { Revision: '69.20.00', Rådgivning: '70.20.00', Advokater: '69.10.00', Arkitekter: '71.11.00', Design: '74.12.00', Logistik: '52.10.00' },
  'Manufacturing': { Stål: '25.11.00', Plast: '22.26.00', Træ: '16.23.00', Maskiner: '28.29.00', Emballage: '17.21.00', Møbler: '31.00.00' },
}

export const B2C_GROUPS = ['Restaurants and cafés', 'Retail', 'Health and beauty', 'Hospitality', 'Fitness']
export const DEFAULT_LIKED_GROUPS = ['Restaurants and cafés', 'Retail', 'Hospitality', 'Health and beauty']

export const REGIONS = ['Hovedstaden', 'Sjælland', 'Syddanmark', 'Midtjylland', 'Nordjylland']

export interface Place {
  city: string
  municipality: string
  region: string
  lat: number
  lon: number
  weight: number
  zip: string
}

export const PLACES: Place[] = [
  ['København', 'København', 'Hovedstaden', 55.676, 12.568, 26, '1050'],
  ['Frederiksberg', 'Frederiksberg', 'Hovedstaden', 55.679, 12.533, 8, '2000'],
  ['Kgs. Lyngby', 'Lyngby-Taarbæk', 'Hovedstaden', 55.771, 12.505, 5, '2800'],
  ['Hillerød', 'Hillerød', 'Hovedstaden', 55.927, 12.3, 5, '3400'],
  ['Helsingør', 'Helsingør', 'Hovedstaden', 56.036, 12.611, 5, '3000'],
  ['Ballerup', 'Ballerup', 'Hovedstaden', 55.731, 12.363, 4, '2750'],
  ['Roskilde', 'Roskilde', 'Sjælland', 55.641, 12.08, 7, '4000'],
  ['Køge', 'Køge', 'Sjælland', 55.457, 12.182, 5, '4600'],
  ['Næstved', 'Næstved', 'Sjælland', 55.23, 11.761, 5, '4700'],
  ['Holbæk', 'Holbæk', 'Sjælland', 55.717, 11.713, 4, '4300'],
  ['Slagelse', 'Slagelse', 'Sjælland', 55.402, 11.354, 4, '4200'],
  ['Nykøbing F', 'Guldborgsund', 'Sjælland', 54.769, 11.874, 3, '4800'],
  ['Odense', 'Odense', 'Syddanmark', 55.396, 10.388, 14, '5000'],
  ['Svendborg', 'Svendborg', 'Syddanmark', 55.06, 10.607, 4, '5700'],
  ['Kolding', 'Kolding', 'Syddanmark', 55.49, 9.472, 7, '6000'],
  ['Vejle', 'Vejle', 'Syddanmark', 55.709, 9.536, 7, '7100'],
  ['Esbjerg', 'Esbjerg', 'Syddanmark', 55.476, 8.459, 7, '6700'],
  ['Sønderborg', 'Sønderborg', 'Syddanmark', 54.909, 9.792, 4, '6400'],
  ['Fredericia', 'Fredericia', 'Syddanmark', 55.566, 9.752, 4, '7000'],
  ['Aarhus', 'Aarhus', 'Midtjylland', 56.157, 10.211, 20, '8000'],
  ['Silkeborg', 'Silkeborg', 'Midtjylland', 56.17, 9.545, 6, '8600'],
  ['Horsens', 'Horsens', 'Midtjylland', 55.861, 9.85, 6, '8700'],
  ['Herning', 'Herning', 'Midtjylland', 56.139, 8.974, 6, '7400'],
  ['Randers', 'Randers', 'Midtjylland', 56.461, 10.036, 6, '8900'],
  ['Viborg', 'Viborg', 'Midtjylland', 56.451, 9.402, 4, '8800'],
  ['Holstebro', 'Holstebro', 'Midtjylland', 56.36, 8.616, 4, '7500'],
  ['Skanderborg', 'Skanderborg', 'Midtjylland', 56.04, 9.93, 3, '8660'],
  ['Aalborg', 'Aalborg', 'Nordjylland', 57.048, 9.919, 12, '9000'],
  ['Hjørring', 'Hjørring', 'Nordjylland', 57.464, 9.982, 4, '9800'],
  ['Frederikshavn', 'Frederikshavn', 'Nordjylland', 57.441, 10.536, 4, '9900'],
  ['Thisted', 'Thisted', 'Nordjylland', 56.957, 8.694, 3, '7700'],
  ['Skagen', 'Frederikshavn', 'Nordjylland', 57.721, 10.584, 2, '9990'],
  ['Rønne', 'Bornholm', 'Hovedstaden', 55.1, 14.706, 3, '3700'],
].map(([city, municipality, region, lat, lon, weight, zip]) => ({
  city, municipality, region, lat, lon, weight, zip,
} as Place))

export const EMPLOYEE_BANDS: [string, number, number][] = [
  ['1–4', 1, 4], ['5–9', 5, 9], ['10–49', 10, 49], ['50–249', 50, 249], ['250+', 250, Infinity],
]
/** Gross profit (bruttofortjeneste) bands in thousands of DKK. */
export const GROSS_PROFIT_BANDS: [string, number, number][] = [
  ['Under 1 mio. kr.', -Infinity, 999], ['1–5 mio. kr.', 1000, 4999], ['5–20 mio. kr.', 5000, 19999], ['20 mio. kr.+', 20000, Infinity],
]
export const AGE_BANDS: [string, number, number][] = [
  ['Under 1 year', 0, 1], ['1–4 years', 1, 5], ['5–10 years', 5, 11], ['10+ years', 11, Infinity],
]
export const PRESENCE = ['Has website', 'No website', 'On LinkedIn', 'Not on LinkedIn', 'Has contact from website']
