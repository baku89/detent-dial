import {describe, expect, it} from 'vitest'
import {build, fromPreset, presets} from '../src/demo/composer'
import {DetentDial} from '../src/lib/dial'
import {makeProfile} from '../src/lib/profile'
import {SF} from '../src/lib/protocol'
import {SimulatorTransport} from '../src/lib/simulator'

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
			const limit = (Math.min(p.feel!.driveTorque!, 0.4) + 0.07) * 0.5 // clutch + friction allowance, after the torque limit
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
			expect(speed / target).toBeGreaterThan(0.85)
			expect(speed / target).toBeLessThan(1.15)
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

describe('drive', () => {
	for (const driveTorque of [0.02, 0.3]) {
		it(`reaches the set speed with a clutch torque of ${driveTorque}`, async () => {
			const sim = new SimulatorTransport({autoRun: false})
			const dial = new DetentDial({streamHz: 400})
			await dial.connect(sim)
			await dial.setProfile(makeProfile({driveSpeed: 3.49, driveTorque}))
			const seen: number[] = []
			sim.step(2000)
			dial.on('state', s => seen.push(s.velocity))
			sim.step(2000)
			const speed = seen.reduce((a, b) => a + b, 0) / seen.length
			expect(speed / 3.49).toBeGreaterThan(0.85)
			expect(speed / 3.49).toBeLessThan(1.15)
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
