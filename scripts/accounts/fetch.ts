// `npm run accounts:fetch` — key figures from the latest annual report (årsrapport) of each company.
//
// Source: Erhvervsstyrelsen's public "offentliggørelser" index (no login needed) and the XBRL
// files it links to on regnskaber.virk.dk. Each XBRL report holds this year's and last year's
// figures, so one file per company also gives a growth figure.
//
// Step 1 scrolls the index for reports published since --since (default: 2 years back) and keeps
// the newest report per company we know (data/cvr/companies.ndjson). Step 2 downloads and parses
// those reports into data/accounts/accounts.ndjson. Step 2 is resumable: reports already parsed
// (same URL) are skipped, so a rerun only fetches new reports.
//
// Flags: --since=YYYY-MM-DD  --limit=N (only the first N downloads, for testing)  --concurrency=N
import { createReadStream, existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { parseXbrl } from './xbrl.ts'

const ES = 'http://distribution.virk.dk/offentliggoerelser'
const OUT_DIR = 'data/accounts'
const INDEX = `${OUT_DIR}/index.json`
const OUT = `${OUT_DIR}/accounts.ndjson`

const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]
const twoYearsAgo = new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10)
const SINCE = arg('since') ?? twoYearsAgo
const LIMIT = Number(arg('limit') ?? Infinity)
const CONCURRENCY = Number(arg('concurrency') ?? 16)

await mkdir(OUT_DIR, { recursive: true })

async function post(url: string, body: unknown, tries = 5): Promise<any> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return await res.json()
    }
    catch (err) {
      if (i >= tries) throw err
      await new Promise(r => setTimeout(r, 1000 * 2 ** i))
    }
  }
}

// Companies we show, so we don't download reports of dissolved companies.
async function knownCvrs() {
  const set = new Set<number>()
  const input = createReadStream('data/cvr/companies.ndjson')
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const m = /^\{"cvr":"(\d+)"/.exec(line)
    if (m) set.add(Number(m[1]))
  }
  return set
}

interface Pick { cvr: number, end: string, start: string, published: string, url: string }

async function buildIndex(): Promise<Pick[]> {
  const known = await knownCvrs()
  console.log(`  ${known.size.toLocaleString('da-DK')} companies in data/cvr/companies.ndjson`)
  const best = new Map<number, Pick>()
  const query = {
    size: 2000,
    _source: ['cvrNummer', 'regnskab.regnskabsperiode', 'offentliggoerelsesTidspunkt', 'dokumenter'],
    query: { bool: { filter: [
      { term: { offentliggoerelsestype: 'regnskab' } },
      { range: { offentliggoerelsesTidspunkt: { gte: SINCE } } },
    ] } },
  }
  let page = await post(`${ES}/_search?scroll=5m`, query)
  let seen = 0
  const total = page.hits.total
  while (page.hits.hits.length) {
    for (const h of page.hits.hits) {
      const s = h._source
      const cvr = Number(s.cvrNummer)
      const end = s.regnskab?.regnskabsperiode?.slutDato
      const doc = (s.dokumenter ?? []).find((d: any) => d.dokumentMimeType === 'application/xml' && d.dokumentType === 'AARSRAPPORT')
      if (!known.has(cvr) || !end || !doc) continue
      const pick: Pick = { cvr, end, start: s.regnskab.regnskabsperiode.startDato, published: s.offentliggoerelsesTidspunkt, url: doc.dokumentUrl }
      const old = best.get(cvr)
      // Newest period wins; for the same period the latest publication (a correction) wins.
      if (!old || pick.end > old.end || (pick.end === old.end && pick.published > old.published)) best.set(cvr, pick)
    }
    seen += page.hits.hits.length
    process.stdout.write(`\r  index: ${seen.toLocaleString('da-DK')} / ${total.toLocaleString('da-DK')} reports, ${best.size.toLocaleString('da-DK')} companies`)
    page = await post(`http://distribution.virk.dk/_search/scroll`, { scroll: '5m', scroll_id: page._scroll_id })
  }
  console.log()
  const picks = [...best.values()].sort((a, b) => a.cvr - b.cvr)
  await writeFile(INDEX, JSON.stringify({ since: SINCE, builtAt: new Date().toISOString(), picks }))
  return picks
}

const t0 = Date.now()
console.log(`Annual reports published since ${SINCE}`)
const picks = await buildIndex()

// Resume: skip reports already parsed (or already found to have no usable figures).
const done = new Set<string>()
if (existsSync(OUT)) {
  for (const line of (await readFile(OUT, 'utf8')).split('\n')) {
    if (!line) continue
    try { done.add(JSON.parse(line).url) } catch { /* partial last line */ }
  }
}
const todo = picks.filter(p => !done.has(p.url)).slice(0, LIMIT)
console.log(`  ${done.size.toLocaleString('da-DK')} already parsed, ${todo.length.toLocaleString('da-DK')} to download`)

let ok = 0, empty = 0, failed = 0, next = 0
let buffer: string[] = []
const flush = async () => { if (buffer.length) { const b = buffer; buffer = []; await appendFile(OUT, b.join('')) } }

async function download(url: string, tries = 4): Promise<string> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) })
      if (res.status === 404) return ''
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    }
    catch (err) {
      if (i >= tries) throw err
      await new Promise(r => setTimeout(r, 1000 * 2 ** i))
    }
  }
}

async function worker() {
  while (next < todo.length) {
    const p = todo[next++]
    try {
      const xml = await download(p.url)
      const figures = xml ? parseXbrl(xml, p.start, p.end) : null
      if (figures) ok++
      else empty++
      buffer.push(JSON.stringify({ cvr: p.cvr, start: p.start, end: p.end, url: p.url, ...(figures ?? {}) }) + '\n')
    }
    catch (err) {
      failed++
      if (failed <= 10) console.error(`\n  ${p.cvr}: ${(err as Error).message}`)
    }
    const n = ok + empty + failed
    if (n % 500 === 0) {
      await flush()
      const rate = n / ((Date.now() - t0) / 1000)
      process.stdout.write(`\r  ${n.toLocaleString('da-DK')} / ${todo.length.toLocaleString('da-DK')} (${ok} with figures, ${empty} without, ${failed} failed, ${rate.toFixed(0)}/s)   `)
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker))
await flush()
console.log(`\nDone in ${((Date.now() - t0) / 60000).toFixed(1)} min: ${ok} with figures, ${empty} without, ${failed} failed (rerun to retry).`)
