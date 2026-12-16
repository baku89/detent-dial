import {describe, expect, it} from 'vitest'
import {DetentDial} from '../src/lib/dial'
import * as params from '../src/lib/params'
import {makeProfile, type Profile} from '../src/lib/profile'
import {FrameReader, Global, INFO_SIZE, Msg, SF, buildFrame, type State} from '../src/lib/protocol'
import type {Transport} from '../src/lib/transport'
import {shapeEnergy, shapes} from '../src/lib/shapes'
import {SIMULATOR_HARDWARE, SimulatorTransport} from '../src/lib/simulator'

async function setup() {
	const sim = new SimulatorTransport({autoRun: false})
	const dial = new DetentDial({streamHz: 400})
	await dial.connect(sim)
	return {sim, dial}
}

/** Peak-to-peak of the angle over a window of simulated time. */
function swing(sim: SimulatorTransport, dial: DetentDial, ms: number) {
	let lo = Infinity
	let hi = -Infinity
	const off = dial.on('state', s => {
		lo = Math.min(lo, s.rawAngle)
		hi = Math.max(hi, s.rawAngle)
	})
	sim.step(ms)
	off()
	return hi - lo
}

describe('DetentDial over the simulator', () => {
	it('connects, reads info and streams state', async () => {
		const {sim, dial} = await setup()
		expect(dial.info?.hardware).toBe(SIMULATOR_HARDWARE)
		expect(dial.info?.globals[Global.MAX_SLOPE]).toBe(8)
		expect(dial.info?.loopHz).toBe(4000)
		const states: State[] = []
		dial.on('state', s => states.push(s))
		sim.step(100)
		expect(states.length).toBe(40)
		expect(states[0].flags & SF.CALIBRATED).toBeTruthy()
		await dial.disconnect()
		expect(dial.connected).toBe(false)
	})

	it('acks profiles and rejects invalid ones', async () => {
		const {dial} = await setup()
		const w = await dial.setProfile(makeProfile({period: 0.3, strength: 0.5, energy: shapes.sine, profileId: 3}))
		expect(w.table.length).toBe(64)
		await expect(dial.setProfile(makeProfile({period: -1}))).rejects.toThrow(/rejected/)
		await dial.setGlobal(Global.TORQUE_LIMIT, 0.5)
		expect(dial.info?.globals[Global.TORQUE_LIMIT]).toBe(0.5)
	})

	it('times out when nothing answers', async () => {
		// Answers GET_INFO (so the connection is accepted) and nothing else: no states either,
		// which connect() waits for no longer than bootTimeoutMs.
		const dial = new DetentDial({ackTimeoutMs: 10, retries: 1, bootTimeoutMs: 50})
		let profiles = 0
		const t: Transport = {
			name: 'mute',
			onData: null,
			onClose: null,
			open: async () => {},
			close: async () => {},
			send: async bytes => {
				for (const f of new FrameReader().push(bytes)) {
					if (f.type === Msg.GET_INFO) t.onData?.(buildFrame(Msg.INFO, new Uint8Array(INFO_SIZE)))
					if (f.type === Msg.SET_PROFILE) profiles++
				}
			},
		}
		await dial.connect(t)
		await expect(dial.setProfile(makeProfile())).rejects.toThrow(/no ack/)
		expect(profiles).toBe(2)
	})

	it('adds sensor noise to the velocity (about 0.2 rad/s rms) unless turned off', async () => {
		const rms = async (velocityNoise?: number) => {
			const sim = new SimulatorTransport({autoRun: false, rotor: velocityNoise === undefined ? {} : {velocityNoise}})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			const v: number[] = []
			// Only the first 100 ms: after that the knob counts as resting and reports 0.
			dial.on('state', s => v.push(s.velocity))
			sim.step(100)
			return Math.sqrt(v.reduce((a, x) => a + x * x, 0) / v.length)
		}
		const on = await rms()
		expect(on).toBeGreaterThan(0.12)
		expect(on).toBeLessThan(0.3)
		expect(await rms(0)).toBe(0)
	})

	it('waits for a booting device, then gives up', async () => {
		// Starts answering GET_INFO only at the third request, like an ESP32 after a reset.
		let asked = 0
		const slow: Transport = {
			name: 'slow',
			onData: null,
			onClose: null,
			open: async () => {},
			close: async () => {},
			send: async bytes => {
				for (const f of new FrameReader().push(bytes))
					if (f.type === Msg.GET_INFO && ++asked >= 3) slow.onData?.(buildFrame(Msg.INFO, new Uint8Array(INFO_SIZE)))
			},
		}
		const dial = new DetentDial({bootPollMs: 20, bootTimeoutMs: 500})
		await dial.connect(slow)
		expect(asked).toBe(3)
		expect(dial.connected).toBe(true)

		let closed = false
		const dead: Transport = {
			name: 'dead',
			onData: null,
			onClose: null,
			open: async () => {},
			close: async () => void (closed = true),
			send: async () => {},
		}
		const dial2 = new DetentDial({bootPollMs: 20, bootTimeoutMs: 100})
		await expect(dial2.connect(dead)).rejects.toThrow(/did not answer/)
		expect(closed).toBe(true)
		expect(dial2.connected).toBe(false)
	})

	const presets: [string, Partial<Profile>][] = [
		['coarse sine', {period: 0.5, strength: 0.7, energy: shapes.sine}],
		['fine clicks', {period: 0.06, strength: 1, energy: shapes.sine, clickAmp: 0.3, clickMs: 4}],
		['notch', {period: 0.35, strength: 0.8, energy: shapeEnergy('sine', {top: 0.62})}],
		['ratchet', {period: 0.3, strength: 0.8, energy: shapes.ratchet}],
		['heavy', {period: 0.4, strength: 0.5, energy: shapes.sine, viscous: 0.08, inertia: 0.0005}],
	]
	for (const [name, p] of presets) {
		it(`released rotor settles in a detent: ${name}`, async () => {
			const {sim, dial} = await setup()
			await dial.setProfile(makeProfile({initialAngle: 0, ...p}))
			const period = p.period!
			// Turn 2.4 detents by hand, then let go.
			sim.grab()
			for (let i = 0; i <= 300; i++) {
				sim.drag((2.4 * period * i) / 300)
				sim.step(1)
			}
			sim.release()
			const early = swing(sim, dial, 300)
			sim.step(1200)
			const late = swing(sim, dial, 300)
			expect(late).toBeLessThanOrEqual(early + 1e-9) // no growing oscillation
			expect(late).toBeLessThan(period * 0.02) // at rest
			const s = dial.state!
			expect(Math.abs(s.velocity)).toBeLessThan(0.02)
			// Shapes with a restoring slope everywhere rest close to a detent center
			// (notch, ratchet and slope-capped fine detents have regions too weak to overcome friction).
			const off = s.angle / period - Math.round(s.angle / period)
			if (p.energy === shapes.sine && period >= 0.3) expect(Math.abs(off)).toBeLessThan(0.25)
			expect(Math.abs(s.index - s.angle / period)).toBeLessThanOrEqual(0.551) // index has hysteresis
		})
	}

	// A torque against the measured acceleration shook the knob at about 30 Hz once the virtual
	// mass was a few times the rotor's, spinning and left alone alike (2026-12-09).
	for (const inertia of [0.005, 0.05, 0.5]) {
		it(`heavy virtual inertia spins and comes to rest without shaking: ${inertia}`, async () => {
			const {sim, dial} = await setup()
			await dial.setProfile(makeProfile({inertia, flyEngage: 5, flyCoupling: 0.05, flyDecay: 0.6}))
			// Spin it up to about 15 rad/s by hand, then let go.
			sim.grab()
			let target = sim.rotorAngle
			for (let i = 0; i < 600; i++) {
				target += (15 * Math.min(1, i / 300)) / 1000
				sim.drag(target)
				sim.step(1)
			}
			sim.release()
			// While it coasts, the torque does not slam back and forth.
			let flips = 0
			let last = 0
			let off = dial.on('state', s => {
				const sign = s.torque > 0.05 ? 1 : s.torque < -0.05 ? -1 : 0
				if (sign !== 0 && sign !== last) {
					if (last !== 0) flips++
					last = sign
				}
			})
			sim.step(1500)
			off()
			expect(flips).toBeLessThan(4)
			// Held still, then left alone: it rests, and the motor stays quiet.
			sim.grab()
			sim.step(1500)
			sim.release()
			sim.step(3000)
			let peak = 0
			off = dial.on('state', s => (peak = Math.max(peak, Math.abs(s.torque))))
			const late = swing(sim, dial, 500)
			off()
			expect(late).toBeLessThan(0.01)
			expect(peak).toBeLessThan(0.05)
		})
	}

	it('hard wall stops a thrown knob without ringing forever', async () => {
		const {sim, dial} = await setup()
		const b = params.number({min: 0, max: 100, value: 90})
		await dial.setProfile(b.profile)
		sim.grab()
		const start = sim.rotorAngle
		for (let i = 0; i <= 150; i++) {
			sim.drag(start + (0.55 * i) / 150) // ends 0.08 rad past the wall
			sim.step(1)
		}
		sim.release()
		sim.step(1500)
		const late = swing(sim, dial, 300)
		expect(late).toBeLessThan(0.005)
		expect(b.toValue(dial.state!)).toBeGreaterThan(95)
		expect(dial.state!.rawAngle - b.profile.maxAngle).toBeLessThan(0.05)
	})

	it('return to center springs back', async () => {
		const {sim, dial} = await setup()
		const b = params.returnToCenter()
		await dial.setProfile(b.profile)
		sim.grab()
		sim.drag(sim.rotorAngle + 0.5)
		sim.step(400)
		expect(b.toValue(dial.state!)).toBeGreaterThan(0.3)
		sim.release()
		sim.step(1500)
		expect(Math.abs(b.toValue(dial.state!))).toBeLessThan(0.08)
	})

	it('press increments the count and sets the flag', async () => {
		const {sim, dial} = await setup()
		let presses = 0
		dial.on('press', () => presses++)
		sim.step(10)
		sim.setPress(1.2)
		sim.step(10)
		expect(dial.state!.flags & SF.PRESSED).toBeTruthy()
		sim.setPress(0)
		sim.step(10)
		expect(dial.state!.flags & SF.PRESSED).toBe(0)
		expect(presses).toBe(1)
	})
})

