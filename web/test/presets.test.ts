import {describe, expect, it} from 'vitest'
import {build, fromPreset, presets, shapeSamples, type Preset} from '../src/demo/composer'
import {DetentDial} from '../src/lib/dial'
import {Engine} from '../src/lib/engine'
import {makeProfile, toWire} from '../src/lib/profile'
import {brakingForce, Global, SF} from '../src/lib/protocol'
import {shapeValues} from '../src/lib/shapes'
import {SimulatorTransport} from '../src/lib/simulator'

// Feels that are not in the gallery but put the free-wheel through more than its presets do:
// a coast into a soft end, and steep detents that fade while it spins.
const wheel = {flyEngage: 5, flyCoupling: 0.05, flyDecay: 0.13, viscous: 0}
const feels: Preset[] = [
	...presets,
	{name: 'Bounded wheel', icon: '', note: '', category: 'scroll', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 3600, ends: 'soft'}, feel: {...wheel, endStiffness: 8, endDamping: 0.06}},
	{name: 'Ratchet wheel', icon: '', note: '', category: 'scroll', type: 'endless', opts: {detentsPerRev: 40}, shape: 'ratchet', feel: {...wheel, strength: 0.5, clickAmp: 0.25, clickMs: 3, fadeSpeed: 5}},
]

// Every demo preset must be accepted by the engine and come to rest after
// being turned and released (at the simulator's stiffness cap).
const driven = (p: (typeof presets)[number]) => (p.feel?.driveSpeed ?? 0) !== 0

// Driven feels never settle by design. They must spin up, hold their speed,
// stay within the clutch limit when held and stop under a full press.
describe('driven presets', () => {
	for (const p of presets.filter(driven)) {
		it(`${p.name} spins up, holds its speed, yields to a hand and stops when pressed`, async () => {
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			await dial.setProfile(build(fromPreset(p), true, true).binding.profile)
			const target = p.feel!.driveSpeed!
			// Held still: clutch torque after the torque limit 0.5, plus the trim (0.4 times the
			// rotor drag at the set speed) and the cancelled drag at a standstill (0.85 * 0.032).
			const limit = Math.min(p.feel!.driveTorque!, 0.4) * 0.5 + 0.4 * (0.032 + 0.0038 * Math.abs(target)) + 0.85 * 0.032
			let guard = false
			const seen: number[] = []
			const torque: number[] = []
			dial.on('state', s => {
				if (s.flags & SF.RUNAWAY) guard = true
				seen.push(s.velocity)
				torque.push(s.torque)
			})
			const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
			sim.step(2000)
			seen.length = 0
			sim.step(2000)
			const speed = mean(seen)
			expect(speed / target).toBeGreaterThan(0.95)
			expect(speed / target).toBeLessThan(1.05)
			// Steady: every 100 ms average stays within 15% of the mean.
			for (let i = 0; i + 40 <= seen.length; i += 40)
				expect(Math.abs(mean(seen.slice(i, i + 40)) / speed - 1)).toBeLessThan(0.15)
			// Held still by a hand: the torque stays within the clutch limit.
			sim.grab()
			sim.step(300)
			torque.length = 0
			sim.step(300)
			// (plus a little from the feel's viscosity acting on sensor noise)
			expect(Math.max(...torque.map(Math.abs))).toBeLessThanOrEqual(limit + 0.005)
			expect(Math.abs(mean(torque))).toBeGreaterThan(limit * 0.3)
			sim.release()
			sim.step(2000)
			// Full press: it stops and stays stopped.
			sim.setPress(1)
			sim.step(1500)
			const stopped = sim.rotorAngle
			sim.step(300)
			expect(Math.abs(sim.rotorAngle - stopped)).toBeLessThan(0.005)
			// Let go: it spins up again.
			sim.setPress(0)
			sim.step(2000)
			seen.length = 0
			sim.step(300)
			expect(mean(seen) / target).toBeGreaterThan(0.85)
			expect(guard).toBe(false)
		})
	}
})

