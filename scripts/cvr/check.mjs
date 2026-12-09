// `npm run cvr:check` — checks that the CVR login in .env works and shows one record.
// Saves the full record to data/cvr/sample-record.json so field names can be checked.
import { mkdir, writeFile } from 'node:fs/promises'
import { count, esPost, requireCredentials } from './client.mjs'

requireCredentials()

try {
  const r = await esPost('/cvr-permanent/virksomhed/_search', { size: 1, query: { match_all: {} } })
  const total = await count('cvr-permanent/virksomhed', { match_all: {} }).catch(() => undefined)
  const v = r.hits?.hits?.[0]?._source?.Vrvirksomhed
  const meta = v?.virksomhedMetadata
  console.log('✓ CVR login works.')
  if (total !== undefined) console.log(`  Records in cvr-permanent/virksomhed: ${total.toLocaleString('da-DK')}`)
  if (v) {
    console.log(`  Example: CVR ${v.cvrNummer} · ${meta?.nyesteNavn?.navn ?? '(no name)'} · ${meta?.sammensatStatus ?? ''}`)
  }
  await mkdir('data/cvr', { recursive: true })
  await writeFile('data/cvr/sample-record.json', JSON.stringify(r.hits?.hits?.[0]?._source ?? r, null, 2))
  console.log('  Full example saved to data/cvr/sample-record.json')
}
catch (err) {
  console.error(`✗ ${err.message}`)
  process.exit(1)
}
