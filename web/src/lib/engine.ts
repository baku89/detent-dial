// Detent Dial haptic engine. Line-by-line port of
// firmware/lib/dd_core/dd_engine.cpp, used by the browser simulator and for
// plotting. Keep the two in sync.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {Global, MAX_TABLE, PF, SF, type WireProfile} from './protocol'

const INDEX_HYSTERESIS = 0.05 // fraction of a period
const ACCEL_TF = 0.015 // s
const FEEL_TF = 0.008 // s, smoothing of the velocity used by the feel terms
const RUNAWAY_VELOCITY = 60.0 // rad/s
const IDLE_VELOCITY = 0.05 // rad/s
const IDLE_DELAY = 0.5 // s
const IDLE_MAX_SHIFT = 0.087 // rad (5 deg)
const IDLE_RATE = 0.5 // 1/s
const IMPACT_MS = 6.0
const BUZZ_FULL_SPEED = 5.0 // rad/s where a PF.BUZZ_MOVING texture reaches full strength
const FLY_MAX_TORQUE = 0.35 // ratio, limit of the free-wheel drive: enough to beat friction, easy to stop by hand
const BRAKE_MIN_TORQUE = 0.05 // ratio always available for braking
const DRIVE_MAX_TORQUE = 0.4 // ratio
const DRIVE_FRICTION = 0.07 // ratio, allowance for the rotor friction (measured: about 0.045 at 3.5 rad/s)
const DRIVE_KI = 6.0 // 1/s, integral rate of the drive relative to its coupling
const PRESS_BRAKE_START = 0.4 // normalized press where braking begins
const PRESS_BRAKE = 0.08 // ratio per rad/s at full press
const FLY_MAX_SPEED = 40.0 // rad/s
const FLY_COAST_FRICTION = 0.4 // rad/s^2, so the wheel really stops
const FLY_CLICK_KEEP = 0.4 // share of click_amp kept while free-wheeling
const FLY_STOP_SPEED = 0.5 // rad/s
const FLY_GRAB_LAG = 3.0 // rad/s behind the wheel (plus 30% of its speed) = held back
const FLY_GRAB_TIME = 0.03 // s
const DAMP_DEADBAND = 0.25 // rad/s, just above the velocity noise at rest
const IMPACT_MIN_SPEED = 1.5 // rad/s
const REST_VELOCITY = 0.35 // rad/s of the smoothed velocity: below this nobody is turning
const REST_DELAY = 0.12 // s
const REST_BAND = 0.006 // rad (0.34 deg): encoder jitter stays inside
const REST_BAND_MAX = 0.03 // rad
const REST_SNAP = 0.25 // share of the period around a detent that reads as the detent
const REST_BLEND = 0.1 // s
const REST_EASE = 0.06 // s, how fast the held value eases to the valley bottom
const REST_SNAP_MAX = 1.5 // rad, furthest valley bottom that a resting knob is taken to have reached
const REST_FRICTION = 0.06 // ratio, a little above the rotor friction (about 0.045)
const REST_EASE_PER_RAD = 0.3 // s/rad
const WALL_DAMP_RAMP = 0.02 // rad of penetration over which the wall damping fades in
const WALL_EXIT_DAMPING = 0.4 // fraction of end_damping applied while leaving a hard wall
const PULSES = 3
// Oscillation guard: a hand never reverses the knob this often.
const GUARD_VELOCITY = 1.0 // rad/s, reversal hysteresis
const GUARD_WINDOW = 0.4 // s
const GUARD_REVERSALS = 9 // reversals per window (about 11 Hz and up, for the whole window)
const GUARD_RECOVER_TAU = 8.0 // s

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
/** C lroundf: halves round away from zero. */
const lround = (v: number) => (v < 0 ? -Math.round(-v) : Math.round(v))

export function emptyWireProfile(): WireProfile {
	return {
		flags: 0,
		initialAngle: NaN,
		period: 0,
		strength: 0,
		viscous: 0,
		coulomb: 0,
		inertia: 0,
		backlash: 0,
		clickAmp: 0,
		clickMs: 0,
		minAngle: 0,
		maxAngle: 0,
		endStiffness: 0,
		endDamping: 0,
		endImpact: 0,
		clutchAngle: 0,
		warnRange: 0,
		warnGain: 0,
		pressClickAmp: 0,
		profileId: 0,
		flyEngage: 0,
		flyCoupling: 0,
		flyDecay: 0,
		fadeSpeed: 0,
		buzzAmp: 0,
		buzzHz: 0,
		driveSpeed: 0,
		driveTorque: 0,
		table: new Int8Array(0),
	}
}

