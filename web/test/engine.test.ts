import {describe, expect, it} from 'vitest'
import {Engine} from '../src/lib/engine'
import {makeProfile, toWire, energyToTorque, torqueToEnergy} from '../src/lib/profile'
import {Global, PF, SF, TF} from '../src/lib/protocol'
import {shapeEnergy, shapes} from '../src/lib/shapes'
import {sampleSpeedBezier, speedBezierGain, type SpeedBezier} from '../src/lib/speedCurve'

const DT = 0.001

function engine(p: Parameters<typeof makeProfile>[0], raw = 0) {
	const e = new Engine()
	e.setGlobal(Global.IDLE_CORRECTION, 0)
	// The expectations below are written for full torque and a stiffness cap of 3
	// (the device defaults are 0.5 and 8).
	e.setGlobal(Global.TORQUE_LIMIT, 1)
	e.setGlobal(Global.MAX_SLOPE, 3)
	e.setGlobal(Global.BRAKE_DERATE, 0) // the power guard has its own test
	expect(e.setProfile(toWire(makeProfile({initialAngle: 0, ...p})), raw)).toBe(true)
	return e
}

describe('profile', () => {
	it('differentiates energy to torque', () => {
		const n = 64
		const period = 0.5
		const e = Array.from({length: n}, (_, i) => -Math.cos((2 * Math.PI * i) / n))
		const t = energyToTorque(e, period, false)
		// tau = -dE/dtheta = -sin(2 pi p) * 2 pi / period
		for (let i = 0; i < n; i++)
			expect(t[i]).toBeCloseTo((-Math.sin((2 * Math.PI * i) / n) * 2 * Math.PI) / period, 0)
		const back = torqueToEnergy(t, period, false)
		expect(back[n / 2] - back[0]).toBeCloseTo(2, 1)
	})
	it('normalizes the table and keeps strength as the peak torque', () => {
		const w = toWire(makeProfile({period: 0.3, strength: 0.4, energy: shapes.sine}))
		expect(w.table.length).toBe(64)
		expect(Math.max(...w.table)).toBe(127)
		expect(Math.min(...w.table)).toBe(-127)
		expect(w.strength).toBeCloseTo(0.4)
		expect(w.table[0]).toBe(0)
	})
	it('folds the real slope into strength without normalize', () => {
		const w = toWire(makeProfile({period: 1, strength: 0.1, energy: shapes.sine, normalize: false}))
		expect(w.strength).toBeCloseTo(0.1 * 2 * Math.PI, 1)
	})
})