// The platter holds its speed by feedback even with a very light clutch, and is
// light to stop and to scratch backwards: the rotor's own drag is cancelled the
// way the knob moves, so the hand feels the clutch torque and little else.
describe('drive', () => {
	const RPM33 = (100 / 3) * ((2 * Math.PI) / 60)
	const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
	const DRAG = 0.032 // rotor globals, in output units
	const DRAG_SPEED = 0.0038
	/** `real`: the rotor's actual drag relative to what the rotor globals say. */
	async function platter(driveTorque: number, real = 1, viscous = 0.005) {
		const sim = new SimulatorTransport({autoRun: false, rotor: {friction: DRAG * 0.035 * real, viscous: DRAG_SPEED * 0.035 * real}})
		sim.engine.setGlobal(Global.ROTOR_DRAG, DRAG)
		sim.engine.setGlobal(Global.ROTOR_DRAG_SPEED, DRAG_SPEED)
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		await dial.setProfile(makeProfile({driveSpeed: RPM33, driveTorque, flyCoupling: 0.1, viscous}))
		const speed: number[] = []
		const torque: number[] = []
		const hand: number[] = []
		dial.on('state', s => {
			speed.push(s.velocity)
			torque.push(s.torque)
			hand.push(s.hand)
		})
		const clear = () => (speed.length = torque.length = hand.length = 0)
		return {sim, dial, speed, torque, hand, clear}
	}
	for (const driveTorque of [0.02, 0.3]) {
		for (const real of [1, 1.2, 0.8]) {
			it(`holds 33 rpm within 5% with a clutch torque of ${driveTorque}, real drag ${real} times the rotor globals`, async () => {
				const {sim, speed, clear} = await platter(driveTorque, real)
				sim.step(3000)
				clear()
				sim.step(2000)
				expect(Math.abs(mean(speed) / RPM33 - 1)).toBeLessThan(0.05)
				for (let i = 0; i + 40 <= speed.length; i += 40) expect(Math.abs(mean(speed.slice(i, i + 40)) / RPM33 - 1)).toBeLessThan(0.1)
			})
		}
	}
	it('with a clutch torque of 0.02 a light finger stops it, and it spins up again when let go', async () => {
		const {sim, speed, clear} = await platter(0.02)
		sim.step(3000)
		sim.setFinger(0.03)
		sim.step(1500)
		clear()
		sim.step(500)
		expect(Math.abs(mean(speed))).toBeLessThan(0.1)
		sim.setFinger(0)
		sim.step(3000)
		clear()
		sim.step(500)
		expect(Math.abs(mean(speed) / RPM33 - 1)).toBeLessThan(0.05)
		// Held still by a hand and released: the same.
		sim.grab()
		sim.step(1500)
		sim.release()
		sim.step(3000)
		clear()
		sim.step(500)
		expect(Math.abs(mean(speed) / RPM33 - 1)).toBeLessThan(0.05)
	})
	for (const driveTorque of [0.02, 0.05]) {
		it(`scratching it backwards at 5 rad/s is light (clutch torque ${driveTorque})`, async () => {
			// (no viscosity in the feel: the presets' 0.005 adds 0.0125 at this speed)
			const {sim, torque, hand, clear} = await platter(driveTorque, 1, 0)
			sim.step(2000)
			sim.grab()
			const a0 = sim.rotorAngle
			for (let i = 1; i <= 1500; i++) {
				sim.drag(a0 - 0.005 * i)
				sim.step(1)
				if (i === 700) clear()
			}
			const drag = DRAG + DRAG_SPEED * 5
			const clutch = driveTorque * 0.5 // after the torque limit
			// What the hand has to push with: the motor's torque plus the rotor's real drag.
			const needed = mean(torque) + drag
			expect(needed).toBeGreaterThan(clutch)
			// By the formula: clutch + trim 0.4 * drag(33 rpm) + the 15% of drag(5 rad/s) that
			// is not cancelled = clutch + 0.507 * drag(5 rad/s).
			expect(needed).toBeLessThan(clutch + 0.55 * drag)
			// The hand estimate says the same.
			expect(-mean(hand)).toBeLessThan(clutch + 0.55 * drag)
			expect(-mean(hand)).toBeGreaterThan(clutch * 0.5)
		})
	}
})

describe('demo presets', () => {
	for (const p of presets.filter(p => !driven(p))) {
		it(`${p.name} is valid and settles`, async () => {
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			const b = build(fromPreset(p), true, true)
			await dial.setProfile(b.binding.profile)
			let guard = false
			let peak = 0
			dial.on('state', s => {
				if (s.flags & SF.RUNAWAY) guard = true
				peak = Math.max(peak, Math.abs(s.torque))
			})
			sim.grab()
			const s0 = sim.rotorAngle
			for (let i = 0; i <= 250; i++) {
				sim.drag(s0 + (0.9 * i) / 250)
				sim.step(1)
			}
			sim.release()
			sim.step(1500)
			// A fast flick (about 12 rad/s) the other way, then let go.
			sim.grab()
			const s1 = sim.rotorAngle
			for (let i = 0; i <= 150; i++) {
				sim.drag(s1 - (1.8 * i) / 150)
				sim.step(1)
			}
			sim.release()
			// A free-wheel coasts for many seconds (Ice: about 20).
			const decay = p.feel?.flyDecay ?? 0
			sim.step((p.feel?.flyEngage ?? 0) > 0 ? (decay < 0.05 ? 45000 : 30000) : 3000)
			// The rotor itself must be still (the reported angle may still creep while
			// the idle correction slides the landscape under a resting knob).
			let lo = Infinity
			let hi = -Infinity
			for (let i = 0; i < 300; i++) {
				sim.step(1)
				lo = Math.min(lo, sim.rotorAngle)
				hi = Math.max(hi, sim.rotorAngle)
			}
			expect(hi - lo).toBeLessThan(0.002)
			expect(guard).toBe(false)
			expect(peak).toBeLessThanOrEqual(0.5 + 1e-6)
			expect(typeof b.format(dial.state!)).toBe('string')
		})
	}
})

// Plain continuous values: no clicks and no detents (Angle has a light catch every 45
// degrees, 8-bit has a faint one on each whole number), the readout follows the hand
// at every sample and holds still once the knob is at rest.
describe('data type presets', () => {
	const list = presets.filter(p => p.category === 'data')
	const smooth = [...presets.filter(p => ['Float', 'Uint8', 'Angle'].includes(p.name))]
	it('are first in the gallery', () => {
		expect(list.map(p => p.name)).toEqual(['Float', 'Uint8', 'Angle', 'Pan', 'Boolean', 'Enum', 'Color'])
		expect(presets.slice(0, list.length).every(p => p.category === 'data')).toBe(true)
	})
	for (const p of smooth) {
		it(`${p.name} moves smoothly while turned and is still at rest`, async () => {
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			const built = build(fromPreset(p), true, true)
			await dial.setProfile(built.binding.profile)
			const w = dial.wireProfile!
			expect(w.clickAmp).toBe(0)
			if (p.name !== 'Angle' && p.name !== 'Uint8') expect(w.strength === 0 || w.period === 0).toBe(true)
			const whole = p.name === 'Uint8'
			sim.step(500)
			const values: number[] = []
			const texts: string[] = []
			dial.on('state', s => {
				values.push(built.binding.toValue(s) as number)
				texts.push(built.format(s))
			})
			// A slow steady turn of 0.6 rad in 1.5 s.
			sim.grab()
			const a0 = sim.rotorAngle
			for (let i = 1; i <= 1500; i++) {
				sim.drag(a0 + (0.6 * i) / 1500)
				sim.step(1)
			}
			const moving = values.slice(100)
			// Nearly every sample is a new value, always upward, in small steps
			// (the library rounds a 0..1 value to 4 decimals, so not quite every one).
			if (!whole) expect(new Set(moving).size).toBeGreaterThan(moving.length * 0.7)
			const steps = moving.slice(1).map((v, i) => v - moving[i])
			const total = moving[moving.length - 1] - moving[0]
			expect(total).toBeGreaterThan(0)
			expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
			expect(Math.max(...steps)).toBeLessThan(whole ? 1.001 : total * 0.02)
			expect(new Set(texts).size).toBeGreaterThan(whole ? 10 : 20)
			// Held still: the readout does not flicker.
			sim.step(1000)
			texts.length = 0
			sim.step(1500)
			sim.release()
			expect(texts.length).toBeGreaterThan(400)
			expect(new Set(texts).size).toBe(1)
		})
	}
	it('Continuous angle wraps to 0..360 and the unbounded number keeps counting', async () => {
		const state = (angle: number) => ({angle, index: 0, velocity: 0, torque: 0, flags: 0}) as any
		const wrapped = build(fromPreset(presets.find(p => p.name === 'Angle')!), true, true)
		expect(wrapped.format(state(Math.PI / 2))).toBe('90.0°')
		expect(wrapped.format(state(-Math.PI / 2))).toBe('270.0°')
		expect(wrapped.format(state(5 * Math.PI))).toBe('180.0°')
		expect(wrapped.format(state(2 * Math.PI - 1e-5))).toBe('0.0°')
		const free = build(fromPreset(presets.find(p => p.name === 'Float')!), true, true)
		expect(free.format(state(5 * Math.PI))).toBe('2.500')
		expect(free.format(state(-3 * Math.PI))).toBe('-1.500')
	})
})

