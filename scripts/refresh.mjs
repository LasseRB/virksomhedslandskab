// `npm run data:refresh -- [fetch options]` — runs the whole pipeline:
//   cvr:fetch (with your options, e.g. --kommune 101) → cvr:normalize → geo:postcodes → map:export → db:import
// Stops at the first step that fails.
import { spawnSync } from 'node:child_process'

const fetchArgs = process.argv.slice(2)
const steps = [
  ['cvr:fetch', fetchArgs],
  ['cvr:normalize', []],
  ['geo:postcodes', []],
  ['map:export', []],
  ['db:import', []],
]
for (const [script, args] of steps) {
  console.log(`\n▶ npm run ${script}${args.length ? ` -- ${args.join(' ')}` : ''}`)
  const r = spawnSync('npm', ['run', '--silent', script, ...(args.length ? ['--', ...args] : [])], { stdio: 'inherit' })
  if (r.status !== 0) {
    console.error(`\n✗ ${script} failed; stopping. Fix the problem and run that step (and the ones after it) again.`)
    process.exit(r.status ?? 1)
  }
}
console.log('\n✓ Data refreshed. Commit public/map/ and push to update the deployed map; start the app locally with `npm run dev`.')