export function defaultGlobals(): number[] {
	const g = new Array<number>(Global.COUNT).fill(0)
	g[Global.TORQUE_LIMIT] = 0.5 // view_base on a hub port browns out above this
	g[Global.MAX_SLOPE] = 8.0 // measured on view_base at 4 kHz: 8 settles, 12 oscillates
	g[Global.DELAY_COMP] = 0.003
	g[Global.PRESS_THRESHOLD] = 1.0
	g[Global.STRAIN_FF] = 0.0
	g[Global.LED_BRIGHTNESS] = 0.3
	g[Global.IDLE_CORRECTION] = 1.0
	g[Global.BRAKE_DERATE] = 0.006
	return g
}

export class Engine {
	private p: WireProfile = emptyWireProfile()
	private g: number[] = defaultGlobals()
	private origin = 0 // raw angle that maps to 0
	private theta = 0 // raw - origin
	private thetaE = 0 // theta after backlash
	private valueAngle = 0
	private index_ = 0
	private flags_ = 0
	private maxTableSlope = 0
	private hasOrigin = false

	private wall = 0 // -1 at min, +1 at max, 0 free
	private entrySpeed = 0

	private pulses = Array.from({length: PULSES}, () => ({amp: 0, total: 0, t: 0, biphasic: true}))

	private lastVelocity = 0
	private accel = 0
	private feelVelocity = 0
	private frictionAnchor = 0
	private flyW = 0 // free-wheel speed, rad/s
	private flyLag = 0 // time the knob has been held back
	private press = 0 // normalized press from the strain gauge
	private driveI = 0 // integral of the drive
	private buzzPhase = 0
	private idleEwma = 0
	private resting_ = false
	private restTime = 0
	private restValue = 0
	private restBand = 0
	private restOffset = 0
	private restTv = 0
	private restTarget = 0
	private restEase = REST_EASE
	private idleTime = 0

	private guardScale_ = 1
	private guardT = 0
	private guardDir = 0
	private guardCount = 0

	setGlobal(id: number, value: number) {
		if (id >= Global.COUNT || id < 0 || !Number.isFinite(value)) return
		if (id === Global.TORQUE_LIMIT || id === Global.LED_BRIGHTNESS) value = clamp(value, 0, 1)
		if (id === Global.MAX_SLOPE) value = clamp(value, 0.1, 200)
		if (id === Global.DELAY_COMP) value = clamp(value, 0, 0.02)
		if (id === Global.BRAKE_DERATE) value = clamp(value, 0, 0.1)
		this.g[id] = Math.fround(value)
	}

	global(id: number): number {
		return id < Global.COUNT ? this.g[id] : 0
	}

	get globals(): number[] {
		return this.g.slice()
	}

	get profile(): WireProfile {
		return this.p
	}