// The free-wheel has no weight: a finger stops it like a light wheel on a good
// bearing, and the motor never fights back.
describe('a finger on a spinning free-wheel', () => {
	for (const name of ['Inertial', 'Ratchet wheel', 'Ice']) {
		it(`${name}: a braking torque of 0.05 stops it within a second, without a fight`, async () => {
			const p = feels.find(p => p.name === name)!
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			await dial.setProfile(build(fromPreset(p), true, true).binding.profile)
			sim.grab()
			const s0 = sim.rotorAngle
			for (let i = 0; i <= 150; i++) {
				sim.drag(s0 + (1.8 * i) / 150)
				sim.step(1)
			}
			sim.release()
			sim.step(1000)
			// Coasting by itself: still fast after a second.
			expect(sim.engine.flywheelSpeed).toBeGreaterThan(6)
			expect(dial.state!.velocity).toBeGreaterThan(6)
			let over = 0
			let stoppedAt = -1
			let t = 0
			dial.on('state', s => {
				// 90% of the rotor drag, all it can have learned (0.02) and FLY_PULL
				// (0.03), those two after the torque limit 0.5. Clicks and detents of
				// the ticking feels come on top.
				const w = Math.abs(sim.engine.flywheelSpeed)
				const bound = 0.9 * (0.032 + 0.0038 * w) + (0.02 + 0.03) * 0.5
				const extra = (p.feel?.clickAmp ?? 0) * 0.5 + (p.feel?.strength ?? 0) * 0.5
				if (s.torque > bound + extra + 1e-6) over++
			})
			sim.setFinger(0.05)
			for (; t < 3000; t += 5) {
				const a = sim.rotorAngle
				sim.step(5)
				if (stoppedAt < 0 && Math.abs(sim.rotorAngle - a) < 1e-5) stoppedAt = t
			}
			expect(over).toBe(0)
			expect(stoppedAt).toBeGreaterThan(0)
			expect(stoppedAt).toBeLessThan(1000)
			expect(sim.engine.flywheelSpeed).toBe(0)
			// And it stays stopped when the finger lifts.
			sim.setFinger(0)
			const a = sim.rotorAngle
			sim.step(1000)
			expect(Math.abs(sim.rotorAngle - a)).toBeLessThan(0.01)
		})
	}
})

describe('a free-wheel whose rotor drag is over-estimated', () => {
	for (const name of ['Inertial', 'Ice', 'Ratchet wheel']) {
		it(`${name}: with the drag globals 30% too high it never speeds up by itself`, async () => {
			const p = feels.find(p => p.name === name)!
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			// Straight into the engine: over the wire the simulator would take them as its rotor.
			sim.engine.setGlobal(Global.ROTOR_DRAG, 0.032 * 1.3)
			sim.engine.setGlobal(Global.ROTOR_DRAG_SPEED, 0.0038 * 1.3)
			await dial.setProfile(build(fromPreset(p), true, true).binding.profile)
			sim.grab()
			const s0 = sim.rotorAngle
			for (let i = 0; i <= 150; i++) {
				sim.drag(s0 + (1.8 * i) / 150)
				sim.step(1)
			}
			sim.release()
			sim.step(100)
			const wheel0 = Math.abs(sim.engine.flywheelSpeed)
			expect(wheel0).toBeGreaterThan(8)
			let wheelMax = 0
			let knobMax = 0
			for (let t = 0; t < 10000; t += 5) {
				sim.step(5)
				wheelMax = Math.max(wheelMax, Math.abs(sim.engine.flywheelSpeed))
				knobMax = Math.max(knobMax, Math.abs(sim.rotorSpeed))
			}
			expect(wheelMax).toBeLessThanOrEqual(wheel0)
			// The knob itself may run a little ahead of the wheel, never away from it.
			expect(knobMax).toBeLessThan(wheel0 + 1.2)
		})
	}
})

