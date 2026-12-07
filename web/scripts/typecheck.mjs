// Type-check with vue-tsc. Tweeq is vendored as source under dev_modules/ and
// is checked with this project's stricter settings, so its own diagnostics are
// counted but do not fail the build; anything in src/ or test/ does.
import {spawnSync} from 'node:child_process'

const r = spawnSync('npx', ['vue-tsc', '--noEmit', '--pretty', 'false'], {encoding: 'utf8'})
const lines = (r.stdout + r.stderr).split('\n').filter(l => /error TS\d+/.test(l))
const ours = lines.filter(l => !l.startsWith('dev_modules/'))
console.log(`typecheck: ${ours.length} errors in this project, ${lines.length - ours.length} ignored in dev_modules/tweeq`)
if (ours.length) {
	console.log(ours.join('\n'))
	process.exit(1)
}
if (r.status !== 0 && !lines.length) {
	console.log(r.stdout + r.stderr)
	process.exit(1)
}
