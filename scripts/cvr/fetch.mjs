// `npm run cvr:fetch -- [options]` — copies companies from CVR into a local, gzipped NDJSON file.
//
// Options:
//   --kommune 101       Only companies whose current address is in this kommune code (repeatable).
//                       101 = København, 751 = Aarhus, 461 = Odense, 851 = Aalborg.
//   --limit 500         Stop after this many records (good for a first test run).
//   --out FILE          Output file (default data/cvr/virksomhed-<date>.ndjson.gz).
//   --all-fields        Keep the whole CVR record instead of only the fields the app uses.
//   --include-inactive  Also fetch dissolved/bankrupt companies (default: only status Normal or Aktiv).
//                       Most of the register is closed companies, so this makes the download ~3x bigger.
//
// The output stays on your machine under data/ (gitignored). Run `npm run cvr:normalize` next.
import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { createGzip } from 'node:zlib'
import { count, requireCredentials, scroll } from './client.mjs'

const { values: args } = parseArgs({
  options: {
    'kommune': { type: 'string', multiple: true },
    'limit': { type: 'string' },
    'out': { type: 'string' },
    'all-fields': { type: 'boolean', default: false },
    'include-inactive': { type: 'boolean', default: false },
  },
})

requireCredentials()

const V = 'Vrvirksomhed'
// sammensatStatus is an analysed text field, so match (not term) on it. Active companies are
// "Normal" (most companies) or "Aktiv" (mainly sole proprietorships).
const filters = []
if (!args['include-inactive']) {
  filters.push({
    bool: {
      should: ['Normal', 'Aktiv'].map(s => ({ match: { [`${V}.virksomhedMetadata.sammensatStatus`]: s } })),
      minimum_should_match: 1,
    },
  })
}
if (args.kommune?.length) {
  filters.push({ terms: { [`${V}.virksomhedMetadata.nyesteBeliggenhedsadresse.kommune.kommuneKode`]: args.kommune.map(Number) } })
}
const query = filters.length ? { bool: { filter: filters } } : { match_all: {} }

// Only the parts of the record the app and the signals need. Keeps the download much smaller.
const SOURCE = [
  `${V}.cvrNummer`,
  `${V}.reklamebeskyttet`,
  `${V}.virksomhedMetadata`,
  `${V}.navne`,
  `${V}.virksomhedsform`,
  `${V}.beliggenhedsadresse`,
  `${V}.hovedbranche`,
  `${V}.hjemmeside`,
  `${V}.livsforloeb`,
  `${V}.virksomhedsstatus`,
  `${V}.aarsbeskaeftigelse`,
  `${V}.kvartalsbeskaeftigelse`,
  `${V}.maanedsbeskaeftigelse`,
  `${V}.erstMaanedsbeskaeftigelse`, // the current monthly series; the older ones stop around 2019
  `${V}.penheder`,
  `${V}.sidstOpdateret`,
]

const limit = args.limit ? Number(args.limit) : Infinity
const out = args.out ?? `data/cvr/virksomhed-${new Date().toISOString().slice(0, 10)}.ndjson.gz`
await mkdir(dirname(out), { recursive: true })

const total = await count('cvr-permanent/virksomhed', query).catch(() => undefined)
console.log(`Fetching ${Number.isFinite(limit) ? `up to ${limit}` : 'all'} of ${total?.toLocaleString('da-DK') ?? '?'} matching records → ${out}`)

const gzip = createGzip()
const file = createWriteStream(out)
gzip.pipe(file)

let n = 0
const started = Date.now()
try {
  for await (const doc of scroll('cvr-permanent/virksomhed', query, {
    pageSize: Number(process.env.CVR_PAGE_SIZE || 1000),
    ttl: process.env.CVR_SCROLL_TTL || '2m',
    source: args['all-fields'] ? undefined : SOURCE,
  })) {
    if (!gzip.write(JSON.stringify(doc) + '\n')) await new Promise(r => gzip.once('drain', r))
    if (++n % 10000 === 0) {
      const rate = Math.round(n / ((Date.now() - started) / 1000))
      console.log(`  ${n.toLocaleString('da-DK')} records (${rate}/s)`)
    }
    if (n >= limit) break
  }
}
finally {
  gzip.end()
  await new Promise(r => file.on('close', r))
}
console.log(`✓ Saved ${n.toLocaleString('da-DK')} records in ${Math.round((Date.now() - started) / 1000)}s`)