// State.hand: the estimated torque of the hand, in output units.
describe('the hand estimate', () => {
	async function turntable(name = 'Turntable') {
		const p = presets.find(p => p.name === name)!
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		await dial.setProfile(build(fromPreset(p), true, true).binding.profile)
		sim.step(3000)
		const hand: number[] = []
		const brake: number[] = []
		dial.on('state', s => {
			hand.push(s.hand)
			brake.push(brakingForce(s, 0.1, p.feel!.driveSpeed!))
		})
		return {sim, dial, hand, brake}
	}
	const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
	const rms = (a: number[]) => Math.sqrt(mean(a.map(v => v * v)))

	for (const name of ['Turntable']) {
		it(`${name} with no hand on it reads zero`, async () => {
			const {sim, hand, brake} = await turntable(name)
			sim.step(3000)
			expect(Math.abs(mean(hand))).toBeLessThan(0.003)
			expect(rms(hand)).toBeLessThan(0.012)
			expect(mean(brake)).toBeLessThan(0.05)
		})
	}
	it('a finger braking the platter reads as that torque, and more for more', async () => {
		// (the Finger feel: its clutch is firm enough not to stall under a firm finger)
		const {sim, hand, brake} = await turntable('Finger')
		const read = (finger: number) => {
			sim.setFinger(finger)
			sim.step(1500)
			hand.length = brake.length = 0
			sim.step(1500)
			return {hand: mean(hand), brake: mean(brake)}
		}
		const light = read(0.03)
		const firm = read(0.08)
		// The platter turns in +: the finger pushes in -.
		expect(light.hand).toBeCloseTo(-0.03, 2)
		expect(firm.hand).toBeCloseTo(-0.08, 2)
		expect(light.brake).toBeCloseTo(0.3, 1)
		expect(firm.brake).toBeCloseTo(0.8, 1)
		const off = read(0)
		expect(Math.abs(off.hand)).toBeLessThan(0.003)
	})
	it('holding the platter still by hand reads the whole clutch torque', async () => {
		const {sim, dial, hand, brake} = await turntable('Finger')
		sim.grab()
		sim.step(1500)
		hand.length = brake.length = 0
		sim.step(1000)
		// The drive pushes with its clutch limit; friction may hide up to 0.032 of it.
		const out = dial.state!.torque
		expect(out).toBeGreaterThan(0.1)
		expect(mean(hand)).toBeLessThan(-(out - 0.032) + 0.01)
		expect(mean(hand)).toBeGreaterThan(-out - 0.01)
		expect(mean(brake)).toBe(1)
	})
})

// The speed fade applies after the stiffness cap: a steep shape that the cap
// already cut down must still fade at its fade speed.
describe('speed fade on a steep shape', () => {
	const landscapePeak = (name: string, speed: number) => {
		const p = feels.find(p => p.name === name)!
		// The same feel with only its landscape left: no clicks, wheel or drag.
		const c = fromPreset(p)
		Object.assign(c.feel, {clickAmp: 0, flyEngage: 0, viscous: 0, coulomb: 0})
		const e = new Engine() // device defaults: torque limit 0.5, max stiffness 8
		e.setGlobal(Global.IDLE_CORRECTION, 0)
		e.setGlobal(Global.DELAY_COMP, 0) // no automatic damping: the landscape alone
		expect(e.setProfile(toWire(build(c, true, true).binding.profile), 0)).toBe(true)
		let peak = 0
		let a = 0
		const dt = 0.00025
		for (let i = 0; i < 8000; i++) {
			const t = Math.abs(e.update((a += speed * dt), speed, dt))
			if (i > 2000) peak = Math.max(peak, t)
		}
		return peak
	}
	it('Ratchet wheel (ratchet, 40 per turn) at 12 rad/s has under 20% of its landscape torque at 0.5 rad/s', () => {
		const slow = landscapePeak('Ratchet wheel', 0.5)
		const fast = landscapePeak('Ratchet wheel', 12)
		expect(slow).toBeGreaterThan(0.01)
		expect(fast / slow).toBeLessThan(0.2)
		// fade = 1 / (1 + (v / 5)^2): 0.99 and 0.148
		expect(fast / slow).toBeCloseTo(0.148 / 0.99, 1)
	})
	// (on a jog the fade follows the value, see below)
	for (const p of presets.filter(p => (p.feel?.fadeSpeed ?? 0) > 0 && (p.feel?.strength ?? 0.5) > 0 && p.type === 'endless' && !((p.feel?.jogGain ?? 0) > 1))) {
		it(`${p.name} fades by its fade speed`, () => {
			const f = p.feel!.fadeSpeed!
			const ratio = landscapePeak(p.name, 12) / landscapePeak(p.name, 0.3)
			expect(ratio).toBeCloseTo((1 + (0.3 / f) ** 2) / (1 + (12 / f) ** 2), 1)
		})
	}
})

describe('Timecode jog', () => {
	const run = (speed: number, ms: number) => {
		const p = presets.find(p => p.name === 'Timecode jog')!
		const c = fromPreset(p)
		// The detents alone: no clicks, and no free-wheel pushing along.
		Object.assign(c.feel, {clickAmp: 0, viscous: 0, flyEngage: 0})
		const e = new Engine() // device defaults
		e.setGlobal(Global.IDLE_CORRECTION, 0)
		e.setGlobal(Global.DELAY_COMP, 0)
		const w = toWire(build(c, true, true).binding.profile)
		expect(e.setProfile(w, 0)).toBe(true)
		let peak = 0
		let a = 0
		const dt = 0.00025
		const n = Math.round(ms / 1000 / dt)
		for (let i = 0; i < n; i++) {
			const t = Math.abs(e.update((a += speed * dt), speed, dt))
			if (i > n / 4) peak = Math.max(peak, t)
		}
		return {peak, frames: e.index, knobFrames: a / w.period}
	}
	it('turned slowly it goes a frame per detent with the full landscape', () => {
		const r = run(0.5, 2000)
		expect(Math.abs(r.frames - r.knobFrames)).toBeLessThan(1.5)
		expect(r.peak).toBeGreaterThan(0.1)
	})
	it('spun hard and let go, it keeps scrolling by itself, then stops on a frame', async () => {
		const p = presets.find(p => p.name === 'Timecode jog')!
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		const c = fromPreset(p)
		c.feel.clickAmp = 0 // the clicks coming back as it slows tap the speed on purpose
		const b = build(c, true, true)
		await dial.setProfile(b.binding.profile)
		sim.grab()
		const s0 = sim.rotorAngle
		// About 15 rad/s for 0.12 s.
		for (let i = 0; i <= 120; i++) {
			sim.drag(s0 + (1.8 * i) / 120)
			sim.step(1)
		}
		sim.release()
		const atRelease = b.frame!(dial.state!)
		sim.step(1000)
		// A second later it still turns, and the timeline has run on by seconds.
		expect(Math.abs(dial.state!.velocity)).toBeGreaterThan(3)
		expect(b.frame!(dial.state!) - atRelease).toBeGreaterThan(48)
		// It slows down smoothly to the end: no detent catches it on the way (a catch
		// stops it within a few ms; the velocity noise alone moves it by about 0.6 rad/s),
		// and it comes to rest in the bottom of a detent.
		const speeds: number[] = []
		for (let i = 0; i < 20000; i++) {
			sim.step(1)
			speeds.push(Math.abs(sim.rotorSpeed))
		}
		let jolt = 0
		for (let i = 20; i < speeds.length; i++) if (speeds[i - 20] > 0.6) jolt = Math.max(jolt, speeds[i - 20] - speeds[i])
		expect(jolt).toBeLessThan(1)
		expect(Math.abs(dial.state!.velocity)).toBeLessThan(0.05)
		const period = (2 * Math.PI) / 72
		const off = dial.state!.angle / period - Math.round(dial.state!.angle / period)
		expect(Math.abs(off)).toBeLessThan(0.1)
	})
	it('spun fast it covers many times more, and the detents are gone', () => {
		const slow = run(0.5, 2000)
		const fast = run(12, 2000)
		expect(fast.frames / fast.knobFrames).toBeGreaterThan(8)
		expect(fast.peak / slow.peak).toBeLessThan(0.05)
	})
})

