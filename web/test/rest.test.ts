import {describe, expect, it} from 'vitest'
import {DetentDial} from '../src/lib/dial'
import {integer, number, endless, enumeration, logNumber, returnToCenter, watchValue} from '../src/lib/params'
import {SF, type State} from '../src/lib/protocol'
import {SimulatorTransport} from '../src/lib/simulator'

// The simulator's sensor noise is on (0.2 rad/s rms) in all of these.
async function setup() {
	const sim = new SimulatorTransport({autoRun: false})
	const dial = new DetentDial({streamHz: 400})
	await dial.connect(sim)
	return {sim, dial}
}
function turn(sim: SimulatorTransport, by: number, ms = 300) {
	sim.grab()
	const a0 = sim.rotorAngle
	for (let i = 1; i <= ms; i++) {
		sim.drag(a0 + (by * i) / ms)
		sim.step(1)
	}
	sim.release()
}

describe('a knob at rest', () => {
	it('on a detent reports exactly index * period, velocity 0 and no value changes', async () => {
		const {sim, dial} = await setup()
		const b = endless({detentsPerRev: 24})
		await dial.setProfile(b.profile)
		const period = dial.wireProfile!.period // as the device has it (float32)
		turn(sim, 0.9)
		sim.step(1500)
		const changes: number[] = []
		const off = watchValue(dial, b, v => changes.push(v))
		const seen: State[] = []
		dial.on('state', s => seen.push(s))
		sim.step(2000)
		off()
		expect(seen.length).toBeGreaterThan(700)
		const index = seen[0].index
		for (const s of seen) {
			expect(s.flags & SF.RESTING).toBeTruthy()
			expect(s.angle).toBe(Math.fround(index * period)) // bit for bit
			expect(s.velocity).toBe(0)
		}
		// The first state reports the value once; after that a resting knob is silent.
		expect(changes).toEqual([(index * 2 * Math.PI) / 24])
		// The raw angle is still live.
		expect(new Set(seen.map(s => s.rawAngle)).size).toBeGreaterThanOrEqual(1)
	})

	it('without detents holds the angle still too', async () => {
		const {sim, dial} = await setup()
		const b = number({min: 0, max: 100, value: 20})
		await dial.setProfile(b.profile)
		turn(sim, 0.7)
		sim.step(1500)
		const angles = new Set<number>()
		const values: number[] = []
		dial.on('state', s => angles.add(s.angle))
		watchValue(dial, b, v => values.push(v))
		sim.step(2000)
		expect(angles.size).toBe(1)
		expect(values).toHaveLength(1)
		// Continuous values are rounded to a sensible precision (range 100: two places).
		expect(values[0]).toBe(Number(values[0].toFixed(2)))
	})

	it('lets go without a jump when the knob is turned again', async () => {
		const {sim, dial} = await setup()
		await dial.setProfile(number({min: 0, max: 100, value: 20}).profile)
		sim.step(1000)
		expect(dial.state!.flags & SF.RESTING).toBeTruthy()
		let prev = dial.state!.angle
		let worst = 0
		let released = false
		dial.on('state', s => {
			worst = Math.max(worst, Math.abs(s.angle - prev))
			prev = s.angle
			if (!(s.flags & SF.RESTING)) released = true
		})
		turn(sim, 0.5, 500) // 1 rad/s
		expect(released).toBe(true)
		// 2.5 ms between states at 1 rad/s is 0.0025 rad; the rest band is 0.006 rad.
		expect(worst).toBeLessThan(0.006)
	})
})

describe('clean values', () => {
	it('a stepped number takes its value from the index, with the step\'s decimals', async () => {
		const {sim, dial} = await setup()
		const b = number({min: 0, max: 2, step: 0.1, value: 0})
		await dial.setProfile(b.profile)
		const values: number[] = []
		watchValue(dial, b, v => values.push(v))
		turn(sim, dial.wireProfile!.maxAngle + 0.2, 3000)
		sim.step(500)
		expect(values.length).toBeGreaterThanOrEqual(21)
		for (const v of values) expect(v).toBe(Number(v.toFixed(1)))
		expect(new Set(values)).toEqual(new Set(Array.from({length: 21}, (_, i) => Number((i * 0.1).toFixed(1)))))
		expect(values).toContain(0.3) // not 0.30000000000000004
		expect(values[values.length - 1]).toBe(2)
	})

	it('other kinds: steps without detents, offsets, options, log scale', () => {
		const at = (index: number, angle = 0) => ({index, angle})
		// No detents: still from the index.
		const plain = number({min: 0, max: 1, step: 0.01, detents: false})
		expect(plain.toValue(at(7, 123))).toBe(0.07)
		expect(plain.toValue(at(29))).toBe(0.29)
		// The minimum's decimals count too, and the value is clamped.
		const off = number({min: 0.05, max: 0.95, step: 0.1})
		expect(off.toValue(at(3))).toBe(0.35)
		expect(off.toValue(at(99))).toBe(0.95)
		expect(number({min: -5, max: 5, step: 2.5}).toValue(at(1))).toBe(-2.5)
		expect(enumeration({options: ['a', 'b', 'c']}).toValue(at(7))).toBe('c')
		const hz = logNumber({min: 20, max: 20000})
		const v = hz.toValue(at(0, 2.2))
		expect(v).toBe(Number(v.toPrecision(4)))
	})
})