	/**
	 * rawAngle: current absolute angle in the user frame. Returns false (and
	 * keeps the previous profile) when the profile is invalid.
	 */
	setProfile(p: WireProfile, rawAngle: number): boolean {
		const f = [
			p.period,
			p.strength,
			p.viscous,
			p.coulomb,
			p.inertia,
			p.backlash,
			p.clickAmp,
			p.clickMs,
			p.minAngle,
			p.maxAngle,
			p.endStiffness,
			p.endDamping,
			p.endImpact,
			p.clutchAngle,
			p.warnRange,
			p.warnGain,
			p.pressClickAmp,
			p.flyEngage,
			p.flyCoupling,
			p.flyDecay,
			p.fadeSpeed,
			p.buzzAmp,
			p.buzzHz,
			p.driveSpeed,
			p.driveTorque,
		]
		for (const x of f) if (!Number.isFinite(x)) return false
		const n = p.table.length
		if (n > MAX_TABLE || n === 1) return false
		if (p.period < 0 || p.strength < 0 || p.backlash < 0 || p.viscous < 0 || p.coulomb < 0)
			return false
		if (p.endStiffness < 0 || p.endDamping < 0 || p.clutchAngle < 0 || p.warnRange < 0)
			return false
		if (p.flyEngage < 0 || p.flyCoupling < 0 || p.flyDecay < 0) return false
		if (p.fadeSpeed < 0 || p.buzzAmp < 0 || p.buzzHz < 0) return false
		if (p.driveTorque < 0) return false
		const bounded = (p.flags & PF.BOUNDED) !== 0
		if (bounded && !(p.maxAngle >= p.minAngle)) return false
		if (p.flags & PF.TABLE_SPAN && (!bounded || p.maxAngle <= p.minAngle)) return false

		let theta = this.hasOrigin ? rawAngle - this.origin : 0
		if (!Number.isNaN(p.initialAngle)) {
			if (!Number.isFinite(p.initialAngle)) return false
			theta = p.initialAngle
		}
		if (bounded) theta = clamp(theta, p.minAngle, p.maxAngle)

		this.p = {...p, table: new Int8Array(p.table)}
		this.origin = rawAngle - theta
		this.hasOrigin = true
		this.theta = this.thetaE = this.valueAngle = theta
		this.index_ = p.period > 0 ? lround(theta / p.period) : 0
		this.wall = 0
		this.flags_ = 0
		this.frictionAnchor = theta
		this.flyW = 0
		this.flyLag = 0
		this.driveI = 0
		this.resting_ = false
		this.restTime = this.restOffset = 0
		this.guardScale_ = 1
		this.guardCount = 0

		// Steepest slope of the table, in ratio per rad at strength 1.
		this.maxTableSlope = 0
		if (n >= 2) {
			const span = (p.flags & PF.TABLE_SPAN) !== 0
			const perStep = span ? (n - 1) / (p.maxAngle - p.minAngle) : p.period > 0 ? n / p.period : 0
			const steps = span ? n - 1 : n
			for (let i = 0; i < steps; i++) {
				// Only restoring segments (torque falling with angle) act as a spring.
				const d = (-(p.table[(i + 1) % n] - p.table[i]) / 127.0) * perStep
				if (d > this.maxTableSlope) this.maxTableSlope = d
			}
		}
		return true
	}

	/** Biphasic: +amp for the first half, -amp for the second. */
	/** Normalized press (1 = calibrated press), fed every tick: pressing brakes a spinning wheel. */
	setPress(press: number) {
		this.press = press
	}

	pulse(amp: number, ms: number, biphasic = true) {
		if (!Number.isFinite(amp) || !Number.isFinite(ms) || ms <= 0) return
		// Take a free slot, or replace the pulse closest to its end.
		let slot = this.pulses[0]
		for (const p of this.pulses) {
			if (p.t >= p.total) {
				slot = p
				break
			}
			if (p.total - p.t < slot.total - slot.t) slot = p
		}
		slot.amp = clamp(amp, -1, 1)
		slot.total = clamp(ms, 0.5, 100) * 0.001
		slot.t = 0
		slot.biphasic = biphasic
	}

	/** Landscape torque at a value angle, before strength limiting. */
	tableTorque(angle: number, out?: {slope: number}): number {
		const h = this.p
		const n = h.table.length
		if (out) out.slope = 0
		if (n < 2) return 0
		let u: number, perStep: number, i0: number, i1: number
		if (h.flags & PF.TABLE_SPAN) {
			perStep = (n - 1) / (h.maxAngle - h.minAngle)
			u = clamp((angle - h.minAngle) * perStep, 0, n - 1)
			i0 = Math.floor(u)
			if (i0 > n - 2) i0 = n - 2
			i1 = i0 + 1
		} else {
			if (h.period <= 0) return 0
			perStep = n / h.period
			let x = angle / h.period
			x -= Math.floor(x)
			u = x * n
			i0 = Math.floor(u)
			if (i0 >= n) i0 = n - 1
			i1 = (i0 + 1) % n
		}
		const a = h.table[i0] / 127.0
		const b = h.table[i1] / 127.0
		if (out) out.slope = (b - a) * perStep
		return a + (b - a) * (u - i0)
	}

	/**
	 * Strength actually applied to the table at a value angle: profile strength,
	 * end warning and the G_MAX_SLOPE cap (same as update()).
	 */
	effectiveGain(angle: number): number {
		const h = this.p
		if (h.table.length < 2 || !(h.strength > 0)) return 0
		let gain = h.strength
		if (h.flags & PF.BOUNDED && h.warnRange > 0 && h.warnGain !== 0) {
			const d = Math.min(angle - h.minAngle, h.maxAngle - angle)
			if (d < h.warnRange) gain *= 1 + h.warnGain * (1 - d / h.warnRange)
		}
		if (this.maxTableSlope > 0 && this.maxTableSlope * gain > this.g[Global.MAX_SLOPE])
			gain = this.g[Global.MAX_SLOPE] / this.maxTableSlope
		return gain
	}