describe('engine', () => {
	it('rejects invalid profiles and keeps the previous one', () => {
		const e = engine({period: 0.5, strength: 0.5, energy: shapes.sine})
		const bad = toWire(makeProfile({period: -1}))
		expect(e.setProfile(bad, 0)).toBe(false)
		expect(e.profile.period).toBe(0.5)
		expect(e.setProfile(toWire(makeProfile({bounded: true, minAngle: 1, maxAngle: 0})), 0)).toBe(false)
		expect(e.setProfile(toWire(makeProfile({viscous: Infinity})), 0)).toBe(false)
	})

	it('sinusoidal landscape pulls toward the minima', () => {
		const period = 2.0 // wide enough that the slope cap does not bite
		const e = engine({period, strength: 0.5, energy: shapes.sine})
		expect(e.update(0.1 * period, 0, DT)).toBeLessThan(0)
		expect(e.update(-0.1 * period, 0, DT)).toBeGreaterThan(0)
		expect(e.update(0.9 * period, 0, DT)).toBeGreaterThan(0) // toward the next detent
		expect(Math.abs(e.update(0, 0, DT))).toBeLessThan(1e-6)
		expect(e.update(0.25 * period, 0, DT)).toBeCloseTo(-0.5, 2) // peak = strength
	})

	it('caps the stiffness at G_MAX_SLOPE', () => {
		const period = 0.05
		const e = engine({period, strength: 1, energy: shapes.sine})
		// Uncapped peak would be 1; the cap leaves max_slope / (2 pi / period).
		const peak = Math.abs(e.update(0.25 * period, 0, DT))
		expect(peak).toBeLessThan(0.03)
		expect(peak).toBeCloseTo(3 / ((2 * Math.PI) / period), 2)
	})

	it('ignores non-restoring steps when capping the stiffness', () => {
		// Torque ramps down gently (restoring) and jumps back up at the crest.
		const n = 64
		const torque = Array.from({length: n}, (_, i) => -((i + n / 2) % n) / (n / 2) + 1)
		const e = engine({period: 2, strength: 0.5, torque})
		// Restoring slope is 2 per period = 1 ratio/rad at strength 1: under the cap of 3.
		expect(e.effectiveGain(0)).toBeCloseTo(0.5, 2)
		const mirrored = engine({period: 2, strength: 0.5, torque: torque.map(t => -t)})
		expect(mirrored.effectiveGain(0)).toBeLessThan(0.1) // here the jump itself is restoring, so it is capped
	})

	it('sums overlapping pulses', () => {
		const e = engine({})
		e.pulse(0.3, 10, false)
		e.pulse(0.2, 10, false)
		expect(e.update(0, 0, DT)).toBeCloseTo(0.5)
		e.pulse(-0.1, 10, false)
		expect(e.update(0, 0, DT)).toBeCloseTo(0.4)
		e.pulse(0.4, 2, false) // fourth: replaces the one closest to its end
		expect(e.update(0, 0, DT)).toBeGreaterThan(0.4)
		for (let i = 0; i < 12; i++) e.update(0, 0, DT)
		expect(e.update(0, 0, DT)).toBe(0)
	})

	it('wall pushes back and reports the clamped value', () => {
		const e = engine({bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 2, endDamping: 0, endImpact: 0})
		const t = e.update(1.05, 0, DT)
		expect(t).toBeCloseTo(-0.1, 2)
		expect(e.angle).toBe(1)
		expect(e.rawAngle).toBeCloseTo(1.05)
		expect(e.flags & SF.AT_MAX).toBeTruthy()
		expect(e.update(-0.02, 0, DT)).toBeCloseTo(0.04, 2)
		// end_stiffness is capped at G_MAX_SLOPE (3 here), like the detents
		const stiff = engine({bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 50, endDamping: 0, endImpact: 0})
		expect(stiff.update(1.05, 0, DT)).toBeCloseTo(-0.15, 2)
		expect(e.flags & SF.AT_MIN).toBeTruthy()
		expect(e.update(0.5, 0, DT)).toBe(0)
		expect(e.flags & (SF.AT_MIN | SF.AT_MAX)).toBe(0)
	})

	it('hard wall damps fully going in and a little coming out, soft wall both ways', () => {
		const base = {bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0.1, endImpact: 0}
		const hard = engine(base)
		expect(hard.update(1.1, 0, DT)).toBe(0) // enter at rest
		// The damping acts on the velocity beyond the 0.25 rad/s noise floor.
		expect(hard.update(1.1, 2, DT)).toBeCloseTo(-0.1 * 1.75)
		expect(hard.update(1.1, -2, DT)).toBeCloseTo(0.1 * 1.75 * 0.4) // WALL_EXIT_DAMPING 0.4
		expect(hard.update(1.1, 0.2, DT)).toBe(0)
		// It fades in over the first 0.02 rad, so resting right on the edge is quiet.
		expect(hard.update(1.01, 2, DT)).toBeCloseTo(-0.1 * 1.75 * 0.5)
		const soft = engine({...base, softEnds: true})
		soft.update(1.1, 0, DT)
		expect(soft.update(1.1, -2, DT)).toBeCloseTo(0.1 * 1.75)
		// Inside the wall only the wall counts as a spring for the automatic damping,
		// not the landscape frozen at its edge.
		const both = {...base, endDamping: 0, endStiffness: 2, period: 0.5, strength: 0.5, energy: shapes.sine}
		const w = engine(both)
		w.update(1.1, 0, DT)
		const still = w.update(1.1, 0, DT)
		const moving = w.update(1.1, 2.25, DT)
		expect(still - moving).toBeCloseTo(2 * 0.003 * 2, 4) // k * delay comp * (v - deadband)
	})

	it('knocks on hitting a wall: there on a slow arrival, harder on a fast one, once per visit', () => {
		const wall = {bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0, endImpact: 0.1}
		// end_impact * (IMPACT_BASE 0.5 + IMPACT_PER_SPEED 0.12 * entry speed)
		const slow = engine(wall)
		slow.update(0.99, 1, DT)
		const gentle = slow.update(1.001, 1, DT)
		expect(gentle).toBeCloseTo(-0.1 * (0.5 + 0.12 * 1), 4)
		const fast = engine(wall)
		fast.update(0.99, 5, DT)
		const hard = fast.update(1.001, 5, DT)
		expect(hard).toBeCloseTo(-0.1 * (0.5 + 0.12 * 5), 4)
		expect(Math.abs(hard)).toBeGreaterThan(Math.abs(gentle) * 1.5)
		// It lasts IMPACT_MS (6 ms), one-sided: always pushing back out.
		for (let i = 0; i < 4; i++) expect(fast.update(1.001, 0, DT)).toBeCloseTo(hard, 4)
		for (let i = 0; i < 4; i++) fast.update(1.001, 0, DT)
		expect(fast.update(1.001, 0, DT)).toBe(0)
		// Below IMPACT_MIN_SPEED (0.4 rad/s): nothing. The lower wall pushes the other way.
		const creep = engine(wall)
		creep.update(0.99, 0.3, DT)
		expect(creep.update(1.001, 0.3, DT)).toBe(0)
		const low = engine(wall, 0.5)
		low.update(0.51, -2, DT)
		expect(low.update(0.499, -2, DT)).toBeCloseTo(0.1 * (0.5 + 0.12 * 2), 4)
		// A free wheel coasting into the end: a quarter of the knock (IMPACT_COASTING 0.25).
		// (measured against the same run without a knock: the wheel's own torques cancel out)
		const coasting = (endImpact: number) => {
			const e = engine({...wall, endImpact, flyEngage: 6, flyCoupling: 0.05, flyDecay: 0.4})
			for (let i = 0; i < 200; i++) e.update(0.9, 8, DT)
			expect(e.flywheelSpeed).toBeGreaterThan(0)
			e.update(0.99, 5, DT)
			return e.update(1.001, 5, DT)
		}
		expect(coasting(0.1) - coasting(0)).toBeCloseTo(-0.25 * 0.1 * (0.5 + 0.12 * 5), 4)
	})

	it('a knob sitting on the edge with noise is not knocked again until it has come back inside', () => {
		const e = engine({bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0, endImpact: 0.1})
		e.update(0.99, 2, DT)
		expect(e.update(1.001, 2, DT)).toBeLessThan(0)
		for (let i = 0; i < 20; i++) e.update(1.001, 0, DT)
		// 3 s of jitter across the edge, with velocity noise above the knock threshold.
		let pulses = 0
		for (let i = 0; i < 3000; i++) {
			const out = i % 2 === 0
			if (e.update(out ? 1.003 : 0.997, out ? 0.8 : -0.8, DT) !== 0) pulses++
		}
		expect(pulses).toBe(0)
		// Less than IMPACT_REARM (0.03 rad) back inside: still not armed.
		e.update(0.98, -1, DT)
		expect(e.update(1.001, 2, DT)).toBe(0)
		// Properly back inside, then in again: a new knock.
		e.update(0.9, -1, DT)
		expect(e.update(1.001, 2, DT)).toBeLessThan(0)
	})

	it('clutch slips the wall past the limit', () => {
		const e = engine({bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 5, endDamping: 0, endImpact: 0, clutchAngle: 0.1})
		e.update(1.5, 0, DT) // way past: the origin slips by 0.4
		expect(e.rawAngle).toBeCloseTo(1.1)
		expect(e.angle).toBe(1)
		// Coming back 0.1 leaves the wall immediately: no dead band in the torque.
		e.update(1.4, 0, DT)
		expect(e.rawAngle).toBeCloseTo(1.0)
		e.update(1.3, 0, DT)
		expect(e.rawAngle).toBeCloseTo(0.9)
		expect(e.flags & SF.AT_MAX).toBe(0)
		// The reported angle still reads the end this close to it (end latch), and
		// follows once the knob is further away than 0.1 rad.
		expect(e.angle).toBe(1)
		for (let i = 0; i < 4000; i++) e.update(1.2, 0, DT)
		expect(e.angle).toBeCloseTo(0.8, 4)
	})

	it('index changes with hysteresis', () => {
		const period = 0.2
		const e = engine({period, strength: 0})
		e.update(0.52 * period, 0, DT)
		expect(e.index).toBe(0) // inside the hysteresis band
		e.update(0.56 * period, 0, DT)
		expect(e.index).toBe(1)
		e.update(0.48 * period, 0, DT)
		expect(e.index).toBe(1) // does not chatter back
		e.update(0.44 * period, 0, DT)
		expect(e.index).toBe(0)
		e.update(-2.6 * period, 0, DT)
		expect(e.index).toBe(-3)
	})

	it('clicks when the index changes, braking first', () => {
		const period = 0.2
		const e = engine({period, strength: 0, clickAmp: 0.4, clickMs: 4})
		e.update(0, 1, DT)
		const out: number[] = []
		for (let i = 0; i < 6; i++) out.push(e.update(0.6 * period, 1, DT))
		expect(out[0]).toBeCloseTo(-0.4)
		expect(out[1]).toBeCloseTo(-0.4)
		expect(out[2]).toBeCloseTo(0.4)
		expect(out[3]).toBeCloseTo(0.4)
		expect(out[4]).toBeCloseTo(0)
	})

	it('backlash holds the value through a reversal', () => {
		const e = engine({backlash: 0.1})
		e.update(0.5, 0, DT)
		expect(e.angle).toBeCloseTo(0.45)
		e.update(0.45, 0, DT)
		expect(e.angle).toBeCloseTo(0.45) // inside the play
		e.update(0.3, 0, DT)
		expect(e.angle).toBeCloseTo(0.35)
	})

	it('backlash: the landscape lets go inside the play and takes hold again smoothly', () => {
		// Sine detents, 0.5 rad period, 0.2 rad of play. Push up the slope of a detent.
		const p = {period: 0.5, strength: 0.5, energy: shapes.sine, backlash: 0.2}
		const e = engine(p)
		const bare = engine({...p, backlash: 0})
		let t = 0
		for (let a = 0; a <= 0.25; a += 0.001) t = e.update(a, 0, DT)
		// In contact: the landscape at the lagging angle, 0.15.
		expect(t).toBeCloseTo(bare.update(0.15, 0, DT), 2)
		expect(t).toBeLessThan(-0.1)
		// Back into the play: nothing pushes in the middle of it.
		let prev = t
		let step = 0
		let mid = 1
		for (let a = 0.25; a >= 0; a -= 0.0005) {
			const x = e.update(a, 0, DT)
			step = Math.max(step, Math.abs(x - prev))
			prev = x
			if (Math.abs(a - 0.15) < 0.0003) mid = x
		}
		expect(Math.abs(mid)).toBeLessThan(1e-6)
		// Through to the other side: the landscape at the leading angle, and no jump on the way.
		expect(prev).toBeCloseTo(bare.update(0.1, 0, DT), 2)
		expect(step).toBeLessThan(0.01)
	})

	it('jog: slow turns go a detent at a time, fast ones cover more, and the value never jumps', () => {
		const period = (2 * Math.PI) / 36
		const e = engine({period, strength: 0.3, energy: shapes.sine, jogGain: 10, jogSpeed: 4, fadeSpeed: 3})
		let raw = 0
		let last = e.angle
		let jump = 0
		const turn = (speed: number, ms: number) => {
			for (let i = 0; i < ms; i++) {
				e.update((raw += speed * DT), speed, DT)
				jump = Math.max(jump, Math.abs(e.angle - last))
				last = e.angle
			}
		}
		// Slowly, half a rad/s for 2 s: about one to one.
		turn(0.5, 2000)
		expect(e.angle).toBeGreaterThan(0.95)
		expect(e.angle).toBeLessThan(1.05)
		// Fast, 12 rad/s for half a second: 6 rad of knob, far more of value.
		const before = e.angle
		turn(12, 500)
		expect(e.angle - before).toBeGreaterThan(6 * 6)
		expect(e.angle - before).toBeLessThan(6 * 10)
		// Slow again: one to one, and the detents are back.
		turn(0.5, 1000)
		const slow = e.angle
		turn(0.5, 1000)
		expect(e.angle - slow).toBeCloseTo(0.5, 1)
		// The value went up in small steps all along (at most 10 x 12 rad/s for one ms, plus the rest snap).
		expect(jump).toBeLessThan(0.15)
		// Bounded profiles keep one to one.
		const b = engine({bounded: true, minAngle: -100, maxAngle: 100, jogGain: 10, jogSpeed: 4})
		raw = 0
		for (let i = 0; i < 500; i++) b.update((raw += 12 * DT), 12, DT)
		expect(b.rawAngle).toBeCloseTo(6, 3)
	})

	it('speed curve: full detents when slow, none when fast, read off the smoothed knob speed', () => {
		const period = (2 * Math.PI) / 36
		const base = {period, strength: 0.3, energy: shapes.sine}
		const peakAt = (p: Parameters<typeof makeProfile>[0], speed: number) => {
			const e = engine(p)
			let raw = 0
			let peak = 0
			for (let i = 0; i < 3000; i++) {
				const t = e.update((raw += speed * DT), speed, DT)
				if (i > 1000) peak = Math.max(peak, Math.abs(t))
			}
			return peak
		}
		// 1 up to 1 rad/s, 0 from 2 rad/s.
		const curve = {...base, ...sampleSpeedBezier([[1, 1], [1, 1], [2, 0], [2, 0]])}
		expect(peakAt(curve, 0.5)).toBeGreaterThan(0.9 * peakAt(base, 0.5))
		expect(peakAt(curve, 5)).toBeLessThan(0.1 * peakAt(base, 5))
		// Fewer points are resampled to 32; none means no curve.
		const two = toWire(makeProfile({fadeCurve: [1, 0], fadeCurveSpeed: 7})).fadeCurve
		expect(two.length).toBe(32)
		expect([two[0], two[31]]).toEqual([255, 0])
		expect(two[15]).toBeCloseTo(255 * (16 / 31), -1)
		expect(toWire(makeProfile({fadeCurveSpeed: 7})).fadeCurveSpeed).toBe(0)
	})

	it('assist: gives back part of the rotor drag in the way the knob turns, nothing at rest', () => {
		const e = engine({assist: 0.75})
		const drag = e.rotorDrag(3)
		let t = 0
		for (let i = 0; i < 100; i++) t = e.update(i * 3 * DT, 3, DT)
		expect(t).toBeCloseTo(0.75 * drag, 3)
		for (let i = 0; i < 100; i++) t = e.update(0.3 - i * 3 * DT, -3, DT)
		expect(t).toBeCloseTo(-0.75 * drag, 3)
		// Velocity noise at rest (the assist from rest lets go 0.15 s after the last move).
		for (let i = 0; i < 200; i++) t = e.update(0, 0.2, DT)
		expect(t).toBe(0)
		// Capped at 0.9 of the drag.
		const full = engine({assist: 1})
		for (let i = 0; i < 100; i++) t = full.update(i * 3 * DT, 3, DT)
		expect(t).toBeCloseTo(0.9 * drag, 3)
	})

	it('assist from rest: on as soon as the knob is moved 0.4 deg, before any speed shows, and not from angle noise', () => {
		const e = engine({assist: 0.75})
		const still = 0.75 * e.rotorDrag(0)
		let t = 0
		// Angle noise of 0.1 deg at rest: nothing.
		for (let i = 0; i < 500; i++) t = e.update(0.0017 * Math.sin(i), 0, DT)
		expect(t).toBe(0)
		// Turned very slowly (0.1 rad/s, under the speed the assist fades in from).
		let a = 0
		let sum = 0
		for (let i = 0; i < 500; i++) {
			t = e.update((a += 0.1 * DT), 0.1, DT)
			if (i > 100) sum += t
		}
		expect(sum / 399).toBeGreaterThan(0.8 * still)
		// Let go: gone within 0.2 s, and a turn back gets none the old way.
		for (let i = 0; i < 200; i++) t = e.update(a, 0, DT)
		expect(t).toBe(0)
		for (let i = 0; i < 20; i++) t = e.update((a -= 0.1 * DT), -0.1, DT)
		expect(t).toBeLessThanOrEqual(0)
	})

	it('span table maps the range and holds at the ends', () => {
		const e = engine({
			bounded: true,
			tableSpan: true,
			minAngle: -1,
			maxAngle: 1,
			strength: 0.8,
			energy: (p: number) => (2 * p - 1) ** 2,
			tableLength: 65,
			endStiffness: 0,
		})
		expect(e.update(0.5, 0, DT)).toBeLessThan(0)
		expect(e.update(-0.5, 0, DT)).toBeGreaterThan(0)
		expect(Math.abs(e.update(0, 0, DT))).toBeLessThan(0.02)
		// Linear spring: half way out is half the peak.
		expect(e.update(0.5, 0, DT)).toBeCloseTo(-0.4, 1)
	})

	it('viscous, torque limit and runaway guard', () => {
		const e = engine({viscous: 0.1})
		// The feel terms follow an 8 ms low-pass of the velocity.
		expect(Math.abs(e.update(0, 2, DT))).toBeLessThan(0.05)
		for (let i = 0; i < 100; i++) e.update(0, 2, DT)
		expect(e.update(0, 2, DT)).toBeCloseTo(-0.2)
		e.setGlobal(Global.TORQUE_LIMIT, 0.5)
		expect(e.update(0, 2, DT)).toBeCloseTo(-0.1)
		expect(e.update(0, 100, DT)).toBe(0)
		expect(e.flags & SF.RUNAWAY).toBeTruthy()
	})

	it('keeps the angle when initial_angle is NaN and clamps into a new range', () => {
		const e = engine({}, 10)
		e.update(10.7, 0, DT)
		expect(e.angle).toBeCloseTo(0.7)
		e.setProfile(toWire(makeProfile({period: 0.1})), 10.7)
		expect(e.angle).toBeCloseTo(0.7)
		expect(e.index).toBe(7)
		e.setProfile(toWire(makeProfile({bounded: true, minAngle: 0, maxAngle: 0.5})), 10.7)
		expect(e.angle).toBeCloseTo(0.5)
		expect(e.update(10.7, 0, DT)).toBe(0) // the clamp moved the origin, no wall torque
	})

	it('dry friction is a position-based bristle', () => {
		// Helper sets max slope 3 and torque limit 1: reach = 0.3 / 3 = 0.1 rad.
		const e = engine({coulomb: 0.3})
		// Held still inside the reach: a restoring torque below the friction level.
		expect(e.update(0.05, 0, DT)).toBeCloseTo(-0.15)
		expect(e.update(-0.05, 0, DT)).toBeCloseTo(0.15)
		// Velocity noise at rest (below the damping deadband) changes nothing.
		expect(e.update(0, 0.2, DT)).toBe(e.update(0, -0.2, DT))
		// Dragged: saturates at exactly the coulomb level, opposing the motion.
		let t = 0
		for (let i = 1; i <= 500; i++) t = e.update(i * 0.002, 2, DT)
		expect(t).toBeCloseTo(-0.3, 5)
		for (let i = 1; i <= 500; i++) t = e.update(1 - i * 0.002, -2, DT)
		expect(t).toBeCloseTo(0.3, 5)
		// Stopping there keeps the bristle loaded, then it relaxes at rest (idle correction on).
		const r = new Engine()
		r.setProfile(toWire(makeProfile({initialAngle: 0, coulomb: 0.3})), 0)
		for (let i = 1; i <= 500; i++) r.update(i * 0.002, 2, DT)
		const held = Math.abs(r.update(1, 0, DT))
		expect(held).toBeGreaterThan(0.1)
		// (the idle detector's velocity average takes a few seconds to settle)
		for (let i = 0; i < 12000; i++) t = r.update(1, 0, DT)
		expect(Math.abs(t)).toBeLessThan(held * 0.1)
	})

	it('virtual inertia: pushes back against acceleration, nothing at a steady speed, a wall stops it', () => {
		// J * a, in ratio units: 0.01 * 20 rad/s^2 = 0.2 against the acceleration.
		const e = engine({inertia: 0.01})
		let t = 0
		for (let i = 1; i <= 1000; i++) t = e.update(0.5 * 20 * (i * DT) ** 2, 20 * i * DT, DT)
		expect(t).toBeCloseTo(-0.2, 1)
		// Then at a steady 20 rad/s: the wheel turns along and pulls no more.
		let raw = 0.5 * 20 * 1 ** 2
		for (let i = 0; i < 2000; i++) t = e.update((raw += 20 * DT), 20, DT)
		expect(Math.abs(t)).toBeLessThan(0.01)
		// The knob stopped dead: the wheel's momentum pushes it on, at most 0.5.
		let peak = 0
		for (let i = 0; i < 300; i++) peak = Math.max(peak, e.update(raw, 0, DT))
		expect(peak).toBeGreaterThan(0.3)
		expect(peak).toBeLessThanOrEqual(0.5 + 1e-6)
		// A wall stops the wheel dead: no push from it.
		const w = engine({inertia: 0.01, bounded: true, minAngle: -1, maxAngle: 1})
		raw = 0
		for (let i = 0; i < 100; i++) w.update((raw += 10 * DT), 10, DT)
		raw = 1.05
		let wallPush = 0
		for (let i = 0; i < 200; i++) wallPush = Math.max(wallPush, w.update(raw, 0, DT))
		expect(wallPush).toBeLessThanOrEqual(0)
	})

	it('free-wheel latches a flick, drives the knob while it runs down, lets go when held or at a wall', () => {
		const fly = {flyEngage: 6, flyCoupling: 0.05, flyDecay: 0.4}
		const run = (e: Engine, v: number, n: number, a = 0) => {
			let t = 0
			for (let i = 0; i < n; i++) t = e.update(a, v, DT)
			return t
		}
		// Below the engage speed nothing happens.
		const slow = engine(fly)
		expect(run(slow, 4, 200)).toBe(0)
		expect(slow.flywheelSpeed).toBe(0)
		// A flick above it: the wheel takes the hand's speed without any torque.
		const e = engine(fly)
		// (once it spins it only follows a knob that is more than FLY_RELATCH 1.2 rad/s
		// faster; a knob ahead of the wheel is never braked, and hardly pushed)
		const flick = run(e, 12, 200)
		expect(flick).toBeGreaterThanOrEqual(0)
		expect(flick).toBeLessThan(0.01)
		expect(e.flywheelSpeed).toBeGreaterThan(12 - 1.2 - 0.6)
		expect(e.flywheelSpeed).toBeLessThanOrEqual(12)
		// Released (the knob slows a little): the motor cancels 90% of the rotor drag
		// (0.032 + 0.0038 per rad/s, plus what it has learned, at most 0.02) and
		// pulls a little, never more than FLY_PULL 0.03.
		const t = run(e, 10, 60)
		const wheel = e.flywheelSpeed
		expect(wheel).toBeGreaterThan(11)
		expect(t).toBeGreaterThan(0.9 * (0.032 + 0.0038 * wheel) + 0.03 - 1e-6)
		expect(t).toBeLessThan(0.9 * (0.032 + 0.0038 * wheel) + 0.03 + 0.02)
		// It runs down by itself (decay plus the coast friction).
		const before = e.flywheelSpeed
		run(e, 10, 500)
		expect(e.flywheelSpeed).toBeLessThan(before)
		// Held back: the wheel has no weight, it slows with the knob (never more than
		// 0.3 rad/s + 20% ahead of it) and is gone once the knob stands still. On the
		// way the torque stays within friction feed-forward + pull: nothing to fight.
		const held = engine(fly)
		run(held, 12, 200)
		for (let i = 0; i < 150; i++) {
			const t = held.update(0, 0, DT)
			const w = held.flywheelSpeed
			expect(t).toBeGreaterThanOrEqual(0)
			expect(t).toBeLessThanOrEqual(0.9 * (0.032 + 0.0038 * w) + 0.03 + 0.02 + 1e-9)
		}
		expect(held.flywheelSpeed).toBe(0)
		expect(held.update(0, 0, DT)).toBe(0)
		// A knob that is only slowed keeps a slower wheel: at most speed + reach
		// (5 + 0.3 + 20% of the wheel), from where it runs down as usual.
		const slowed = engine(fly)
		run(slowed, 12, 200)
		run(slowed, 5, 60)
		expect(slowed.flywheelSpeed).toBeLessThanOrEqual((5 + 0.3) / (1 - 0.2) + 1e-6)
		expect(slowed.flywheelSpeed).toBeGreaterThan(6)
		// Clicks: faded away at speed, but 40% is kept while the wheel spins.
		const peakOver = (e: Engine, turns: number) => {
			let peak = 0
			let a = 0
			for (let i = 0; i < turns; i++) {
				const t = Math.abs(e.update((a += 20 * DT), 20, DT))
				if (i >= 100) peak = Math.max(peak, t) // after the feel velocity has caught up
			}
			return peak
		}
		const ticks = {period: 0.2, clickAmp: 0.25, clickMs: 3, fadeSpeed: 2}
		expect(peakOver(engine(ticks), 400)).toBe(0)
		// (on top of the wheel's own torque, which is there without clicks too)
		const kept = peakOver(engine({...ticks, ...fly}), 400) - peakOver(engine({period: 0.2, ...fly}), 400)
		expect(kept).toBeGreaterThan(0.07)
		expect(kept).toBeLessThan(0.11)
		// A wall stops the wheel dead.
		const w = engine({...fly, bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0, endImpact: 0, initialAngle: 0.5})
		run(w, 12, 200, 0)
		expect(w.flywheelSpeed).toBeGreaterThan(6)
		w.update(0.51, 12, DT)
		expect(w.flywheelSpeed).toBe(0)
		// Ahead of an end the wheel slows down: never faster than sqrt(2 * 120 * distance) + 1.5,
		// and a knob that is faster than that is braked (0.08 per rad/s over, at most 0.7).
		const near = engine({...fly, bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0, endImpact: 0, initialAngle: 0.5})
		run(near, 12, 200, 0)
		const braked = run(near, 12, 100, 0.48) // 0.02 rad before the end: 3.69 rad/s allowed
		const allowed = Math.sqrt(2 * 120 * 0.02) + 1.5
		expect(near.flywheelSpeed).toBeLessThanOrEqual(allowed + 1e-6)
		expect(braked).toBeLessThan(-0.08 * (12 - allowed) + 0.12) // the brake, less the wheel's own push
		expect(braked).toBeGreaterThanOrEqual(-0.7)
		// Running away from the end it is free.
		const away = engine({...fly, bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 0, endDamping: 0, endImpact: 0, initialAngle: 0.5})
		run(away, -12, 200, 0)
		run(away, -12, 100, 0.48)
		expect(away.flywheelSpeed).toBeLessThan(-10)
		// Invalid values are rejected.
		expect(new Engine().setProfile(toWire(makeProfile({flyEngage: -1})), 0)).toBe(false)
		expect(new Engine().setProfile(toWire(makeProfile({flyDecay: NaN})), 0)).toBe(false)
	})

	it('drive: pulls toward the set speed through a clutch, and a press brakes it', () => {
		const run = (e: Engine, v: number, n = 100) => {
			let t = 0
			for (let i = 0; i < n; i++) t = e.update(0, v, DT)
			return t
		}
		const e = engine({driveSpeed: 3.5, driveTorque: 0.2})
		// The rotor's own drag (0.032 + 0.0038 per rad/s) is cancelled by 85% in the
		// direction the knob moves, towards the target at a standstill.
		const drag = (v: number) => 0.032 + 0.0038 * v
		const cancel = (v: number) => 0.85 * drag(Math.abs(v)) * Math.max(-1, Math.min(1, (v + 0.5) / 0.5))
		// Held still: gain 0.05 per rad/s of slip at first...
		expect(run(e, 0, 1)).toBeCloseTo(0.05 * 3.5 + cancel(0), 2)
		// ...then the integral winds up to the clutch limit and no further.
		// (the limit is the clutch torque plus a trim of 0.4 times the rotor drag at the set speed)
		const limit = 0.2 + 0.4 * drag(3.5)
		expect(run(e, 0, 1000)).toBeCloseTo(limit + cancel(0), 5)
		// At the set speed a fresh drive only cancels the drag.
		// (the feel velocity is filtered, so the loop adds a little while it catches up)
		expect(Math.abs(run(engine({driveSpeed: 3.5, driveTorque: 0.2}), 3.5) - cancel(3.5))).toBeLessThan(0.02)
		// What the drag model misses the integral makes up, inside the limit.
		const worn = engine({driveSpeed: 3.5, driveTorque: 0.2})
		expect(run(worn, 3.3, 8000)).toBeCloseTo(limit + cancel(3.3), 2)
		// Scratched backwards hard: the clutch limit, and the drag is cancelled the
		// way the hand moves it, so the hand does not also fight the rotor.
		expect(run(e, -20)).toBeCloseTo(limit + cancel(-20), 3)
		expect(cancel(-20)).toBeLessThan(0)
		// Half way through standstill the cancelling turns over smoothly.
		expect(run(engine({driveSpeed: 3.5, driveTorque: 0.2}), -0.5, 1)).toBeCloseTo(0.05 * 4, 2)
		// The coupling sets the gain, and the limit is capped at 0.4.
		expect(run(engine({driveSpeed: 3.5, driveTorque: 0.9, flyCoupling: 0.5}), -20)).toBeCloseTo(0.4 + 0.4 * drag(3.5) + cancel(-20), 3)
		expect(run(engine({driveSpeed: -3.5, driveTorque: 0.2, flyCoupling: 0.1}), 0, 1000)).toBeCloseTo(-(limit + cancel(0)), 3)
		// Press: nothing below 0.4, then the limit and the cancelling shrink to zero at full press and damping is added.
		const f = engine({driveSpeed: 3.5, driveTorque: 0.2})
		f.setPress(0.3)
		expect(run(f, 0, 1)).toBeCloseTo(0.175 + cancel(0), 2)
		e.setPress(0.7)
		expect(run(e, -20)).toBeCloseTo((limit + cancel(-20)) * 0.5 + 0.08 * 0.5 * 20, 3)
		e.setPress(1)
		expect(run(e, 0)).toBeCloseTo(0, 3)
		expect(run(e, 5)).toBeCloseTo(-0.08 * 5, 3)
		// A press also stops the free-wheel, but does nothing to an ordinary feel.
		const fw = engine({flyEngage: 6, flyCoupling: 0.05, flyDecay: 0.4})
		run(fw, 12, 200)
		expect(fw.flywheelSpeed).toBeGreaterThan(6)
		fw.setPress(1)
		run(fw, 12, 1)
		expect(fw.flywheelSpeed).toBe(0)
		const plain = engine({})
		plain.setPress(1)
		expect(run(plain, 5)).toBe(0)
		expect(new Engine().setProfile(toWire(makeProfile({driveTorque: -1})), 0)).toBe(false)
		expect(new Engine().setProfile(toWire(makeProfile({driveSpeed: NaN})), 0)).toBe(false)
	})

	it('power guard: torque that opposes the motion is cut as the speed rises', () => {
		const e = new Engine()
		expect(e.global(Global.BRAKE_DERATE)).toBeCloseTo(0.006)
		expect(e.setProfile(toWire(makeProfile({viscous: 1, initialAngle: 0})), 0)).toBe(true)
		const run = (v: number) => {
			let t = 0
			for (let i = 0; i < 100; i++) t = e.update(0, v, DT)
			return t
		}
		// Viscous 1 asks for full braking torque: limited to 0.5 - 0.006 * |v|.
		expect(run(10)).toBeCloseTo(-(0.5 - 0.06), 3)
		expect(run(-40)).toBeCloseTo(0.5 - 0.24, 3)
		// Never less than 0.05, and no derating with the global at 0.
		e.setGlobal(Global.BRAKE_DERATE, 0.1)
		expect(e.global(Global.BRAKE_DERATE)).toBeCloseTo(0.1)
		expect(run(30)).toBeCloseTo(-0.05, 3)
		e.setGlobal(Global.BRAKE_DERATE, 0)
		expect(run(30)).toBeCloseTo(-0.5, 3)
		// Torque that helps the motion is not touched.
		const d = new Engine()
		d.setProfile(toWire(makeProfile({driveSpeed: 40, driveTorque: 0.4, flyCoupling: 1, initialAngle: 0})), 0)
		let t = 0
		for (let i = 0; i < 100; i++) t = d.update(0, 20, DT)
		// (clutch 0.4 + trim 0.4 * drag at 40 rad/s + 0.85 * drag at 20 rad/s, drags in output units)
		expect(t).toBeCloseTo(0.4 * 0.5 + 0.4 * (0.032 + 0.0038 * 40) + 0.85 * (0.032 + 0.0038 * 20), 3)
	})

	it('speed fade: detents and clicks fade out as the knob spins faster', () => {
		const prof = {period: 2, strength: 0.5, energy: shapes.sine}
		const slow = engine({...prof, fadeSpeed: 6})
		const ref = engine(prof)
		const t0 = ref.update(0.3, 0, DT)
		expect(slow.update(0.3, 0, DT)).toBeCloseTo(t0, 5)
		// At fade_speed the landscape is at half strength (viscous is 0, so nothing else acts).
		let t = 0
		for (let i = 0; i < 400; i++) t = slow.update(0.3, 6, DT)
		const full = ref.update(0.3, 6, DT)
		expect(t / full).toBeGreaterThan(0.4)
		expect(t / full).toBeLessThan(0.6)
		for (let i = 0; i < 400; i++) t = slow.update(0.3, 30, DT)
		expect(Math.abs(t / ref.update(0.3, 30, DT))).toBeLessThan(0.1)
		expect(new Engine().setProfile(toWire(makeProfile({fadeSpeed: -1})), 0)).toBe(false)
	})

	it('buzz: steady vibration, capped at 0.5, or a texture that needs motion', () => {
		const peakOf = (e: Engine, v: number) => {
			let peak = 0
			for (let i = 0; i < 2000; i++) peak = Math.max(peak, Math.abs(e.update(0, v, DT)))
			return peak
		}
		expect(peakOf(engine({buzzAmp: 0.2, buzzHz: 50}), 0)).toBeCloseTo(0.2, 2)
		expect(peakOf(engine({buzzAmp: 0.9, buzzHz: 50}), 0)).toBeCloseTo(0.5, 2)
		expect(peakOf(engine({buzzAmp: 0.2, buzzHz: 0}), 0)).toBe(0)
		// PF.BUZZ_MOVING: silent at rest, full strength at 5 rad/s and above.
		const moving = {buzzAmp: 0.2, buzzHz: 50, buzzMoving: true}
		expect(toWire(makeProfile(moving)).flags & PF.BUZZ_MOVING).toBeTruthy()
		expect(peakOf(engine(moving), 0)).toBe(0)
		expect(peakOf(engine(moving), 2.5)).toBeCloseTo(0.1, 2)
		expect(peakOf(engine(moving), 20)).toBeCloseTo(0.2, 2)
		expect(new Engine().setProfile(toWire(makeProfile({buzzAmp: NaN})), 0)).toBe(false)
	})

	it('pulse can be one-sided', () => {
		const e = engine({})
		e.pulse(0.3, 4, false)
		const seen = []
		for (let i = 0; i < 20; i++) seen.push(e.update(0, 0, DT))
		expect(Math.min(...seen)).toBe(0)
		expect(Math.max(...seen)).toBeCloseTo(0.3)
	})

	it('has the firmware defaults', () => {
		const e = new Engine()
		expect(e.global(Global.TORQUE_LIMIT)).toBe(0.5)
		expect(e.global(Global.MAX_SLOPE)).toBe(8)
		expect(e.global(Global.DELAY_COMP)).toBeCloseTo(0.003)
	})

	it('oscillation guard cuts the gains while the knob rings, then recovers', () => {
		const e = engine({period: 2, strength: 0.5, energy: shapes.sine})
		const dt = 0.00025
		const before = Math.abs(e.update(0.3, 0, dt))
		// 40 Hz ringing at +-3 rad/s for three seconds (the guard halves the gains every 0.4 s).
		for (let i = 0; i < 12000; i++) e.update(0.3, Math.sin(2 * Math.PI * 40 * i * dt) > 0 ? 3 : -3, dt)
		expect(e.flags & SF.RUNAWAY).toBeTruthy()
		expect(e.guardScale).toBeLessThan(0.1)
		expect(Math.abs(e.update(0.3, 0, dt))).toBeLessThan(before * 0.2)
		// A hand turning back and forth at 3 Hz does not trip it.
		const h = engine({period: 2, strength: 0.5, energy: shapes.sine})
		for (let i = 0; i < 8000; i++) h.update(0.3, Math.sin(2 * Math.PI * 3 * i * dt) > 0 ? 3 : -3, dt)
		expect(h.flags & SF.RUNAWAY).toBe(0)
		// Slow recovery (tau 8 s), and a new profile resets it at once.
		for (let i = 0; i < 4000 * 30; i++) e.update(0.3, 0, dt)
		expect(e.flags & SF.RUNAWAY).toBe(0)
	})

	it('idle correction moves the landscape under a resting knob', () => {
		const e = new Engine()
		e.setProfile(toWire(makeProfile({initialAngle: 0, period: 2, strength: 0.5, energy: shapes.sine})), 0)
		const first = Math.abs(e.update(0.02, 0, DT))
		let t = 0
		for (let i = 0; i < 6000; i++) t = e.update(0.02, 0, DT)
		expect(Math.abs(t)).toBeLessThan(first * 0.2)
	})
})