describe('Feather', () => {
	const p = () => presets.find(p => p.name === 'Feather')!
	it('turned by hand, the motor pushes along with most of its own friction', async () => {
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		await dial.setProfile(build(fromPreset(p()), true, true).binding.profile)
		const torque: number[] = []
		dial.on('state', s => torque.push(s.torque))
		sim.grab()
		let target = sim.rotorAngle
		for (let i = 0; i < 1500; i++) {
			sim.drag((target += 0.003))
			sim.step(1)
			if (i === 500) torque.length = 0
		}
		const mean = torque.reduce((x, y) => x + y, 0) / torque.length
		// 0.7 of the rotor drag at 3 rad/s, in output units: 0.7 * (0.032 + 0.0038 * 3)
		expect(mean).toBeCloseTo(0.7 * (0.032 + 0.0038 * 3), 2)
		// Let go: nothing pushes once it has stopped.
		sim.release()
		sim.step(2000)
		torque.length = 0
		sim.step(500)
		expect(Math.max(...torque.map(Math.abs))).toBeLessThan(0.01)
	})
	it('with the drag globals 30% too high it still comes to a stop by itself', async () => {
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		sim.engine.setGlobal(Global.ROTOR_DRAG, 0.032 * 1.3)
		sim.engine.setGlobal(Global.ROTOR_DRAG_SPEED, 0.0038 * 1.3)
		await dial.setProfile(build(fromPreset(p()), true, true).binding.profile)
		sim.grab()
		const s0 = sim.rotorAngle
		for (let i = 0; i <= 300; i++) {
			sim.drag(s0 + (3 * i) / 300)
			sim.step(1)
		}
		sim.release()
		sim.step(3000)
		expect(Math.abs(sim.rotorSpeed)).toBeLessThan(0.05)
	})
})

// A free-wheel that coasts towards the end of its range slows down ahead of it
// and arrives at walking pace: a small overshoot, no ringing against the wall,
// and the rebound does not start the wheel the other way. Also with 4 ms of
// torque delay in the simulator, where the wall alone used to ring.
describe('a free-wheel running into its end', () => {
	async function hit(speed: number, hard: boolean, torqueDelay: number) {
		const c = fromPreset(feels.find(p => p.name === 'Bounded wheel')!)
		if (hard) Object.assign(c.feel, {softEnds: 0, endStiffness: 20, endDamping: 0.1, endImpact: 0.35})
		const sim = new SimulatorTransport({autoRun: false, rotor: {torqueDelay}})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		const built = build(c, true, true)
		await dial.setProfile(built.binding.profile)
		const w = dial.wireProfile!
		sim.step(50)
		// Walk to 2 rad before the upper end, then flick into it.
		sim.grab()
		let a0 = sim.rotorAngle
		const near = a0 + (w.maxAngle - dial.state!.angle) - 2.0
		for (let i = 1; i <= 3000; i++) {
			sim.drag(a0 + ((near - a0) * i) / 3000)
			sim.step(1)
		}
		sim.step(300)
		a0 = sim.rotorAngle
		const n = Math.round((1.5 / speed) * 1000 * 2)
		for (let i = 1; i <= n; i++) {
			sim.drag(a0 + 1.5 * (i / n) ** 2)
			sim.step(1)
		}
		const released = sim.rotorSpeed
		sim.release()
		const edge = sim.rotorAngle + (w.maxAngle - dial.state!.rawAngle)
		let over = 0
		let hitAt = -1
		let arrival = 0
		let backAt = -1
		let reversals = 0
		let dir = 0
		let guard = false
		for (let t = 0; t < 4000; t++) {
			sim.step(1)
			const v = sim.rotorSpeed
			if (hitAt < 0 && sim.rotorAngle > edge) {
				hitAt = t
				arrival = v
			}
			over = Math.max(over, sim.rotorAngle - edge)
			if (hitAt >= 0 && backAt < 0 && sim.rotorAngle < edge) backAt = t - hitAt
			const d = v > 0.3 ? 1 : v < -0.3 ? -1 : dir
			if (d !== dir) {
				if (dir !== 0) reversals++
				dir = d
			}
			if (dial.state!.flags & SF.RUNAWAY) guard = true
		}
		return {sim, dial, built, released, arrival, hitAt, over, backAt, reversals, guard, rest: sim.rotorAngle - edge, edge, w}
	}
	const DEG = Math.PI / 180
	const cases = [
		[15, 0],
		[25, 0],
		[15, 0.004],
		[25, 0.004],
	]
	for (const hard of [false, true]) {
		for (const [speed, delay] of cases) {
			it(`Bounded wheel${hard ? ' with hard ends' : ''} flicked at ${speed} rad/s (torque delay ${delay * 1000} ms) arrives slowly and stays at the end`, async () => {
				const r = await hit(speed, hard, delay)
				expect(r.released).toBeGreaterThan(speed * 0.85)
				// It does get there, at walking pace, and hardly overshoots.
				expect(r.hitAt).toBeGreaterThanOrEqual(0)
				expect(r.arrival).toBeGreaterThan(0)
				// (the flick is let go only 0.5 rad before the end, well over the speed
				// allowed there; with the torque delay the brake bites a little later)
				expect(r.arrival).toBeLessThan(delay ? 5 : 3)
				expect(r.over).toBeLessThan(3 * DEG)
				// It stays at the end: within a degree either side (with the torque delay
				// the end throws it back a few degrees).
				expect(r.rest).toBeLessThan(1 * DEG)
				expect(r.rest).toBeGreaterThan(-(delay ? 6 : 1) * DEG)
				expect(r.reversals).toBeLessThan(4)
				expect(r.guard).toBe(false)
				expect(r.sim.engine.flywheelSpeed).toBe(0)
				expect(Math.abs(r.sim.rotorSpeed)).toBeLessThan(0.01)
				// Thrown back a little or not, it reads exactly the end (end latch).
				expect(r.dial.state!.angle).toBe(Math.fround(r.w.maxAngle)) // float32 on the wire
				expect(r.dial.state!.flags & SF.RESTING).toBeTruthy()
				expect(r.built.binding.toValue(r.dial.state!)).toBe(r.built.binding.toValue({...r.dial.state!, angle: r.w.maxAngle}))
				expect(r.built.format(r.dial.state!)).toBe(r.built.format({...r.dial.state!, angle: r.w.maxAngle}))
			})
		}
	}
})

