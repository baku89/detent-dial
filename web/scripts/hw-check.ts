// Real-device check of the TypeScript library.
//   npx tsx scripts/hw-check.ts [/dev/cu.usbserial-410] [baud]
//   npx tsx scripts/hw-check.ts --sim        (same sequence on the simulator)
// Torques stay modest: strength <= 0.5 and the torque limit is never touched.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {DetentDial, SF, SimulatorTransport, makeProfile, shapes, type Profile, type RGB, type State} from '../src/lib'
import {NodeSerialTransport} from './node-serial'

const arg = process.argv[2] ?? '/dev/cu.usbserial-410'
const useSim = arg === '--sim'
const sim = useSim ? new SimulatorTransport({autoRun: false}) : null
const transport = sim ?? new NodeSerialTransport(arg, Number(process.argv[3]) || undefined)

const DEG = Math.PI / 180
/** Wait in real time (the simulator advances by the same amount). */
async function wait(ms: number) {
	if (!sim) return new Promise<void>(r => setTimeout(r, ms))
	for (let i = 0; i < ms; i += 10) {
		sim.step(10)
		await new Promise<void>(r => setImmediate(r))
	}
}
const f = (v: number, d = 3) => v.toFixed(d)
const flagNames = (fl: number) =>
	Object.entries(SF)
		.filter(([, bit]) => fl & (bit as number))
		.map(([k]) => k)
		.join('|') || '-'

const dial = new DetentDial({streamHz: 200})
dial.on('log', m => console.log(`  [device log] ${m.trimEnd()}`))

const profiles: {name: string; profile: Partial<Profile>}[] = [
	{
		name: 'coarse detents (30 deg, strength 0.4), started 8.6 deg off a detent',
		profile: {period: 30 * DEG, strength: 0.4, energy: shapes.sine, initialAngle: 0.15, viscous: 0.005},
	},
	{
		name: 'bounded 0..1 rad, flat, viscous, started at 0.5',
		profile: {bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 6, endDamping: 0.02, viscous: 0.02, initialAngle: 0.5},
	},
	{
		name: 'fine clicks (10 deg, strength 0.3, click 0.2)',
		profile: {period: 10 * DEG, strength: 0.3, energy: shapes.sine, clickAmp: 0.2, clickMs: 4, initialAngle: 0.05},
	},
]

async function collect(ms: number): Promise<State[]> {
	const states: State[] = []
	const off = dial.on('state', s => states.push(s))
	await wait(ms)
	off()
	return states
}
function summarize(states: State[], id: number) {
	const own = states.filter(s => s.profileId === id)
	if (!states.length) return console.log('  no state received')
	const col = (k: 'angle' | 'velocity' | 'torque' | 'press') => own.map(s => s[k])
	const range = (a: number[]) => `${f(Math.min(...a))} .. ${f(Math.max(...a))}`
	const last = own[own.length - 1]
	const span = states[states.length - 1].millis - states[0].millis
	console.log(`  states ${states.length} (${own.length} with this profile id), ${f((states.length - 1) / (span / 1000), 1)} Hz by device clock`)
	if (!last) return
	console.log(`  angle ${range(col('angle'))} rad, first ${f(own[0].angle)}, last ${f(last.angle)}, index ${last.index}`)
	console.log(`  velocity ${range(col('velocity'))} rad/s, torque ${range(col('torque'))}, press ${range(col('press'))}`)
	console.log(`  flags ${[...new Set(own.map(s => flagNames(s.flags)))].join(', ')}`)
}

async function main() {
	const t0 = Date.now()
	console.log(`Connecting: ${transport.name}`)
	const connecting = dial.connect(transport)
	if (sim) sim.step(10)
	await connecting
	const info = dial.info!
	console.log(`Connected after ${Date.now() - t0} ms`)
	console.log(
		`Info: hardware ${info.hardware}, firmware ${info.fwMajor}.${info.fwMinor}, protocol ${info.protocolVersion}, loop ${info.loopHz} Hz, ${info.numLeds} LEDs, flags ${flagNames(info.flags)}`
	)
	console.log(`Globals: ${info.globals.map(g => +g.toPrecision(4)).join(', ')}`)
	if (info.globals[0] > 0.5) throw new Error('torque limit is above 0.5, stopping')

	let id = 40
	for (const {name, profile} of profiles) {
		id++
		console.log(`\nProfile ${id}: ${name}`)
		const t = Date.now()
		const p = dial.setProfile(makeProfile({...profile, profileId: id}))
		if (sim) sim.step(5)
		await p
		console.log(`  ack ok in ${Date.now() - t} ms`)
		summarize(await collect(1000), id)
	}

	console.log('\nPulse amp 0.2, 6 ms')
	const pulsing = collect(300)
	await wait(50)
	await dial.pulse(0.2, 6)
	const ps = await pulsing
	console.log(`  torque seen in the stream: ${f(Math.min(...ps.map(s => s.torque)))} .. ${f(Math.max(...ps.map(s => s.torque)))}, peak |velocity| ${f(Math.max(...ps.map(s => Math.abs(s.velocity))))} rad/s`)

	const n = info.numLeds || 8
	console.log(`\nLEDs: ${n} x [0, 60, 120] for 1 s, then off`)
	await dial.setLeds(new Array<RGB>(n).fill([0, 60, 120]))
	await wait(1000)
	await dial.setLeds(new Array<RGB>(n).fill([0, 0, 0]))
	await wait(100)

	// Leave the knob free.
	const free = dial.setProfile(makeProfile({profileId: 0}))
	if (sim) sim.step(5)
	await free
	await dial.setStream(0)
	await wait(50)
	await dial.disconnect()
	console.log('\nDone, port closed.')
}

main().catch(async e => {
	console.error(`FAILED: ${(e as Error).message}`)
	await dial.disconnect().catch(() => {})
	process.exit(1)
})