describe('protocol 7 in the engine', () => {
	it('host force: added to the feel, limited to 0.4, eased in, gone when it is not renewed', () => {
		const e = engine({})
		e.setForce(0.2, 50)
		expect(e.update(0, 0, DT)).toBeCloseTo(0.2 * (DT / 0.005), 4) // FORCE_TF 5 ms
		let t = 0
		for (let i = 0; i < 30; i++) t = e.update(0, 0, DT) // 30 ms
		expect(t).toBeCloseTo(0.2, 2)
		for (let i = 0; i < 80; i++) t = e.update(0, 0, DT) // past 50 ms: timed out and eased back
		expect(Math.abs(t)).toBeLessThan(0.002)
		e.setForce(-3)
		for (let i = 0; i < 60; i++) t = e.update(0, 0, DT)
		expect(t).toBeCloseTo(-0.4, 3)
		for (let i = 0; i < 400; i++) t = e.update(0, 0, DT) // default hold 100 ms
		expect(Math.abs(t)).toBeLessThan(0.002)
		e.setForce(NaN)
		expect(e.update(0, 0, DT)).toBeCloseTo(0, 3)
	})
	it('angle triggers: fire on crossing, once, with direction flags and a count in the state byte', () => {
		const e = engine({})
		e.setTriggers([
			{angle: 0.1, period: 0.5, amplitude: 0.3, durationMs: 4},
			{angle: 0.3, amplitude: 0.2, durationMs: 4, flags: TF.CW_ONLY | TF.ONE_SIDED},
			{angle: 0.35, amplitude: 0.25, durationMs: 4, flags: TF.AGAINST | TF.ONE_SIDED},
		])
		const settle = () => {
			for (let i = 0; i < 40; i++) e.update(e.rawAngle, 0, DT)
		}
		expect(e.update(0, 0, DT)).toBe(0) // the first update only notes where the knob is
		expect(e.triggers).toBe(0)
		// Up over 0.1: the periodic one fires (push, then pull).
		expect(e.update(0.11, 1, DT)).toBeCloseTo(0.3, 4)
		expect(e.triggers).toBe(0x01)
		e.update(0.11, 1, DT)
		expect(e.update(0.11, 1, DT)).toBeCloseTo(-0.3, 4) // 4 ms: two steps each way
		settle()
		// Resting on it with jitter inside the hysteresis (0.004 rad): nothing.
		for (const a of [0.103, 0.098, 0.102, 0.097]) expect(e.update(a, 0, DT)).toBe(0)
		expect(e.triggers).toBe(0x01)
		// Back down over it: fires again.
		expect(e.update(0.09, -1, DT)).toBeCloseTo(0.3, 4)
		expect(e.triggers).toBe(0x02)
		settle()
		// Up over 0.3 (clockwise only, one-sided) and 0.35 (against the motion) in one step: both.
		e.update(0.2, 1, DT)
		settle()
		expect(e.update(0.36, 1, DT)).toBeCloseTo(0.2 - 0.25, 4)
		expect(e.triggers).toBe(0x25) // the last one was number 2; five fires so far
		settle()
		// Down over both: only the one without CW_ONLY, and it pushes the other way now.
		expect(e.update(0.25, -1, DT)).toBeCloseTo(0.25, 4)
		expect(e.triggers).toBe(0x26)
		settle()
		// The periodic one repeats every 0.5 rad.
		e.update(0.55, 1, DT)
		settle()
		expect(e.update(0.61, 1, DT)).toBeCloseTo(0.3, 4)
		// The count wraps at 16; clearing stops them.
		e.setTriggers([])
		settle()
		expect(e.update(1.2, 1, DT)).toBe(0)
	})
})