describe('the end latch', () => {
	it('a hand turning back from the end sees the value follow within 0.5 s, without a step', async () => {
		for (const speed of [0.2, 1, 4]) {
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			await dial.setProfile(build(fromPreset(feels.find(p => p.name === 'Bounded wheel')!), true, true).binding.profile)
			const w = dial.wireProfile!
			sim.step(50)
			sim.grab()
			let a0 = sim.rotorAngle
			// Into the end (a little past it), wait, then turn back 0.6 rad at a steady speed.
			const past = a0 + (w.maxAngle - dial.state!.angle) + 0.03
			for (let i = 1; i <= 2000; i++) {
				sim.drag(a0 + ((past - a0) * i) / 2000)
				sim.step(1)
			}
			sim.step(500)
			expect(dial.state!.angle).toBe(Math.fround(w.maxAngle))
			a0 = sim.rotorAngle
			const edge = a0 + (w.maxAngle - dial.state!.rawAngle)
			let last = dial.state!.angle
			let step = 0
			let follows = -1
			const perState = (speed * 2.5) / 1000 // what the hand itself moves per state (400 Hz)
			dial.on('state', s => {
				step = Math.max(step, Math.abs(s.angle - last))
				last = s.angle
			})
			const n = Math.round((0.6 / speed) * 1000)
			for (let i = 1; i <= n + 600; i++) {
				sim.drag(a0 - 0.6 * Math.min(1, i / n))
				sim.step(1)
				const behind = dial.state!.angle - (w.maxAngle - (edge - sim.rotorAngle))
				// From when the knob is 0.17 rad off the end, the value is with it.
				if (follows < 0 && edge - sim.rotorAngle > 0.02 && Math.abs(behind) < 0.01) follows = i
			}
			expect(follows).toBeGreaterThan(0)
			// A slow hand is let go at 0.17 rad from the end; a faster one earlier.
			expect(follows).toBeLessThan(Math.min(0.17 / speed, 0.6) * 1000 + 500)
			// (the 0.17 rad it was held back fades in over 0.1 s: up to about 7 mrad per state on top of the hand)
			expect(step).toBeLessThan(perState + 0.009)
			expect(Math.abs(dial.state!.angle - (w.maxAngle - (edge - sim.rotorAngle)))).toBeLessThan(0.02)
		}
	})
	it('a detented bounded feel resting one detent before the end still reads that detent', async () => {
		const period = (10 * Math.PI) / 180
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 400})
		await dial.connect(sim)
		await dial.setProfile(makeProfile({period, strength: 0.4, energy: p => -Math.cos(2 * Math.PI * p), bounded: true, minAngle: 0, maxAngle: 10 * period, initialAngle: 8 * period, endStiffness: 20, endDamping: 0.1}))
		sim.step(200)
		// Up to the end (touching the wall), then back by one detent and let go.
		sim.grab()
		let a0 = sim.rotorAngle
		for (let i = 1; i <= 800; i++) {
			sim.drag(a0 + ((2 * period + 0.03) * i) / 800)
			sim.step(1)
		}
		sim.step(300)
		expect(dial.state!.angle).toBe(Math.fround(10 * period))
		expect(dial.state!.index).toBe(10)
		a0 = sim.rotorAngle
		for (let i = 1; i <= 300; i++) {
			sim.drag(a0 - ((period + 0.03) * i) / 300)
			sim.step(1)
		}
		sim.release()
		sim.step(1500)
		expect(dial.state!.index).toBe(9)
		expect(dial.state!.flags & SF.RESTING).toBeTruthy()
		expect(dial.state!.angle).toBeCloseTo(9 * period, 6)
		// And let go right at the end it reads the end.
		sim.grab()
		a0 = sim.rotorAngle
		for (let i = 1; i <= 300; i++) {
			sim.drag(a0 + ((period + 0.02) * i) / 300)
			sim.step(1)
		}
		sim.release()
		sim.step(1500)
		expect(dial.state!.angle).toBe(Math.fround(10 * period))
	})
})

