// `npm run geo:postcodes` — finds a centre point for every postcode in data/cvr/companies.ndjson.
//
// This is the rough first geocoder: each company is placed at its postcode's centre (plus a small
// offset so points don't stack). The exact one, matching addresses against DAR from Datafordeler,
// needs a Datafordeler API key and replaces this later; rows keep geo_quality = 'postcode' until then.
//
// Uses OpenStreetMap's Nominatim, politely: one request per second, each postcode looked up once,
// results cached in data/geo/postcodes.json so re-runs only ask for new postcodes.
import { createReadStream } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'

// Greenland (39xx) and Faroe (3-digit) postcodes are left out of the app.
const isDanishPostcode = (zip) => {
  const n = Number(zip)
  return Number.isInteger(n) && n >= 1000 && n <= 9999 && !(n >= 3900 && n <= 3999)
}

const INPUT = 'data/cvr/companies.ndjson'
const CACHE = 'data/geo/postcodes.json'
const UA = 'virksomhedslandskab-geocoder/0.1 (postcode centroids, cached)'

const cache = JSON.parse(await readFile(CACHE, 'utf8').catch(() => '{}'))
const wanted = new Map() // zip -> { city, municipality }
for await (const line of createInterface({ input: createReadStream(INPUT), crlfDelay: Infinity })) {
  if (!line.trim()) continue
  const r = JSON.parse(line)
  if (r.zip && isDanishPostcode(r.zip) && !wanted.has(r.zip)) wanted.set(r.zip, { city: r.city, municipality: r.municipality })
}
const todo = [...wanted.keys()].filter(z => !(z in cache)).sort()
console.log(`${wanted.size} postcodes in the data, ${todo.length} not cached yet${todo.length ? ` (about ${Math.ceil(todo.length * 1.1 / 60)} min)` : ''}`)

async function lookup(params) {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ ...params, countrycodes: 'dk', format: 'jsonv2', limit: '1' })}`
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'da' } })
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`)
      const [hit] = await res.json()
      return hit ? { lat: Number(hit.lat), lon: Number(hit.lon) } : null
    }
    catch (err) {
      const ms = 2000 * 2 ** attempt
      console.warn(`  ${err.message}; retrying in ${ms / 1000}s`)
      await new Promise(r => setTimeout(r, ms))
    }
  }
  return null
}

await mkdir('data/geo', { recursive: true })
let done = 0
for (const zip of todo) {
  const { city } = wanted.get(zip)
  let hit = await lookup({ postalcode: zip })
  let via = 'postcode'
  if (!hit && city) {
    await new Promise(r => setTimeout(r, 1100))
    hit = await lookup({ q: `${zip} ${city}` })
    via = 'postcode+city'
  }
  cache[zip] = hit ? { ...hit, via } : null
  if (++done % 25 === 0 || done === todo.length) {
    await writeFile(CACHE, JSON.stringify(cache, null, 1))
    console.log(`  ${done}/${todo.length}`)
  }
  await new Promise(r => setTimeout(r, 1100))
}
await writeFile(CACHE, JSON.stringify(cache, null, 1))
const missing = [...wanted.keys()].filter(z => !cache[z])
console.log(`✓ ${wanted.size - missing.length} of ${wanted.size} postcodes have a point${missing.length ? `; not found: ${missing.slice(0, 20).join(', ')}` : ''}`)