	/** One control tick. Returns the torque ratio, scaled by G_TORQUE_LIMIT. */
	update(rawAngle: number, velocity: number, dt: number): number {
		const h = this.p
		const g = this.g
		if (!this.hasOrigin) {
			this.origin = rawAngle
			this.hasOrigin = true
		}
		if (!(dt > 0)) dt = 0.001
		const bounded = (h.flags & PF.BOUNDED) !== 0
		let theta = rawAngle - this.origin

		// Slip clutch: past the limit the wall travels with the knob.
		if (bounded && h.clutchAngle > 0) {
			const over = theta - (h.maxAngle + h.clutchAngle)
			const under = theta - (h.minAngle - h.clutchAngle)
			const slip = over > 0 ? over : under < 0 ? under : 0
			this.origin += slip
			theta -= slip
			this.frictionAnchor -= slip
		}
		this.theta = theta

		// Backlash: the landscape only follows after the play is taken up.
		const half = h.backlash * 0.5
		if (theta - this.thetaE > half) this.thetaE = theta - half
		else if (this.thetaE - theta > half) this.thetaE = theta + half

		const tv = bounded ? clamp(this.thetaE, h.minAngle, h.maxAngle) : this.thetaE

		// Speed fade: 1 at rest, 0.5 at fade_speed, towards 0 when spun fast.
		let fade = 1
		if (h.fadeSpeed > 0) {
			const r = this.feelVelocity / h.fadeSpeed
			fade = 1 / (1 + r * r)
		}

		let flags = 0
		let torque = 0
		let stiffness = 0 // local restoring stiffness, for the automatic damping
		let land = 0
		let landSlope = 0

		// Energy landscape (the table already holds -dE/dtheta).
		if (h.table.length >= 2 && h.strength > 0) {
			let gain = h.strength * this.guardScale_ * fade
			if (bounded && h.warnRange > 0 && h.warnGain !== 0) {
				const d = Math.min(tv - h.minAngle, h.maxAngle - tv)
				if (d < h.warnRange) gain *= 1 + h.warnGain * (1 - d / h.warnRange)
			}
			if (this.maxTableSlope > 0 && this.maxTableSlope * gain > g[Global.MAX_SLOPE])
				gain = g[Global.MAX_SLOPE] / this.maxTableSlope
			const s = {slope: 0}
			land = gain * this.tableTorque(tv, s)
			landSlope = gain * s.slope
			torque += land
			if (landSlope < 0) stiffness -= landSlope
		}

		// Index and the click when it changes.
		if (h.period > 0) {
			const x = tv / h.period
			if (Math.abs(x - this.index_) > 0.5 + INDEX_HYSTERESIS) {
				this.index_ = lround(x)
				// While the free-wheel spins, the detents fade but the clicks stay audible:
				// a run of faint ticks whose pitch falls as the wheel runs down.
				const keep = this.flyW !== 0 ? FLY_CLICK_KEEP : 0
				const amp = h.clickAmp * Math.max(fade, keep)
				if (amp > 0.01) this.pulse(velocity >= 0 ? -amp : amp, h.clickMs, true)
			}
		} else {
			this.index_ = 0
		}

		// Walls.
		let wall = 0
		if (bounded) {
			const pen =
				theta > h.maxAngle ? theta - h.maxAngle : theta < h.minAngle ? theta - h.minAngle : 0
			if (pen !== 0) {
				wall = pen > 0 ? 1 : -1
				flags |= wall > 0 ? SF.AT_MAX : SF.AT_MIN
				if (wall !== this.wall) {
					this.entrySpeed = Math.abs(velocity)
					// Only a real hit gets an impact. A knob resting on a detent that sits
					// at the wall crosses the edge all the time with sensor noise.
					if (h.endImpact > 0 && this.entrySpeed > IMPACT_MIN_SPEED)
						this.pulse(-wall * clamp(h.endImpact * (this.entrySpeed - IMPACT_MIN_SPEED), 0, 1), IMPACT_MS, false)
					if (this.entrySpeed <= IMPACT_MIN_SPEED) this.entrySpeed = 0
				}
				// Same limit as detents: stiffer rings.
				const k = Math.min(h.endStiffness, g[Global.MAX_SLOPE]) * this.guardScale_
				torque -= k * pen
				// Inside the wall the landscape is frozen at its edge value: it is no
				// spring there, and counting it would double the damping.
				stiffness = k
				const pushing = velocity * wall > 0
				// Full damping going in. Coming out, a hard wall keeps a little so a
				// released knob does not rattle against it; a soft end damps both ways.
				let d = h.endDamping * (1 + this.entrySpeed * 0.2)
				if (!pushing && !(h.flags & PF.END_SOFT)) d *= WALL_EXIT_DAMPING
				// Fade the damping in over the first degree and ignore velocity below the
				// noise floor: a knob resting on a detent at the wall sits right on this
				// edge, and damping that switches with the sign of noisy velocity keeps it buzzing.
				d *= clamp(Math.abs(pen) / WALL_DAMP_RAMP, 0, 1)
				const wv = velocity > DAMP_DEADBAND ? velocity - DAMP_DEADBAND : velocity < -DAMP_DEADBAND ? velocity + DAMP_DEADBAND : 0
				torque -= d * wv
			}
		}
		this.wall = wall

		// Velocity dependent terms.
		// Dry friction as a bristle: a spring to an anchor that is dragged along
		// once the spring force reaches the friction level. It depends on position
		// only, so sensor noise in the velocity cannot make it tremble (a
		// sign(velocity) model does).
		if (h.coulomb > 0) {
			const kf = g[Global.MAX_SLOPE] * this.guardScale_
			const reach = h.coulomb / kf
			let d = theta - this.frictionAnchor
			if (d > reach) {
				this.frictionAnchor = theta - reach
				d = reach
			} else if (d < -reach) {
				this.frictionAnchor = theta + reach
				d = -reach
			} else stiffness += kf // sticking: the bristle is a spring like any other
			torque -= kf * d
		} else {
			this.frictionAnchor = theta
		}
		// The stabilizing damping needs the fastest velocity available; the feel
		// terms use a smoother copy so that sensor noise is not turned into a
		// gritty torque.
		this.feelVelocity += (velocity - this.feelVelocity) * (dt / (FEEL_TF + dt))
		const fv = this.feelVelocity
		// Soft threshold: below the sensor noise floor the damping would only add
		// hiss, and friction already stops oscillations that small.
		const dv =
			velocity > DAMP_DEADBAND ? velocity - DAMP_DEADBAND : velocity < -DAMP_DEADBAND ? velocity + DAMP_DEADBAND : 0
		torque -= stiffness * g[Global.DELAY_COMP] * dv
		torque -= h.viscous * fv
		// Free-wheel. While the hand turns the knob faster than the wheel, the wheel
		// just takes that speed (no torque, so a flick feels light). Otherwise the
		// wheel runs down on its own and pulls the knob along. If the knob falls well
		// behind (a hand holds it, or a wall), the wheel lets go at once.
		if (h.flyEngage > 0 && h.flyCoupling > 0 && wall === 0) {
			const v = fv
			if (Math.abs(v) > Math.abs(this.flyW) && Math.abs(v) > h.flyEngage && (this.flyW === 0 || v * this.flyW > 0)) {
				this.flyW = clamp(v, -FLY_MAX_SPEED, FLY_MAX_SPEED)
				this.flyLag = 0
			} else if (this.flyW !== 0) {
				const dir = this.flyW > 0 ? 1 : -1
				this.flyW -= (h.flyDecay * this.flyW + dir * FLY_COAST_FRICTION) * dt
				const lag = (this.flyW - v) * dir // how far the knob is behind the wheel
				this.flyLag = lag > FLY_GRAB_LAG + 0.3 * Math.abs(this.flyW) ? this.flyLag + dt : 0
				if (this.flyW * dir < FLY_STOP_SPEED || this.flyLag > FLY_GRAB_TIME) {
					this.flyW = 0
					this.flyLag = 0
				} else {
					torque += clamp(h.flyCoupling * (this.flyW - v), -FLY_MAX_TORQUE, FLY_MAX_TORQUE)
				}
			}
		} else {
			this.flyW = 0 // a wall stops the wheel dead
			this.flyLag = 0
		}
		// Pressing down on the knob works like a finger on a spinning wheel: it brakes.
		const brake = clamp((this.press - PRESS_BRAKE_START) / (1 - PRESS_BRAKE_START), 0, 1)

		// Drive (turntable).
		if (h.driveSpeed !== 0 && h.driveTorque > 0 && wall === 0) {
			const k = h.flyCoupling > 0 ? h.flyCoupling : 0.05
			// The clutch torque is what the hand feels on top of the motor's own friction,
			// so a weak clutch still reaches the speed: it only spins up slower and yields easier.
			const limit = (Math.min(h.driveTorque, DRIVE_MAX_TORQUE) + DRIVE_FRICTION) * (1 - brake)
			const err = clamp(h.driveSpeed, -FLY_MAX_SPEED, FLY_MAX_SPEED) - fv
			// The integral makes up for friction so the platter reaches its speed; held
			// by a hand it winds up to the clutch limit and no further.
			this.driveI = clamp(this.driveI + DRIVE_KI * k * err * dt, -limit, limit)
			torque += clamp(k * err + this.driveI, -limit, limit)
		} else {
			this.driveI = 0
		}
		if (brake > 0 && (h.flyEngage > 0 || h.driveSpeed !== 0)) {
			this.flyW = 0
			torque -= PRESS_BRAKE * brake * fv
		}
		const a = (fv - this.lastVelocity) / dt
		this.lastVelocity = fv
		this.accel += (a - this.accel) * (dt / (ACCEL_TF + dt))
		if (h.inertia !== 0) torque -= clamp(h.inertia * this.accel, -0.5, 0.5)

		// Buzz.
		if (h.buzzAmp > 0 && h.buzzHz > 0) {
			this.buzzPhase += clamp(h.buzzHz, 5, 400) * dt
			this.buzzPhase -= Math.floor(this.buzzPhase)
			let amp = Math.min(h.buzzAmp, 0.5)
			if (h.flags & PF.BUZZ_MOVING) amp *= Math.min(1.0, Math.abs(this.feelVelocity) / BUZZ_FULL_SPEED)
			torque += amp * Math.sin(6.2831853 * this.buzzPhase)
		}

		// Transient pulse.
		for (const p of this.pulses) {
			if (p.t >= p.total) continue
			const second = p.biphasic && p.t >= p.total * 0.5
			torque += second ? -p.amp : p.amp
			p.t += dt
		}

		// Idle correction: at rest slightly off a minimum, move the landscape under
		// the knob so the motor does not push against friction forever.
		this.idleEwma += (velocity - this.idleEwma) * Math.min(1.0, dt * 1.0)
		// Reported value: a knob nobody is turning reads perfectly still, and on a
		// detent it reads the exact detent angle. The torque above keeps using the
		// live angle.
		this.restTime = Math.abs(this.feelVelocity) < REST_VELOCITY ? this.restTime + dt : 0
		if (!this.resting_ && this.restTime > REST_DELAY) {
			this.resting_ = true
			this.restTv = tv
			this.restValue = this.valueAngle // start from what was last reported and ease to the target
			this.restTarget = tv
			this.restEase = REST_EASE
			this.restBand = REST_BAND
			if (h.table.length >= 2 && h.strength > 0 && wall === 0) {
				// Where the landscape says the knob should be: the bottom of the valley
				// it is in. Friction leaves the real knob a little short of it, and
				// pushing harder to close the gap would only make it ring, so the
				// value is taken as arrived.
				let x = tv
				let ok = false
				if (
					h.period > 0 &&
					!(h.flags & PF.TABLE_SPAN) &&
					Math.abs(tv - this.index_ * h.period) < REST_SNAP * h.period
				) {
					x = this.index_ * h.period
					ok = true
				} else if (Math.abs(land) < REST_FRICTION) {
					// Only where the landscape pushes less than the motor's own friction:
					// there the knob may have been let go. A stronger push means a hand
					// is holding it.
					const sl = {slope: 0}
					for (let i = 0; i < 4; i++) {
						// Newton steps down to zero torque
						const tq = this.tableTorque(x, sl)
						ok = sl.slope < 0
						if (!ok) break
						x -= tq / sl.slope
						if (Math.abs(x - tv) > REST_SNAP_MAX) {
							ok = false
							break
						}
					}
					if (bounded) x = clamp(x, h.minAngle, h.maxAngle)
				}
				if (ok) {
					this.restTarget = x
					this.restEase = REST_EASE + REST_EASE_PER_RAD * Math.abs(x - this.valueAngle) // further away: glide longer
					this.restBand = Math.max(REST_BAND, Math.min(0.5 * Math.abs(x - tv) + REST_BAND, REST_BAND_MAX))
				}
			}
		}
		if (this.resting_ && (Math.abs(tv - this.restTv) > this.restBand || Math.abs(this.feelVelocity) > 2 * REST_VELOCITY)) {
			this.resting_ = false
			this.restTime = 0
			this.restOffset = this.valueAngle - tv // no jump on release: the difference fades out
		}
		if (this.resting_) {
			this.restValue += (this.restTarget - this.restValue) * Math.min(1.0, dt / this.restEase)
			if (Math.abs(this.restTarget - this.restValue) < 1e-5) this.restValue = this.restTarget
			this.valueAngle = this.restValue
		} else {
			this.restOffset -= this.restOffset * Math.min(1.0, dt / REST_BLEND)
			this.valueAngle = tv + this.restOffset
		}
		if (Math.abs(this.idleEwma) > IDLE_VELOCITY || Math.abs(velocity) > 1.0) this.idleTime = 0
		else this.idleTime += dt
		// At rest, let the friction bristle relax too so no torque is held for nothing.
		if (g[Global.IDLE_CORRECTION] > 0 && this.idleTime > IDLE_DELAY)
			this.frictionAnchor += (this.theta - this.frictionAnchor) * Math.min(1.0, IDLE_RATE * 4 * dt)
		if (
			g[Global.IDLE_CORRECTION] > 0 &&
			this.idleTime > IDLE_DELAY &&
			wall === 0 &&
			landSlope < 0 &&
			land !== 0
		) {
			const delta = -land / landSlope // distance to the equilibrium
			if (Math.abs(delta) < IDLE_MAX_SHIFT) {
				const shift = delta * Math.min(1.0, IDLE_RATE * dt)
				this.origin -= shift
				this.thetaE += shift
				this.theta += shift
				this.frictionAnchor += shift
				this.restTv += shift // the coordinate moved under a resting knob: not a turn
			}
		}

		// Oscillation guard: count velocity reversals; too many in a short window
		// means the loop is ringing, so cut the spring gains and let them recover
		// slowly.
		const dir = velocity > GUARD_VELOCITY ? 1 : velocity < -GUARD_VELOCITY ? -1 : this.guardDir
		if (dir !== this.guardDir) {
			this.guardDir = dir
			this.guardCount++
		}
		this.guardT += dt
		if (this.guardT >= GUARD_WINDOW) {
			if (this.guardCount >= GUARD_REVERSALS) this.guardScale_ = Math.max(0.05, this.guardScale_ * 0.5)
			this.guardT = 0
			this.guardCount = 0
		}
		this.guardScale_ += (1 - this.guardScale_) * Math.min(1.0, dt / GUARD_RECOVER_TAU)
		if (this.guardScale_ < 0.9) flags |= SF.RUNAWAY

		if (Math.abs(velocity) > RUNAWAY_VELOCITY) {
			torque = 0
			flags |= SF.RUNAWAY
		}
		this.flags_ = flags
		let out = clamp(torque, -1, 1) * g[Global.TORQUE_LIMIT]
		// Power guard: when the torque opposes the motion, leave room for the back-EMF
		// (braking a spinning motor adds it to the drive voltage: a current spike).
		if (out * velocity < 0) {
			const room = Math.max(BRAKE_MIN_TORQUE, g[Global.TORQUE_LIMIT] - g[Global.BRAKE_DERATE] * Math.abs(velocity))
			out = clamp(out, -room, room)
		}
		return out
	}

	get angle(): number {
		return this.valueAngle
	}
	get rawAngle(): number {
		return this.theta
	}
	get index(): number {
		return this.index_
	}
	get flags(): number {
		return this.flags_
	}
	/** 1 normally; below 1 while the oscillation guard is cutting the spring gains. */
	/** Speed of the free-wheel, rad/s (0 while it is not engaged). */
	get flywheelSpeed(): number {
		return this.flyW
	}
	/** The reported angle is being held still (State flag SF.RESTING, velocity reported as 0). */
	get resting(): boolean {
		return this.resting_
	}
	get guardScale(): number {
		return this.guardScale_
	}
}
