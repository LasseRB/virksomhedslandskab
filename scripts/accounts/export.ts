// `npm run accounts:export` — writes public/accounts/ from data/accounts/accounts.ndjson.
// Run after `npm run accounts:fetch` and commit public/accounts/ so Netlify serves the new figures.
// See shared/accounts.ts for the format.
import { createReadStream } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { FIGURES, SHARDS, shardOf, type AccountsMeta, type AccountsRow } from '../../shared/accounts.ts'

const INPUT = 'data/accounts/accounts.ndjson'
const OUT = 'public/accounts'

const thousands = (k: string, v: number | undefined) => (v == null ? null : k === 'employees' ? Math.round(v) : Math.round(v / 1000))
const figures = (src: Record<string, number> = {}) => FIGURES.map(k => thousands(k, src[k]))
const days = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 864e5

// Several lines can exist per company (reruns after a newer report); the newest period wins.
const rows = new Map<number, AccountsRow>()
for await (const line of createInterface({ input: createReadStream(INPUT), crlfDelay: Infinity })) {
  if (!line) continue
  let r
  try { r = JSON.parse(line) } catch { continue }
  if (!r.cur) continue
  const old = rows.get(r.cvr)
  if (old && old.e >= r.end) continue
  const row: AccountsRow = { s: r.start, e: r.end, f: figures(r.cur) }
  if (r.currency && r.currency !== 'DKK') row.c = r.currency
  // Only compare with a full year before (skips odd first/transition periods).
  if (r.prevEnd && Math.abs(days(r.end, r.prevEnd) - 365) < 40 && r.prev && Object.keys(r.prev).length) {
    row.pe = r.prevEnd
    row.p = figures(r.prev)
  }
  rows.set(r.cvr, row)
}

const byShard = new Map<string, Record<number, AccountsRow>>()
for (const [cvr, row] of rows) {
  const s = shardOf(cvr)
  let obj = byShard.get(s)
  if (!obj) byShard.set(s, obj = {})
  obj[cvr] = row
}

const version = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
const dir = `${OUT}/v/${version}`
await mkdir(dir, { recursive: true })
let bytes = 0
for (let i = 0; i < SHARDS; i++) {
  const s = String(i).padStart(3, '0')
  const json = JSON.stringify(byShard.get(s) ?? {})
  bytes += json.length
  await writeFile(`${dir}/${s}.json`, json)
}
const meta: AccountsMeta = { version, count: rows.size }
await writeFile(`${OUT}/meta.json`, JSON.stringify(meta))
for (const old of await readdir(`${OUT}/v`)) if (old !== version) await rm(`${OUT}/v/${old}`, { recursive: true })
console.log(`Wrote ${rows.size.toLocaleString('da-DK')} companies' figures to ${dir} (${(bytes / 1e6).toFixed(1)} MB).`)