describe('the hooke shape', () => {
	it('torque is linear in the distance from the detent, outside the tip-over', () => {
		for (const tip of [0.1, 0.2]) {
			const w = toWire(makeProfile({period: 0.5, strength: 1, energy: shapeEnergy('hooke', {tip}), tableLength: 256}))
			const n = w.table.length
			const peak = Math.max(...Array.from(w.table, Math.abs))
			const a = 0.5 - tip / 2
			let worst = 0
			for (let i = 0; i < n; i++) {
				const d = i < n / 2 ? i / n : i / n - 1 // signed distance from the detent, in periods
				if (Math.abs(d) > a - 1.5 / n) continue
				worst = Math.max(worst, Math.abs(w.table[i] / peak + d / a)) // torque = -d / a of the peak
			}
			expect(worst).toBeLessThan(0.02)
			// Past the peak it falls to zero at the midpoint.
			expect(Math.abs(w.table[n / 2])).toBeLessThanOrEqual(2)
		}
	})
	it('at tip 0.5 it is the crest shape', () => {
		const a = toWire(makeProfile({period: 0.5, strength: 1, energy: shapeEnergy('hooke', {tip: 0.5})}))
		const b = toWire(makeProfile({period: 0.5, strength: 1, energy: shapes.crest}))
		expect(Math.max(...Array.from(a.table, (v, i) => Math.abs(v - b.table[i])))).toBeLessThanOrEqual(1)
	})
	it('under the stiffness cap it takes more strength than crest: only its restoring slope counts', () => {
		// Usable strength = cap / steepest restoring slope. Crest peaks a quarter period
		// out (slope 4 / period), hooke at (1 - tip) / 2 of it (slope 2 / (1 - tip) / period).
		const usable = (detents: number, energy: (p: number) => number) => {
			const e = new Engine() // device defaults: stiffness cap 8, torque limit 0.5
			e.setProfile(toWire(makeProfile({period: (2 * Math.PI) / detents, strength: 1, energy, initialAngle: 0})), 0)
			return e.effectiveGain(0)
		}
		const got = [24, 12].map(n => [usable(n, shapes.crest), usable(n, shapeEnergy('hooke')), usable(n, shapeEnergy('hooke', {tip: 0}))])
		// Measured: crest 0.46 and hooke 0.83 at 24 per turn, 0.92 and 1 at 12 (the same with tip 0).
		// 24 per turn: crest is capped at about half strength, hooke at nearly all of it.
		expect(got[0][0]).toBeGreaterThan(0.4)
		expect(got[0][0]).toBeLessThan(0.56)
		expect(got[0][1]).toBeGreaterThan(1.7 * got[0][0])
		// 12 per turn: crest just touches the cap, hooke is not capped.
		expect(got[1][0]).toBeGreaterThan(0.85)
		expect(got[1][1]).toBeCloseTo(1, 2)
	})
})

