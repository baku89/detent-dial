import {describe, expect, it} from 'vitest'
import {Engine} from '../src/lib/engine'
import * as params from '../src/lib/params'
import {makeProfile, toWire, energyToTorque, torqueToEnergy} from '../src/lib/profile'
import {Global, PF, SF, TF} from '../src/lib/protocol'
import {bias, shapeEnergy, shapes, type ShapeName, type ShapeValues} from '../src/lib/shapes'
import {sampleSpeedBezier, speedBezierGain, type SpeedBezier} from '../src/lib/speedCurve'
import {build, fromPreset, presets} from '../src/demo/composer'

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

	it('caps the stiffness at G_MAX_SLOPE where the landscape is steeper, not the whole landscape', () => {
		const period = 0.05
		const e = engine({period, strength: 1, energy: shapes.sine})
		expect(e.effectiveGain(0)).toBeCloseTo(1, 4)
		// Near the detent the spring is the cap (3 per rad), not the sine's 2 pi / period.
		const x = 0.02 * period
		expect(Math.abs(e.tableTorque(x)) / x).toBeCloseTo(3, 1)
		// A quarter period out the capped ramp has reached 3 x a quarter period. Scaling the
		// whole table down left only 3 / (2 pi / period) there, 0.64 of it.
		const peak = Math.abs(e.update(0.25 * period, 0, DT))
		expect(peak).toBeLessThanOrEqual(3 * 0.25 * period * 1.01)
		expect(peak).toBeGreaterThan(0.95 * 3 * 0.25 * period)
	})

	it('ignores non-restoring steps when capping the stiffness', () => {
		// Torque ramps down gently (restoring) and jumps back up at the crest.
		const n = 64
		const torque = Array.from({length: n}, (_, i) => -((i + n / 2) % n) / (n / 2) + 1)
		const e = engine({period: 2, strength: 0.5, torque})
		// Restoring slope is 2 per period = 1 ratio/rad at strength 1: under the cap of 3.
		expect(e.effectiveGain(0)).toBeCloseTo(0.5, 2)
		expect(e.tableTorque(0.5)).toBeCloseTo(-0.5, 2)
		// Here the jump itself is restoring: only it is cut down to the cap (3 / 0.5 = 6 per rad
		// of table), and the gentle rest keeps its torque.
		const mirrored = engine({period: 2, strength: 0.5, torque: torque.map(t => -t)})
		expect(mirrored.effectiveGain(0)).toBeCloseTo(0.5, 2)
		expect(mirrored.tableTorque(0.5)).toBeCloseTo(0.5, 2)
		let steepest = 0
		for (let a = 0; a < 2; a += 0.001) {
			const s = {slope: 0}
			mirrored.tableTorque(a, s)
			steepest = Math.max(steepest, -s.slope)
		}
		expect(steepest * 0.5).toBeLessThanOrEqual(3 * 1.001)
		expect(steepest * 0.5).toBeGreaterThan(2.9)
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
		expect(e.angle).toBeCloseTo(0.804, 4) // behind the knob by half the value play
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
		// (Under the stiffness cap of 3: a stiffer landscape needs a longer ramp to take hold.)
		const p = {period: 0.5, strength: 0.2, energy: shapes.sine, backlash: 0.2}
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

	it('drive: left leaning on the far end it is still pulled out of it', () => {
		const e = engine({bounded: true, minAngle: 0, maxAngle: 5, endStiffness: 5, driveSpeed: -5, driveTorque: 0.1, flyCoupling: 0.1})
		for (let i = 0; i <= 5000; i++) e.update(i * DT, 1, DT)
		let t = 0
		for (let i = 0; i < 300; i++) t = e.update(5.0005, 0, DT)
		expect(t).toBeLessThan(-0.08)
	})
	it('loose gear: free between the teeth, one knock where they meet, then only the drag', () => {
		const e = engine({backlash: 0.24, coulomb: 0.06, endImpact: 0.6})
		let free = 0
		let knocks = 0
		let prev = 0
		for (let i = 0; i < 2000; i++) {
			const on = i % 1000 < 500
			const t = e.update((on ? i % 1000 : 1000 - (i % 1000)) * DT, on ? 1 : -1, DT)
			if (Math.abs(t) < 0.005) free++
			if (Math.abs(t) > Math.abs(prev) + 0.15) knocks++
			if (i === 400) expect(t).toBeCloseTo(-0.06)
			prev = t
		}
		expect(knocks).toBe(4) // out, back, out, back
		expect(free).toBeGreaterThan(600)
		expect(free).toBeLessThan(1000)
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
		e.setGlobal(Global.SUPPLY_RMS, 0) // dragged for seconds at full friction: the supply budget would cut it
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
		e.setGlobal(Global.SUPPLY_RMS, 0) // held still for seconds against the clutch: the supply budget would cut it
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
		worn.setGlobal(Global.SUPPLY_RMS, 0)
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
		e.setGlobal(Global.SUPPLY_RMS, 0) // full braking for seconds: the supply budget would cut it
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
	it('at tip 0.5 it is a triangle-wave torque (piecewise parabolic energy)', () => {
		const crest = (p: number) => {
			const d = Math.min(p - Math.floor(p), Math.ceil(p) - p)
			return d < 0.25 ? 2 * d * d : 0.25 - 2 * (0.5 - d) ** 2
		}
		const crestSlope = (p: number) => {
			const f = p - Math.floor(p)
			const d = Math.min(f, 1 - f)
			return (d < 0.25 ? 4 * d : 4 * (0.5 - d)) * (f < 0.5 ? 1 : -1)
		}
		const a = toWire(makeProfile({period: 0.5, strength: 1, energy: shapeEnergy('hooke', {tip: 0.5})}))
		const b = toWire(makeProfile({period: 0.5, strength: 1, energy: crest, energySlope: crestSlope}))
		expect(Math.max(...Array.from(a.table, (v, i) => Math.abs(v - b.table[i])))).toBeLessThanOrEqual(1)
	})
	it('under the stiffness cap the steep stretches are cut, not the whole landscape: hooke keeps the most torque', () => {
		const peak = (detents: number, energy: (p: number) => number) => {
			const e = new Engine() // device defaults: stiffness cap 8, torque limit 0.5
			const period = (2 * Math.PI) / detents
			e.setProfile(toWire(makeProfile({period, strength: 1, energy, initialAngle: 0})), 0)
			let pk = 0
			for (let i = 0; i <= 1000; i++) {
				const a = (i / 1000) * period
				pk = Math.max(pk, Math.abs(e.effectiveGain(a) * e.tableTorque(a)))
			}
			return {pk, gain: e.effectiveGain(0)}
		}
		const got = [24, 12].map(n => [peak(n, shapeEnergy('hooke', {tip: 0.5})), peak(n, shapeEnergy('hooke')), peak(n, shapeEnergy('sine'))])
		// Measured at 24 per turn: crest (tip 0.5) 0.69, hooke 0.92, sine 0.75 of full torque.
		// Scaling the whole table down gave 0.46, 0.83 and 0.32. At 12 per turn all reach 1.
		for (const row of got) for (const g of row) expect(g.gain).toBeCloseTo(1, 4)
		expect(got[0][1].pk).toBeGreaterThan(got[0][0].pk)
		expect(got[0][1].pk).toBeGreaterThan(got[0][2].pk)
		expect(got[0][0].pk).toBeGreaterThan(0.6)
		expect(got[0][2].pk).toBeGreaterThan(0.7)
		for (const g of got[1]) expect(g.pk).toBeCloseTo(1, 2)
	})
})

describe('reverse', () => {
	for (const [name, values] of [
		['ratchet', {}],
		['cam', {rise: 0.93, curve: 1.6}],
	] as const) {
		it(`${name} reversed is the mirror image, with the detent still at phase 0`, () => {
			const fwd = shapeEnergy('ratchet', values)
			const rev = shapeEnergy('ratchet', {...values, reverse: 1})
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

describe('sine gamma', () => {
	it('bias is a smooth gamma: through 0 and 1, identity at 0, +t and -t point symmetric, finite end slopes', () => {
		for (let x = 0; x <= 1; x += 0.05) expect(bias(x, 0)).toBeCloseTo(x, 12)
		for (const g of [-1, -0.5, 0.5, 1]) {
			expect(bias(0, g)).toBeCloseTo(0, 12)
			expect(bias(1, g)).toBeCloseTo(1, 12)
			for (let x = 0; x <= 1; x += 0.05) expect(bias(x, -g)).toBeCloseTo(1 - bias(1 - x, g), 12)
			if (g > 0) expect(bias(0.5, g)).toBeLessThan(0.5) // sags like a gamma above 1
			const b = (1 - 0.9 * g) / 2
			const h = 1e-6
			expect(bias(h, g) / h / (b / (1 - b))).toBeCloseTo(1, 4)
			expect((1 - bias(1 - h, g)) / h / ((1 - b) / b)).toBeCloseTo(1, 4)
		}
	})
	it('the torque stays continuous and is zero at the detent and at the top', () => {
		for (const gamma of [-1, -0.5, 0.5, 1])
			for (const flats of [{}, {bottom: 0.3}, {top: 0.3}] as ShapeValues[]) {
				const e = shapeEnergy('sine', {...flats, gamma})
				const slope = (p: number, h = 1e-5) => (e(p + h) - e(p - h)) / (2 * h)
				expect(Math.abs(slope(0))).toBeLessThan(1e-6)
				expect(Math.abs(slope(0.5))).toBeLessThan(1e-6)
				// No jump anywhere: the biggest step between neighbouring slopes halves with the step
				// (a jump would not shrink), and is a small share of the steepest slope.
				const jump = (n: number) => {
					let worst = 0
					for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(slope((i + 1) / n) - slope(i / n)))
					return worst
				}
				const coarse = jump(2000)
				const fine = jump(4000)
				expect(fine / coarse).toBeGreaterThan(0.4)
				expect(fine / coarse).toBeLessThan(0.6)
				let steepest = 0
				for (let i = 0; i < 4000; i++) steepest = Math.max(steepest, Math.abs(slope(i / 4000)))
				expect(fine / steepest).toBeLessThan(0.02)
			}
	})
	it('above 0 the well rests wider, below 0 it is narrower, and -g is +g upside down', () => {
		const at = (gamma: number, p = 0.15) => shapeEnergy('sine', {gamma})(p)
		expect(at(0.5)).toBeLessThan(at(0))
		expect(at(-0.5)).toBeGreaterThan(at(0))
		for (let p = 0; p <= 0.5; p += 0.05) expect(at(-0.6, p)).toBeCloseTo(-at(0.6, 0.5 - p), 12)
	})
})

describe('coming to rest', () => {
	// The knob held still at `at` (friction holds it there): where the value settles.
	const settle = (energy: (p: number) => number, at: number, period = 0.5) => {
		const e = new Engine()
		e.setProfile(toWire(makeProfile({period, strength: 0.05, energy, initialAngle: 0})), 0)
		for (let t = 0; t < 3; t += DT) e.update(at, 0, DT)
		return e.angle
	}
	const period = 0.5
	it('without a flat bottom: the bottom of the valley, from either side', () => {
		const sine = shapeEnergy('sine')
		expect(settle(sine, 0.2 * period)).toBeCloseTo(0, 4)
		expect(settle(sine, -0.2 * period)).toBeCloseTo(0, 4)
		expect(settle(sine, 0.35 * period)).toBeCloseTo(0, 3)
	})
	it('with a flat bottom: nothing on the flat, the edge of the flat from a slope', () => {
		const flat = shapeEnergy('sine', {bottom: 0.5}) // flat from -0.25 to 0.25 of the period
		expect(settle(flat, 0.1 * period)).toBeCloseTo(0.1 * period, 4)
		expect(settle(flat, -0.2 * period)).toBeCloseTo(-0.2 * period, 4)
		// The edge as the table has it: within a sample (the torque is the energy's difference).
		const sample = period / 64
		expect(Math.abs(settle(flat, 0.3 * period) - 0.25 * period)).toBeLessThanOrEqual(sample + 1e-6)
		expect(Math.abs(settle(flat, -0.3 * period) + 0.25 * period)).toBeLessThanOrEqual(sample + 1e-6)
		// Short of the edge, still on the slope: it does not go on into the flat.
		expect(Math.abs(settle(flat, 0.3 * period))).toBeGreaterThan(0.2 * period)
	})
	it('a ratchet still reads the exact detent', () => {
		expect(settle(shapeEnergy('ratchet'), 0.1 * period)).toBeCloseTo(0, 6)
	})
})

describe('shape slopes', () => {
	const cases: [ShapeName, ShapeValues][] = [
		['sine', {}],
		['sine', {bottom: 0.3}],
		['sine', {top: 0.5, gamma: -0.6}],
		['sine', {bottom: 0.2, top: 0.2, gamma: 0.8}],
		['hooke', {}],
		['hooke', {tip: 0.5}],
		['ratchet', {}],
		['ratchet', {rise: 0.93, curve: 1.6, reverse: 1}],
		['rough', {grain: 7, seed: 11}],
		['rough', {grain: 20.5, seed: 3}],
	]
	it('match the difference of the energy everywhere but at kinks', () => {
		for (const [name, values] of cases) {
			const e = shapeEnergy(name, values)
			const h = 1e-6
			let worst = 0
			let scale = 0
			for (let i = 0; i < 997; i++) {
				const p = (i + 0.37) / 997
				const num = (e(p + h) - e(p - h)) / (2 * h)
				if (Math.abs(num - (e(p + 1e-4) - e(p - 1e-4)) / 2e-4) > 0.01 * (1 + Math.abs(num))) continue // a kink nearby
				worst = Math.max(worst, Math.abs(e.slope(p) - num))
				scale = Math.max(scale, Math.abs(num))
			}
			expect(worst / scale, `${name} ${JSON.stringify(values)}`).toBeLessThan(1e-4)
		}
	})
	it('give the table the difference gave, and a flat bottom that ends where the shape says', () => {
		const wire = (energy: (p: number) => number) => toWire(makeProfile({period: 0.5, strength: 1, energy}))
		// A smooth shape: the same table within a step of rounding.
		const sine = shapeEnergy('sine', {gamma: 0.5})
		const a = wire(sine).table
		const b = wire((p: number) => sine(p)).table // no slope: differenced
		expect(Math.max(...Array.from(a, (v, i) => Math.abs(v - b[i])))).toBeLessThanOrEqual(2)
		// Flat from -0.25 to 0.25 of the period: samples 0..16 are zero and 17 is not.
		const flat = wire(shapeEnergy('sine', {bottom: 0.5})).table
		for (let i = 0; i <= 16; i++) expect(flat[i]).toBe(0)
		expect(flat[17]).not.toBe(0)
	})
})

describe('texture', () => {
	it('a knob let go on a texture stays where it is: no rest target, no idle correction', () => {
		const settle = (texture: boolean) => {
			const e = new Engine()
			e.setProfile(toWire(makeProfile({period: 0.5, strength: 0.05, energy: shapeEnergy('sine'), initialAngle: 0, texture})), 0)
			for (let t = 0; t < 3; t += DT) e.update(0.1, 0, DT)
			return [e.angle, e.rawAngle]
		}
		expect(settle(false)[0]).toBeCloseTo(0, 4) // a detent: to the bottom
		const [angle, raw] = settle(true)
		expect(angle).toBeCloseTo(0.096, 4) // where the knob is, within the value play
		expect(raw).toBeCloseTo(0.1, 6) // the coordinate did not move under it either
	})
	it('the composer marks rough as a texture', () => {
		const flags = (name: string) => toWire(build(fromPreset(presets.find(p => p.name === name)!), true, true).binding.profile).flags
		expect(flags('Sandpaper') & PF.TEXTURE).toBe(PF.TEXTURE)
		expect(flags('Gravel') & PF.TEXTURE).toBe(PF.TEXTURE)
		expect(flags('Coarse') & PF.TEXTURE).toBe(0)
	})
})

describe('supply budget', () => {
	// A hand holding the knob against the torque: angle fixed, the engine pushes back.
	const hold = (e: Engine, at: number, seconds: number, v = 0) => {
		let t = 0
		let flags = 0
		for (let s = 0; s < seconds; s += DT) {
			t = e.update(at, v, DT)
			flags |= e.flags
		}
		return {t, flags}
	}
	const wall = () => {
		const e = new Engine()
		e.setProfile(toWire(makeProfile({bounded: true, minAngle: 0, maxAngle: 1, endStiffness: 12, initialAngle: 0.5})), 0)
		return e
	}
	it('a push held against a wall comes down to the budget, and comes back after', () => {
		const e = wall()
		expect(e.global(Global.SUPPLY_RMS)).toBeCloseTo(0.2)
		// Pressed well past the end: the wall asks for the full 0.5.
		const first = hold(e, 1.3, 0.03)
		expect(Math.abs(first.t)).toBeGreaterThan(0.45) // a short push stays whole
		expect(first.flags & SF.SUPPLY).toBe(0)
		const later = hold(e, 1.3, 5)
		expect(Math.abs(later.t)).toBeCloseTo(0.2, 2)
		expect(later.flags & SF.SUPPLY).toBe(SF.SUPPLY)
		// Let go: after a few seconds the full torque is back.
		hold(e, 0.5, 4)
		expect(Math.abs(hold(e, 1.3, 0.05).t)).toBeGreaterThan(0.45)
	})
	it('counts the back-EMF: driving with the motion draws less than braking against it', () => {
		const ke = new Engine().global(Global.ROTOR_DRAG_SPEED)
		const run = (sign: number) => {
			const e = new Engine()
			e.setProfile(toWire(makeProfile({driveSpeed: 20 * sign, driveTorque: 0.3, initialAngle: 0})), 0)
			let t = 0
			for (let s = 0; s < 3; s += DT) t = e.update(0, 20, DT)
			return Math.abs(t)
		}
		// Pushing along at 20 rad/s the current is the torque less ke * 20; against it, plus.
		expect(run(1)).toBeGreaterThan(run(-1))
		expect(run(1) - ke * 20).toBeLessThanOrEqual(0.2 + 1e-3)
	})
	it('0 turns it off', () => {
		const e = wall()
		e.setGlobal(Global.SUPPLY_RMS, 0)
		expect(Math.abs(hold(e, 1.3, 3).t)).toBeGreaterThan(0.45)
	})
})

describe('value play: a value read from the angle only moves when the knob is turned', () => {
	// Angle noise of 0.0042 rad peak to peak (0.24 deg), and a velocity reading that keeps
	// the rest hold from coming in: a hand lying on the knob.
	const noisy = (e: Engine, at: number, ms: number, seed = 1) => {
		const seen = new Set<number>()
		let r = seed
		for (let i = 0; i < ms; i++) {
			r = (r * 1664525 + 1013904223) >>> 0
			const n = (r / 2 ** 32 - 0.5) * 0.0042
			e.update(at + n, 0.6, DT)
			seen.add(e.angle)
		}
		return seen
	}
	for (const lib of [true, false]) {
		it(`a held knob with sensor noise reports one angle, the one it was given (${lib ? 'binding default' : 'engine alone'})`, () => {
			const b = params.number({min: 1, max: 20000, step: 0, sweep: (2 * Math.PI) / 3, value: 1234, feel: lib ? {} : {backlash: 0}})
			const wire = toWire(b.profile)
			const e = new Engine()
			e.setProfile(wire, 517.3) // a raw angle far from 0, where float32 is coarse
			const seen = noisy(e, 517.3, 3000)
			expect(e.resting).toBe(false)
			expect([...seen]).toEqual([wire.initialAngle])
			expect(b.toValue({angle: e.angle, index: e.index})).toBe(1234)
		})
	}
	it('follows a real turn, half the play behind, and gives the play back on a reversal', () => {
		const e = engine({})
		e.update(0.1, 0.6, DT)
		expect(e.angle).toBeCloseTo(0.096, 6)
		e.update(0.095, -0.6, DT)
		expect(e.angle).toBeCloseTo(0.096, 6) // inside the play
		e.update(0.05, -0.6, DT)
		expect(e.angle).toBeCloseTo(0.054, 6)
	})
	it('coming to rest does not move the value, and neither does the noise after it', () => {
		const e = engine({})
		e.update(0.1, 0.6, DT)
		const a = e.angle
		for (let i = 0; i < 500; i++) e.update(0.1, 0, DT)
		expect(e.resting).toBe(true)
		expect(e.angle).toBe(a)
		const seen = noisy(e, 0.1, 2000)
		expect([...seen]).toEqual([a])
	})
	it('a smooth endless binding carries the play, one with detents does not', () => {
		expect(params.endless().profile.backlash).toBe(0.008)
		expect(params.endless({detentsPerRev: 24}).profile.backlash).toBe(0)
		expect(params.number({min: 0, max: 1, step: 0.1}).profile.backlash).toBe(0)
	})
})