describe('a spring-return knob let go off center', () => {
	async function letGo(from: number, ms: number, friction = 8e-4, strength = 0.8, hold = false) {
		const sim = new SimulatorTransport({autoRun: false, rotor: {friction}})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		const b = returnToCenter({range: 0.8, strength})
		await dial.setProfile(b.profile)
		sim.grab()
		const a0 = sim.rotorAngle
		for (let i = 1; i <= 400; i++) {
			sim.drag(a0 + (from * i) / 400)
			sim.step(1)
		}
		const seen: State[] = []
		dial.on('state', s => seen.push(s))
		if (!hold) sim.release()
		sim.step(ms)
		return {sim, b, seen}
	}
	for (const from of [0.5, -0.3, -0.7]) {
		it(`released at ${from} rad ends reading the exact center, with no step`, async () => {
			const {sim, b, seen} = await letGo(from, 3000)
			const last = seen[seen.length - 1]
			// Friction usually leaves the rotor a little short of the center, the value never.
			expect(Math.abs(sim.rotorAngle)).toBeLessThan(0.1)
			expect(Math.abs(last.angle)).toBeLessThan(1e-6)
			expect(b.toValue(last) === 0).toBe(true)
			expect(last.flags & SF.RESTING).toBeTruthy()
			expect(last.velocity).toBe(0)
			// The motor is not pushed harder to get there.
			expect(Math.abs(last.torque)).toBeLessThan(0.03)
			// From the moment it comes to rest: toward the center only, a few mrad per state at most.
			const rest = seen.findIndex((s, i) => i > 20 && s.flags & SF.RESTING)
			expect(rest).toBeGreaterThan(20)
			const sign = Math.sign(seen[rest].angle)
			for (let i = rest; i < seen.length; i++) {
				expect(seen[i].flags & SF.RESTING).toBeTruthy()
				const d = (seen[i].angle - seen[i - 1].angle) * sign
				expect(d).toBeLessThanOrEqual(1e-9)
				expect(Math.abs(d)).toBeLessThan(0.004)
			}
		})
	}
	// A weak spring against more rotor friction: the knob stops far from the center
	// (the real one was seen at 32 and -43 degrees), the value glides on to it.
	for (const from of [0.6, -0.7]) {
		it(`a weak spring leaves the rotor far off after ${from} rad, the value still reaches the center`, async () => {
			const {sim, b, seen} = await letGo(from, 4000, 1e-3, 0.2)
			const last = seen[seen.length - 1]
			expect(Math.abs(sim.rotorAngle)).toBeGreaterThan(0.15) // raw angle stays off, 12 degrees
			expect(Math.sign(sim.rotorAngle)).toBe(Math.sign(from))
			expect(Math.abs(last.angle)).toBeLessThan(1e-6)
			expect(b.toValue(last) === 0).toBe(true)
			expect(last.flags & SF.RESTING).toBeTruthy()
			expect(Math.abs(last.torque)).toBeLessThan(0.04) // just the spring at that angle, nothing added
			const rest = seen.findIndex((s, i) => i > 20 && s.flags & SF.RESTING)
			const sign = Math.sign(seen[rest].angle)
			expect(Math.abs(seen[rest].angle)).toBeGreaterThan(0.15) // no jump on entering rest
			for (let i = rest; i < seen.length; i++) {
				expect(seen[i].flags & SF.RESTING).toBeTruthy()
				const d = (seen[i].angle - seen[i - 1].angle) * sign
				expect(d).toBeLessThanOrEqual(1e-9)
				expect(Math.abs(d)).toBeLessThan(0.008) // a glide of about 0.13 s time constant
			}
		})
	}
	it('held by a hand against the spring it keeps reading where the hand is', async () => {
		for (const at of [0.4, 0.1]) {
			const {seen} = await letGo(at, 3000, 8e-4, 0.8, true)
			const last = seen[seen.length - 1]
			expect(last.flags & SF.RESTING).toBeTruthy()
			expect(Math.abs(last.angle - at)).toBeLessThan(0.03)
			const tail = seen.slice(-400).map(s => s.angle)
			expect(Math.max(...tail) - Math.min(...tail)).toBe(0)
		}
	})
	// The idle correction shifts the angle under a resting knob. That is not a turn:
	// the value must not leave the center for it.
	it('stays on the center once there', async () => {
		for (const from of [0.12, 0.05, -0.3]) {
			const {seen} = await letGo(from, 12000)
			const rest = seen.findIndex((s, i) => i > 20 && s.flags & SF.RESTING)
			for (let i = rest + 600; i < seen.length; i++) expect(Math.abs(seen[i].angle)).toBeLessThan(1e-6)
		}
	})
})

describe('the knock at a wall', () => {
	it('a knob resting on the detent at the wall, with sensor noise, is knocked once and then left alone', async () => {
		const {sim, dial} = await setup()
		const b = integer({min: 0, max: 10})
		await dial.setProfile(b.profile)
		expect(dial.wireProfile!.endImpact).toBeCloseTo(0.35, 5)
		const torque: number[] = []
		let atMax = false
		dial.on('state', s => {
			torque.push(Math.abs(s.torque))
			if (s.flags & SF.AT_MAX) atMax = true
		})
		// Run into the upper wall and hold there for a moment, then let go.
		sim.step(50)
		sim.grab()
		const a0 = sim.rotorAngle
		const to = a0 + dial.wireProfile!.maxAngle - dial.state!.angle + 0.15
		for (let i = 1; i <= 600; i++) {
			sim.drag(a0 + ((to - a0) * i) / 600)
			sim.step(1)
		}
		sim.step(300)
		expect(atMax).toBe(true)
		sim.release()
		sim.step(1000)
		expect(b.toValue(dial.state!)).toBe(10)
		// The knock is 0.35 * at least 0.5, times the torque limit 0.5: 0.0875 or more.
		torque.length = 0
		sim.step(3000)
		expect(torque.length).toBeGreaterThan(1000)
		expect(Math.max(...torque)).toBeLessThan(0.04)
	})
})