// Center-detent feels: level everywhere, one narrow notch in the middle.
describe('the center notch', () => {
	for (const name of ['Pan']) {
		const p = presets.find(p => p.name === name)!
		it(`${name}: the landscape is flat with one well at the center and no rim`, () => {
			const w = toWire(build(fromPreset(p), true, true).binding.profile)
			const n = w.table.length
			const range = w.maxAngle - w.minAngle
			const half = ((Number(p.opts!.notchWidth) * Math.PI) / 180 / 2 / range) * (n - 1)
			const mid = (n - 1) / 2
			expect(w.table[mid]).toBe(0)
			let energy = 0
			let top = 0
			let bottom = 0
			for (let i = 0; i < n; i++) {
				// No torque at all outside the notch; inside, always towards the center.
				if (Math.abs(i - mid) > half + 1) expect(w.table[i]).toBe(0)
				else if (i !== mid) expect(Math.sign(w.table[i])).not.toBe(Math.sign(i - mid))
				if (i > 0) energy -= (w.table[i] + w.table[i - 1]) / 2
				top = Math.max(top, energy)
				bottom = Math.min(bottom, energy)
			}
			expect(top).toBe(0) // never above the level it starts from: no hill around the notch
			expect(bottom).toBeLessThan(-100)
			expect(energy).toBe(0) // the same level on both sides
		})
		it(`${name}: dropped into the notch it reads exactly the center, outside it stays where it is left`, async () => {
			const run = async (offDeg: number) => {
				const sim = new SimulatorTransport({autoRun: false})
				const dial = new DetentDial({streamHz: 400})
				await dial.connect(sim)
				const b = build(fromPreset(p), true, true)
				await dial.setProfile(b.binding.profile)
				sim.step(300)
				sim.grab()
				const a0 = sim.rotorAngle
				for (let i = 1; i <= 600; i++) {
					sim.drag(a0 + (((offDeg * Math.PI) / 180) * i) / 600)
					sim.step(1)
				}
				sim.step(300)
				const held = dial.state!.torque
				const letGo = dial.state!.angle
				sim.release()
				sim.step(2500)
				return {s: dial.state!, text: b.format(dial.state!), value: b.binding.toValue(dial.state!) as number, held, letGo, w: dial.wireProfile!}
			}
			const center = 'C'
			for (const off of [3, -4]) {
				const r = await run(off)
				expect(r.s.flags & SF.RESTING).toBeTruthy()
				expect(Math.abs(r.s.angle - r.w.maxAngle / 2)).toBeLessThan(1e-5)
				expect(r.value).toBe(0.5)
				expect(r.text).toBe(center)
				expect(Math.abs(r.held)).toBeGreaterThan(0.05) // the notch pulled while it was held off center
			}
			for (const off of [25, -40]) {
				const r = await run(off)
				expect(Math.abs(r.held)).toBeLessThan(0.065) // level: only the pot's dry friction (0.055) holds here
				// Heavy, it trails the hand by up to a degree. Let go, only the friction springs back, 0.6 degrees.
				expect(Math.abs((r.s.angle - r.w.maxAngle / 2) * (180 / Math.PI) - off)).toBeLessThan(1.5)
				expect(Math.abs(r.s.angle - r.letGo) * (180 / Math.PI)).toBeLessThan(1)
				expect(r.text).not.toBe(center)
			}
		})
	}
})

// Potentiometer feels: heavy like damping grease, no clicks, under the stable
// limit of 0.1 damping in all.
describe('pot feels', () => {
	for (const name of ['Hard walls', 'Pan']) {
		it(`${name} is heavy to turn, has no clicks and stays where it is left`, async () => {
			const p = presets.find(p => p.name === name)!
			const profile = build(fromPreset(p), true, true).binding.profile
			expect(profile.viscous).toBeGreaterThanOrEqual(0.07)
			expect(profile.viscous).toBeLessThanOrEqual(0.09)
			expect(profile.clickAmp ?? 0).toBe(0)
			const w = toWire(profile)
			// Viscosity plus the automatic damping of the steepest slope stays under 0.1, and so do the ends.
			const slope = Math.max(...Array.from(w.table, (t, i) => (i ? Math.abs(t - w.table[i - 1]) : 0))) / 127
			const step = (w.maxAngle - w.minAngle) / (w.table.length - 1)
			const stiffness = w.table.length > 1 && w.maxAngle > w.minAngle ? Math.min(8, (w.strength * slope) / step) : 0
			expect(profile.viscous! + stiffness * 0.003).toBeLessThan(0.1)
			expect(profile.viscous! + profile.endDamping!).toBeLessThan(0.1)
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			await dial.setProfile(profile)
			sim.step(200)
			sim.grab()
			let a0 = sim.rotorAngle
			for (let i = 1; i <= 1000; i++) {
				sim.drag(a0 - (1.3 * i) / 1000)
				sim.step(1)
			}
			sim.step(300)
			a0 = sim.rotorAngle
			const torque: number[] = []
			dial.on('state', s => torque.push(s.torque))
			// 2 rad/s over 1 rad, outside the notch.
			for (let i = 1; i <= 500; i++) {
				sim.drag(a0 + i / 500)
				sim.step(1)
				if (i === 200) torque.length = 0
			}
			const drag = -torque.reduce((a, b) => a + b, 0) / torque.length
			expect(drag).toBeGreaterThan(0.065) // 0.075 * 2 rad/s * torque limit 0.5 (+ dry friction)
			expect(drag).toBeLessThan(0.11)
			sim.release()
			sim.step(1500)
			const left = sim.rotorAngle
			expect(Math.abs(left - (a0 + 1))).toBeLessThan(0.05)
			sim.step(1000)
			expect(Math.abs(sim.rotorAngle - left)).toBeLessThan(0.001)
		})
	}
})