describe('reverse', () => {
	for (const name of ['ratchet', 'cam'] as const) {
		it(`${name} reversed is the mirror image, with the detent still at phase 0`, () => {
			const fwd = shapeEnergy(name)
			const rev = shapeEnergy(name, {reverse: 1})
			for (let i = 0; i < 40; i++) expect(rev(i / 40)).toBeCloseTo(fwd(-i / 40), 12)
			expect(rev(0)).toBeCloseTo(0, 12)
			// Forward climbs slowly clockwise; reversed climbs slowly counterclockwise.
			expect(fwd(0.1)).toBeLessThan(fwd(0.9))
			expect(rev(0.9)).toBeLessThan(rev(0.1))
		})
	}
})

describe('speed Bezier', () => {
	const b: SpeedBezier = [
		[2, 1],
		[4, 1],
		[5, 0.2],
		[8, 0],
	]
	it('passes through its anchors and keeps its gain 0..1', () => {
		expect(speedBezierGain(b, 2)).toBeCloseTo(1, 5)
		expect(speedBezierGain(b, 8)).toBeCloseTo(0, 5)
		for (let s = 0; s < 20; s += 0.25) {
			const g = speedBezierGain(b, s)
			expect(g).toBeGreaterThanOrEqual(0)
			expect(g).toBeLessThanOrEqual(1)
		}
		// Falls all the way between the anchors.
		let prev = 1
		for (let s = 2; s <= 8; s += 0.1) {
			const g = speedBezierGain(b, s)
			expect(g).toBeLessThanOrEqual(prev + 1e-9)
			prev = g
		}
	})
	it('goes on in straight lines past its ends, along the end tangents', () => {
		// Start: the handle is level, so it holds 1 down to 0 rad/s.
		expect(speedBezierGain(b, 0)).toBeCloseTo(1, 5)
		// A curve whose end still rises keeps rising past it, up to 1.
		const up: SpeedBezier = [
			[0, 0],
			[1, 0.1],
			[2, 0.3],
			[3, 0.5],
		]
		expect(speedBezierGain(up, 4)).toBeCloseTo(0.7, 5)
		expect(speedBezierGain(up, 10)).toBe(1)
	})
	it('the table covers the line past the end until it stops changing', () => {
		const up: SpeedBezier = [
			[0, 0],
			[1, 0.1],
			[2, 0.3],
			[3, 0.5],
		]
		const t = sampleSpeedBezier(up)
		expect(t.fadeCurveSpeed).toBeCloseTo(5.5, 5) // 0.5 + 0.2 per rad/s reaches 1 at 5.5
		expect(t.fadeCurve.length).toBe(32)
		expect(t.fadeCurve[31]).toBeCloseTo(1, 5)
		// One that ends level stops at its end.
		expect(sampleSpeedBezier(b).fadeCurveSpeed).toBeCloseTo(8, 5)
	})
})