describe('params', () => {
	const at = (angle: number, period: number) => ({angle, index: period ? Math.round(angle / period) : 0})
	it('number with steps', () => {
		const b = params.number({min: 0, max: 10, step: 0.5, value: 2.5})
		expect(b.profile.period).toBeCloseTo(b.profile.maxAngle / 20)
		expect(b.profile.initialAngle).toBeCloseTo(5 * b.profile.period)
		expect(b.toValue(at(b.profile.initialAngle, b.profile.period))).toBeCloseTo(2.5)
		expect(b.toValue(at(b.fromValue(10), b.profile.period))).toBe(10)
	})
	it('integer, enum, boolean', () => {
		const i = params.integer({min: -3, max: 3, value: -1})
		expect(i.toValue(at(i.profile.initialAngle, i.profile.period))).toBe(-1)
		const e = params.enumeration({options: ['a', 'b', 'c'], value: 'c'})
		expect(e.toValue(at(e.profile.initialAngle, e.profile.period))).toBe('c')
		expect(e.toValue({angle: 0, index: -4})).toBe('a')
		const t = params.boolean({value: true})
		expect(t.toValue(at(t.profile.initialAngle, t.profile.period))).toBe(true)
		expect(t.toValue({angle: 0, index: 0})).toBe(false)
	})
	it('log number', () => {
		const b = params.logNumber({min: 20, max: 20000, value: 632.45})
		expect(b.profile.initialAngle).toBeCloseTo(b.profile.maxAngle / 2, 2)
		expect(b.toValue({angle: b.profile.maxAngle, index: 0})).toBeCloseTo(20000)
		expect(b.toValue({angle: 0, index: 0})).toBeCloseTo(20)
	})
	it('magnetic snaps report the exact value', () => {
		const b = params.magnetic({min: 0, max: 100, positions: [25, 50], value: 50})
		expect(b.profile.tableSpan).toBe(true)
		expect(b.toValue({angle: b.fromValue(50.3), index: 0})).toBe(50)
		expect(b.toValue({angle: b.fromValue(70), index: 0})).toBeCloseTo(70)
	})
	it('endless', () => {
		const b = params.endless({detentsPerRev: 24})
		expect(b.profile.period).toBeCloseTo((2 * Math.PI) / 24)
		expect(b.toValue({angle: 1, index: 4})).toBeCloseTo((4 * 2 * Math.PI) / 24)
	})
})

describe('connecting to a knob whose motor starts late', () => {
	it('resolves once the first state comes, so the profile sent next is acked', async () => {
		// Like the firmware: GET_INFO is answered at once, but profiles are acked, and states sent,
		// only once the motor runs.
		let running = false
		const t: Transport = {
			name: 'late',
			onData: null,
			onClose: null,
			open: async () => {},
			close: async () => {},
			send: async bytes => {
				for (const f of new FrameReader().push(bytes)) {
					if (f.type === Msg.GET_INFO) t.onData?.(buildFrame(Msg.INFO, new Uint8Array(INFO_SIZE)))
					if (f.type === Msg.SET_PROFILE && running) t.onData?.(buildFrame(Msg.ACK, new Uint8Array([f.payload[0]!, 0])))
				}
			},
		}
		setTimeout(() => {
			running = true
			t.onData?.(buildFrame(Msg.STATE, new Uint8Array(64)))
		}, 600)
		const dial = new DetentDial({ackTimeoutMs: 50, retries: 1})
		const started = Date.now()
		await dial.connect(t)
		expect(Date.now() - started).toBeGreaterThanOrEqual(550)
		await expect(dial.setProfile(makeProfile())).resolves.toBeTruthy()
	})
})