// Gravel and Sandpaper are one shape, `rough`, with different coefficients.
describe('the rough shape', () => {
	// The wire tables of the two presets when they were separate shapes (gravel: 7 bumps, seed 11; sandpaper: 16 bumps, seed 5).
	const before: Record<string, number[]> = {
		Gravel: [-6, -12, -23, -32, -36, -37, -33, -25, -14, -6, -6, -12, -17, -20, -21, -19, -15, -9, -7, -24, -53, -77, -92, -96, -89, -71, -45, -13, 25, 65, 98, 120, 127, 120, 98, 65, 26, -4, -21, -34, -42, -45, -43, -36, -25, -11, 13, 44, 74, 94, 104, 101, 87, 62, 30, 3, -12, -22, -28, -32, -31, -27, -20, -11],
		Sandpaper: [22, 52, 73, 52, 3, -41, -58, -41, -14, -8, -11, -8, 19, 71, 100, 71, 18, -10, -14, -10, -1, 6, 8, 6, -3, -15, -22, -15, -31, -90, -127, -90, -6, 68, 96, 68, 26, 21, 29, 21, 4, -6, -8, -6, 1, 7, 11, 7, -11, -44, -62, -44, -15, -8, -12, -8, -11, -28, -40, -28, -1, 25, 35, 25],
	}
	const table = (c: ReturnType<typeof fromPreset>) => Array.from(toWire(build(c, true, true).binding.profile).table)
	for (const name of ['Gravel', 'Sandpaper']) {
		it(`${name} is the rough shape and gives the table it gave before`, () => {
			const p = presets.find(p => p.name === name)!
			expect(p.shape).toBe('rough')
			const now = table(fromPreset(p))
			expect(now.length).toBe(before[name].length)
			const diff = Math.max(...now.map((v, i) => Math.abs(v - before[name][i])))
			expect(diff).toBe(0) // of 127
		})
	}
	it('the grain sweeps from gravel to sandpaper without a jump, and the pattern is deterministic', () => {
		const c = fromPreset(presets.find(p => p.name === 'Gravel')!)
		const at = (grain: number, seed = 11) => shapeSamples('rough', {grain, seed})
		let last = at(3)
		let biggest = 0
		for (let g = 3.02; g <= 16.001; g += 0.02) {
			const s = at(g)
			biggest = Math.max(biggest, ...s.map((v, i) => Math.abs(v - last[i])))
			last = s
		}
		expect(biggest).toBeLessThan(0.15) // of a range of 2, per 0.02 of grain
		expect(at(7)).toEqual(at(7))
		expect(at(7, 5)).not.toEqual(at(7, 11))
		// More grain: more bumps (zero crossings of the torque) per period, and a steeper table for the same strength.
		const crossings = (s: number[]) => s.filter((v, i) => (v - s[(i + s.length - 1) % s.length]) * (s[(i + 1) % s.length] - v) < 0).length
		expect(crossings(at(14))).toBeGreaterThan(crossings(at(4)))
		// Out of range values are clamped to the shape's parameter range.
		expect(shapeValues('rough', {grain: 99}).grain).toBe(64)
		// Finer than 16 grains the table grows to keep 4 samples a bump, up to the whole table.
		expect(at(16).length).toBe(64)
		expect(at(16.5).length).toBe(68)
		expect(at(64).length).toBe(256)
		expect(crossings(at(64))).toBeGreaterThan(crossings(at(16)))
		expect(shapeValues('rough')).toEqual({grain: 7, seed: 11})
		expect(shapeValues('sine')).toEqual({bottom: 0, top: 0, gamma: 0})
		expect(c.shapeOpts).toEqual({grain: 7, seed: 11})
		// Sine without flats is the plain sine; the flats change it.
		expect(shapeSamples('sine', {bottom: 0, top: 0})).toEqual(shapeSamples('sine'))
		expect(shapeSamples('sine', {top: 0.62})).not.toEqual(shapeSamples('sine'))
		expect(shapeSamples('sine', {gamma: 0})).toEqual(shapeSamples('sine'))
	})
})

describe('scale rotation of the presets', () => {
	it('every preset says where its scale sits, and the page draws just that', () => {
		for (const p of presets) {
			expect(p.markOffset, p.name).toBeTypeOf('number')
			const c = fromPreset(p)
			expect(c.markOffset, p.name).toBe(p.markOffset)
			expect(build(c, true, true).binding.profile.markOffset, p.name).toBeCloseTo((p.markOffset! * Math.PI) / 180, 12)
		}
	})
})

describe('Loose gear', () => {
	it('clacks when shaken in the gap, and let go anywhere it comes to rest in silence', async () => {
		const sim = new SimulatorTransport({autoRun: false})
		const dial = new DetentDial({streamHz: 1000})
		await dial.connect(sim)
		await dial.setProfile(build(fromPreset(presets.find(p => p.name === 'Loose gear')!), true, true).binding.profile)
		let guard = false
		let peak = 0
		dial.on('state', s => {
			if (s.flags & SF.RUNAWAY) guard = true
			peak = Math.max(peak, Math.abs(s.torque))
		})
		const limit = dial.info!.globals[Global.TORQUE_LIMIT]
		sim.grab()
		const a0 = sim.rotorAngle
		// A hand going back and forth by 9 degrees, twice a second: from tooth to tooth.
		for (let i = 0; i < 2000; i++) {
			sim.drag(a0 + 0.16 * Math.sin((i / 1000) * 4 * Math.PI))
			sim.step(1)
		}
		expect(peak).toBeGreaterThan(0.3 * limit)
		for (const turn of [0.05, 0.12, 0.2, 0.3, 0.45]) {
			for (let i = 1; i <= 300; i++) {
				sim.drag(a0 + (turn * i) / 300)
				sim.step(1)
			}
			sim.release()
			sim.step(1500)
			peak = 0
			const at = sim.rotorAngle
			sim.step(1500)
			expect(Math.abs(sim.rotorAngle - at)).toBeLessThan(0.01)
			expect(peak).toBeLessThan(0.05 * limit + 0.01)
			sim.grab()
		}
		expect(guard).toBe(false)
	})
})
