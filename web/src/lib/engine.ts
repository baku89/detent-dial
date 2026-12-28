// Detent Dial haptic engine. Line-by-line port of
// firmware/lib/dd_core/dd_engine.cpp, used by the browser simulator and for
// plotting. Keep the two in sync.
// Copyright 2026 Baku Hashimoto. MIT.

import {FADE_CURVE_POINTS, Global, MAX_HOST_FORCE, MAX_TABLE, MAX_TRIGGERS, PF, SF, TF, type Trigger, type WireProfile} from './protocol'

const INDEX_HYSTERESIS = 0.05 // fraction of a period
const ACCEL_TF = 0.015 // s
const FEEL_TF = 0.008 // s, smoothing of the velocity used by the feel terms
const RUNAWAY_VELOCITY = 60.0 // rad/s
const IDLE_VELOCITY = 0.05 // rad/s
const IDLE_DELAY = 0.5 // s
const IDLE_MAX_SHIFT = 0.087 // rad (5 deg)
const IDLE_RATE = 0.5 // 1/s
const FORCE_TF = 0.005 // s, easing of the host force
const TRIGGER_HYST = 0.004 // rad
const IMPACT_MS = 6.0
const BUZZ_FULL_SPEED = 5.0 // rad/s where a PF.BUZZ_MOVING texture reaches full strength
const BRAKE_MIN_TORQUE = 0.05 // ratio always available for braking
// Supply budget (Global.SUPPLY_RMS): the motor current, estimated as the output less the
// back-EMF (the rotor's speed drag, measured), is held to an rms over about a second.
// (0.3 s caught a push sooner, but then a stop no longer held against a light hand.)
const SUPPLY_TAU = 1.0 // s
const DRIVE_MAX_TORQUE = 0.4 // ratio
const DRIVE_KI = 6.0 // 1/s, integral rate of the drive relative to its coupling
const PRESS_BRAKE_START = 0.4 // normalized press where braking begins
const PRESS_BRAKE = 0.08 // ratio per rad/s at full press
const FLY_MAX_SPEED = 40.0 // rad/s
const FLY_COAST_FRICTION = 0.4 // rad/s^2, so the wheel really stops
const FLY_CLICK_KEEP = 0.4 // share of click_amp kept while free-wheeling
const FLY_STOP_SPEED = 0.5 // rad/s
const FLY_REACH = 0.3 // rad/s the knob may lag before the wheel slows with it
const FLY_REACH_PER_SPEED = 0.2 // with the knob held still the wheel ends below the stop speed and lets go
const FLY_PULL = 0.03 // ratio, the most the wheel pulls a lagging knob beyond its friction
const FLY_LEARN = 0.5 // 1/s, slow: a finger must not be learned as friction
const FLY_LEARN_MAX = 0.02 // ratio
const FLY_FADE_IN = 1.5 // rad/s above the stop speed over which the friction cancelling fades in
const FLY_LAND_MAX = 1.0 // s, the longest a wheel crawls on to the next detent
const FLY_LAND_RATE = 10 // 1/s: crawling, the speed is this times the distance left, so it arrives at rest
const FLY_LAND_MIN_SPEED = 0.1 // rad/s
const FLY_LAND_THERE = 0.002 // rad
const FLY_AHEAD = 0.5 // rad/s ahead of the wheel at which the friction cancelling is fully off
const FLY_RELATCH = 1.2 // rad/s faster than the wheel before a spinning wheel takes the knob's speed
const FLY_DRAG_SHARE = 0.9 // share of the rotor drag the free-wheel cancels outright (the rest is learned)
const DRIVE_DRAG_SHARE = 0.85 // share of the rotor drag cancelled outright while driven
const DRIVE_TRIM = 0.4 // share of the rotor drag the speed loop may add on top of the clutch torque
const DRIVE_END_DECEL = 10.0 // rad/s^2, slowing down of the drive ahead of an end
const DRIVE_END_MARGIN = 0.01 // rad past the end the drive aims for, so it comes to lean on it
const DRIVE_END_GAIN = 8.0 // 1/s
const IMPACT_DRIVEN_MARGIN = 1.0 // rad/s over the drive speed above which a hit counts as the hand's
const DRIVE_V0 = 0.5 // rad/s around standstill over which the cancelling turns over
const END_LATCH_TIME = 0.6 // s after leaving the end during which motion counts as rebound
const END_LATCH_RANGE = 0.17 // rad (10 deg) from an end within which a knob that touched it still reads the end (a hard end with a knock throws the knob back 5 to 8 deg)
const REST_DRAG_MARGIN = 1.0 // a resting knob counts as let go where the landscape pushes less than the drag
const HAND_V0 = 0.3 // rad/s
const HAND_TF = 0.03 // s
const DAMP_DEADBAND = 0.25 // rad/s, just above the velocity noise at rest
const IMPACT_COASTING = 0.25 // share of the knock left when a free wheel coasts into the end
const IMPACT_MIN_SPEED = 0.4 // rad/s, slower arrivals get no knock
const IMPACT_BASE = 0.5 // share of end_impact at a gentle arrival
const IMPACT_PER_SPEED = 0.12 // more per rad/s: full end_impact at about 4 rad/s
const IMPACT_REARM = 0.03 // rad back inside the range before the next knock
const WALL_SLOW_ENTRY = 1.5 // rad/s, below this the entry speed does not stiffen the damping
const REST_VELOCITY = 0.35 // rad/s of the smoothed velocity: below this nobody is turning
const REST_DELAY = 0.12 // s
const REST_BAND = 0.006 // rad (0.34 deg): encoder jitter stays inside
const REST_BAND_MAX = 0.03 // rad
// Play of the reported angle: it follows the knob only once the knob has moved half of
// this away from it, like a pointer pushed around inside a slot. The angle noise (0.24
// to 0.27 deg peak to peak, with a hand on the knob too) stays inside, so a value read
// from the angle only changes when the knob is really turned. The feel does not use it.
// A profile's own backlash counts towards it (that play holds the value the same way).
const VALUE_PLAY = 0.008 // rad (0.46 deg), the whole slot
const REST_SNAP = 0.25 // share of the period around a detent that reads as the detent
const REST_BLEND = 0.1 // s
const REST_EASE = 0.06 // s, how fast the held value eases to the valley bottom
const REST_SNAP_MAX = 1.5 // rad, furthest valley bottom that a resting knob is taken to have reached
const REST_EASE_PER_RAD = 0.3 // s/rad
const WALL_DAMP_RAMP = 0.02 // rad of penetration over which the wall damping fades in
const WALL_DAMP_MAX = 0.1 // ratio per rad/s, the most viscous gain known to be stable on the knob
const FLY_END_DECEL = 120.0 // rad/s^2, how hard the wheel slows down ahead of an end
const FLY_END_SPEED = 1.5 // rad/s, speed it arrives with
const FLY_END_BRAKE = 0.08 // ratio per rad/s over the allowed speed
const FLY_END_BRAKE_MAX = 0.7 // ratio
const FLY_WALL_COOLDOWN = 0.4 // s after an end before the wheel can start again
const WALL_EXIT_DAMPING = 0.4 // fraction of end_damping applied while leaving a hard wall
const PULSES = 3
// Oscillation guard: a hand never reverses the knob this often.
const GUARD_VELOCITY = 1.0 // rad/s, reversal hysteresis
const GUARD_WINDOW = 0.4 // s
const GUARD_REVERSALS = 9 // reversals per window (about 11 Hz and up, for the whole window)
const GUARD_RECOVER_TAU = 8.0 // s
// Jog: the value covers more per turn as the knob spins faster.
const JOG_TF = 0.08 // s, smoothing of the speed behind the gain: the detents' own jolts must not flicker it
const JOG_GAIN_MAX = 200
// Backlash: inside the play the landscape lets go, and takes hold again over a short ramp.
const BACKLASH_RAMP = 0.0035 // rad (0.2 deg), at least; longer where the landscape pushes hard
// A play this wide with a knock (endImpact) is a loose gear: the knob is one wheel, the landscape and the drag sit on the other.
// Between the teeth nothing holds the knob. Where they meet it gets the knock of an end.
const LOOSE_PLAY = 0.05 // rad (3 deg)
// Friction assist.
const ASSIST_MAX = 0.9 // share of the rotor drag
const ASSIST_V0 = 0.5 // rad/s above the noise floor over which it fades in
const ASSIST_START = 0.007 // rad (0.4 deg) from rest before the assist starts: above the angle noise (0.24 deg peak to peak at rest)
const ASSIST_START_HOLD = 0.15 // s it stays on after the knob last moved on
// Virtual inertia: a wheel tied to the knob by a spring and a damper.
const MASS_STIFFNESS = 0.5 // share of max_slope: the tie is softer than the steepest detent
const MASS_DAMPING = 0.05 // ratio per rad/s across the tie, at least
const MASS_ZETA = 0.7 // damping ratio of the wheel on the tie (the share the knob does not carry is the wheel's own)
const MASS_MAX_TORQUE = 0.5 // ratio, the most the tie pulls; beyond it the wheel slips

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
/** C lroundf: halves round away from zero. */
const lround = (v: number) => (v < 0 ? -Math.round(-v) : Math.round(v))

/** Smoothing of the knob speed read by the jog gain and the speed curve, s. */
export const SPEED_SMOOTHING = JOG_TF

/** Gain of the detents and clicks at a (smoothed) knob speed, from the speed curve. 1 without one. */
export function curveGain(p: Pick<WireProfile, 'fadeCurve' | 'fadeCurveSpeed'>, speed: number): number {
	if (!(p.fadeCurveSpeed > 0)) return 1
	const last = FADE_CURVE_POINTS - 1
	const x = (Math.abs(speed) / p.fadeCurveSpeed) * last
	if (x >= last) return (p.fadeCurve[last] ?? 255) / 255
	const i = Math.floor(x)
	const f = x - i
	return ((p.fadeCurve[i] ?? 255) * (1 - f) + (p.fadeCurve[i + 1] ?? 255) * f) / 255
}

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
		pressClickMs: 0,
		releaseClickAmp: 0,
		releaseClickMs: 0,
		profileId: 0,
		flyEngage: 0,
		flyCoupling: 0,
		flyDecay: 0,
		fadeSpeed: 0,
		buzzAmp: 0,
		buzzHz: 0,
		driveSpeed: 0,
		driveTorque: 0,
		jogGain: 0,
		jogSpeed: 0,
		assist: 0,
		fadeCurveSpeed: 0,
		fadeCurve: new Array(FADE_CURVE_POINTS).fill(255),
		color: [0, 0, 0],
		table: new Int8Array(0),
	}
}

export function defaultGlobals(): number[] {
	const g = new Array<number>(Global.COUNT).fill(0)
	g[Global.TORQUE_LIMIT] = 0.5 // view_base on a hub port browns out above this
	g[Global.MAX_SLOPE] = 8.0 // measured on view_base at 4 kHz: 8 settles, 12 oscillates
	g[Global.DELAY_COMP] = 0.003
	g[Global.PRESS_THRESHOLD] = 0.7 // see dd_engine.cpp: measured with the twist compensation below
	g[Global.STRAIN_TWIST] = 1.6
	g[Global.LED_BRIGHTNESS] = 0.3
	g[Global.IDLE_CORRECTION] = 1.0
	g[Global.BRAKE_DERATE] = 0.006
	g[Global.ROTOR_INERTIA] = 0.0006 // view_base motor with the stock knob, measured 2026-12-08
	g[Global.ROTOR_DRAG] = 0.032
	g[Global.ROTOR_DRAG_SPEED] = 0.0038
	g[Global.TILT_GAIN] = 2.5
	g[Global.SUPPLY_RMS] = 0.2 // see dd_engine.cpp: from the incident logs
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
	/** The table as torque ratios, its steep restoring stretches cut down to the stiffness cap (see limitTable). */
	private lim = new Float32Array(0)
	/** Rest map (see restMap): from each sample, how far downhill the landscape stops pushing, in samples, right and left. */
	private stopRight = new Float32Array(0)
	private stopLeft = new Float32Array(0)
	private hasOrigin = false

	private wall = 0 // -1 at min, +1 at max, 0 free
	private entrySpeed = 0
	private wallArmed = true
	private force = 0
	private forceTarget = 0
	private forceTime = 0
	private triggerList: Trigger[] = []
	private triggerK: number[] = []
	private triggerByte = 0
	private triggerInit = false
	private endLatch = 0
	private endRested = false
	private endLatchT = 0
	private wallCooldown = 0
	private hand_ = 0
	private lastOut = 0

	private pulses = Array.from({length: PULSES}, () => ({amp: 0, total: 0, t: 0, biphasic: true}))

	private lastVelocity = 0
	private accel = 0
	private feelVelocity = 0
	private frictionAnchor = 0
	private assistAnchor = 0 // where the knob rested, for the assist from rest
	private assistDir = 0
	private assistHold = 0 // s the assist from rest stays on
	private flyW = 0 // free-wheel speed, rad/s
	private flyLag = 0 // time the knob has been held back
	private flyLand = 0 // s the wheel has crawled on to a detent (0: not landing)
	private flyLandTarget = 0 // index of the detent it lands on
	private massX = 0 // virtual inertia: the wheel's angle (raw) and speed
	private massW = 0
	private massOn = false
	private jogV = 0 // smoothed speed of the knob that sets the jog gain
	private jogG = 1 // value per knob angle now
	private lastRaw = 0
	private toothArmed = false // loose gear: the teeth were apart, so the next touch knocks
	private engaged = true // the backlash play is taken up (the landscape pushes in full)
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
	/** Mean square of the motor current the torque asks for (supply budget). */
	private supplyMs = 0
	private guardT = 0
	private guardDir = 0
	private guardCount = 0

	setGlobal(id: number, value: number) {
		if (id >= Global.COUNT || id < 0 || !Number.isFinite(value)) return
		if (id === Global.TORQUE_LIMIT || id === Global.LED_BRIGHTNESS) value = clamp(value, 0, 1)
		if (id === Global.MAX_SLOPE) value = clamp(value, 0.1, 200)
		if (id === Global.DELAY_COMP) value = clamp(value, 0, 0.02)
		if (id === Global.BRAKE_DERATE) value = clamp(value, 0, 0.1)
		if (id === Global.SUPPLY_RMS) value = clamp(value, 0, 1)
		if (id === Global.TILT_GAIN) value = clamp(value, 0.5, 8)
		if (id === Global.STRAIN_TWIST) value = clamp(value, 0, 5)
		if (id === Global.ROTOR_INERTIA) value = clamp(value, 0, 0.02)
		if (id === Global.ROTOR_DRAG) value = clamp(value, 0, 0.3)
		if (id === Global.ROTOR_DRAG_SPEED) value = clamp(value, 0, 0.03)
		this.g[id] = Math.fround(value)
		if (id === Global.MAX_SLOPE) this.limitTable()
	}

	/** Torque to keep the rotor turning at speed w, in the engine's own units (before torque_limit). */
	rotorDrag(w: number): number {
		const g = this.g
		const limit = g[Global.TORQUE_LIMIT] > 0.05 ? g[Global.TORQUE_LIMIT] : 0.05
		return (g[Global.ROTOR_DRAG] + g[Global.ROTOR_DRAG_SPEED] * w) / limit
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
			p.jogGain,
			p.jogSpeed,
			p.assist,
			p.fadeCurveSpeed,
			p.pressClickMs,
			p.releaseClickAmp,
			p.releaseClickMs,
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
		if (p.jogGain < 0 || p.jogSpeed < 0 || p.assist < 0 || p.assist > 1) return false
		if (p.fadeCurveSpeed < 0) return false
		if (p.pressClickMs < 0 || p.releaseClickAmp < 0 || p.releaseClickMs < 0) return false
		const bounded = (p.flags & PF.BOUNDED) !== 0
		if (bounded && !(p.maxAngle >= p.minAngle)) return false
		if (p.flags & PF.TABLE_SPAN && (!bounded || p.maxAngle <= p.minAngle)) return false

		let theta = this.hasOrigin ? rawAngle - this.origin : 0
		let held = false
		if (!Number.isNaN(p.initialAngle)) {
			if (!Number.isFinite(p.initialAngle)) return false
			theta = p.initialAngle
		}
		else if (bounded && this.hasOrigin && this.p.flags & PF.BOUNDED) {
			// Pushed past a stop that the new profile has as well: it stays pushed past it. Clamped, the angle would shift.
			held = (theta > p.maxAngle && p.maxAngle === this.p.maxAngle) || (theta < p.minAngle && p.minAngle === this.p.minAngle)
		}
		if (bounded && !held) theta = clamp(theta, p.minAngle, p.maxAngle)

		this.p = {...p, table: new Int8Array(p.table)}
		this.origin = rawAngle - theta
		this.hasOrigin = true
		this.theta = this.thetaE = this.valueAngle = theta
		this.index_ = p.period > 0 ? lround(theta / p.period) : 0
		this.wall = 0
		this.flags_ = 0
		this.frictionAnchor = theta
		this.assistAnchor = theta
		this.assistHold = 0
		this.flyW = 0
		this.flyLag = 0
		this.flyLand = 0
		this.massOn = false
		this.jogG = 1
		this.lastRaw = rawAngle
		this.driveI = 0
		this.resting_ = false
		this.restTime = this.restOffset = 0
		this.endLatch = 0
		this.wallArmed = !held
		this.guardScale_ = 1
		this.guardCount = 0

		this.limitTable()
		return true
	}

	/**
	 * The stiffness cap, applied where it bites. Only restoring stretches (torque
	 * falling with angle) act as a spring, and at the profile's strength none may
	 * be stiffer than G_MAX_SLOPE. Where one is, its torque is pulled toward zero
	 * until the fall is just that steep: the detents stay where they are (a zero
	 * stays zero, no value changes sign) and the gentle rest of the landscape keeps
	 * its full torque. Scaling the whole table down instead flattened the whole
	 * landscape for one steep stretch. maxTableSlope is the steepest restoring
	 * slope left (ratio per rad at strength 1): only a gain above the strength
	 * (end warning, jog) can still go past the cap, and update() scales that down.
	 */
	private limitTable() {
		const h = this.p
		const n = h.table.length
		const v = new Float32Array(n)
		for (let i = 0; i < n; i++) v[i] = h.table[i] / 127.0
		this.lim = v
		this.maxTableSlope = 0
		if (n < 2) return
		const span = (h.flags & PF.TABLE_SPAN) !== 0
		const perStep = span ? (n - 1) / (h.maxAngle - h.minAngle) : h.period > 0 ? n / h.period : 0
		const steps = span ? n - 1 : n
		if (perStep > 0 && h.strength > 0) {
			const drop = Math.fround(this.g[Global.MAX_SLOPE] / (h.strength * perStep)) // the steepest fall allowed per step
			const over = Math.fround(drop * 1.0001)
			for (let round = 0; round < 16; round++) {
				let changed = false
				// Backward: a positive value comes down to what the next one allows.
				for (let i = steps - 1; i >= 0; i--) {
					const j = (i + 1) % n
					if (v[i] > 0 && v[i] - v[j] > over) {
						v[i] = Math.max(0, v[j] + drop)
						changed = true
					}
				}
				// Forward: a negative value comes up to what the previous one allows.
				for (let i = 0; i < steps; i++) {
					const j = (i + 1) % n
					if (v[j] < 0 && v[i] - v[j] > over) {
						v[j] = Math.min(0, v[i] - drop)
						changed = true
					}
				}
				if (!changed) break
			}
		}
		for (let i = 0; i < steps; i++) {
			const d = -(v[(i + 1) % n] - v[i]) * perStep
			if (d > this.maxTableSlope) this.maxTableSlope = d
		}
		this.restMap()
	}

	/**
	 * Where a knob left alone comes to rest, as a map made once per table: from
	 * each sample, the distance (in samples) downhill to the first point where the
	 * landscape stops pushing: the bottom of a valley, or the edge of a flat bottom.
	 * stopRight for a push to the right (positive torque), stopLeft for one to the
	 * left. The torque is linear between samples, so the points are exact. Infinity
	 * where it never stops (a table that pushes one way all round).
	 */
	private restMap() {
		const v = this.lim
		const n = v.length
		const span = (this.p.flags & PF.TABLE_SPAN) !== 0
		const right = new Float32Array(n)
		const left = new Float32Array(n)
		// Twice round, so a chain that wraps past the start is filled in too.
		for (let pass = 0; pass < (span ? 1 : 2); pass++) {
			for (let k = n - 1; k >= 0; k--) {
				if (!(v[k] > 0)) right[k] = 0
				else if (span && k === n - 1) right[k] = 0 // pushed to the end of the range
				else {
					const b = v[(k + 1) % n]
					right[k] = b <= 0 ? v[k] / (v[k] - b) : pass === 0 && !span && k === n - 1 ? Infinity : 1 + right[(k + 1) % n]
				}
			}
			for (let k = 0; k < n; k++) {
				if (!(v[k] < 0)) left[k] = 0
				else if (span && k === 0) left[k] = 0
				else {
					const a = v[(k - 1 + n) % n]
					left[k] = a >= 0 ? -v[k] / (a - v[k]) : pass === 0 && !span && k === 0 ? Infinity : 1 + left[(k - 1 + n) % n]
				}
			}
		}
		for (let k = 0; k < n; k++) {
			if (right[k] > n) right[k] = Infinity
			if (left[k] > n) left[k] = Infinity
		}
		this.stopRight = right
		this.stopLeft = left
	}

	/** Biphasic: +amp for the first half, -amp for the second. */
	/** Normalized press (1 = calibrated press), fed every tick: pressing brakes a spinning wheel. */
	setPress(press: number) {
		this.press = press
	}

	/** Host force: a torque (ratio) added to the feel until `holdMs` passes without a new one. */
	setForce(torque: number, holdMs = 100) {
		if (!(torque === torque)) return
		this.forceTarget = clamp(torque, -MAX_HOST_FORCE, MAX_HOST_FORCE)
		this.forceTime = clamp(holdMs > 0 ? holdMs : 100.0, 1, 2000) * 0.001
	}

	/** Angle triggers: pulses fired on crossing an angle (frame of rawAngle). */
	setTriggers(list: readonly Trigger[]) {
		this.triggerList = list.slice(0, MAX_TRIGGERS)
		this.triggerK = this.triggerList.map(() => 0)
		this.triggerInit = true
	}

	/** State.triggers: low 4 bits count of fired triggers, high 4 bits the last one's position. */
	get triggers(): number {
		return this.triggerByte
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

	/**
	 * Where the landscape lets a knob at `from` come to rest (see restMap): `from`
	 * itself where nothing pushes, else downhill to the bottom or to the edge of a
	 * flat bottom. null when that is further than REST_SNAP_MAX.
	 */
	private restPoint(from: number): number | null {
		const h = this.p
		const n = this.lim.length
		const span = (h.flags & PF.TABLE_SPAN) !== 0
		const step = span ? (h.maxAngle - h.minAngle) / (n - 1) : h.period / n
		if (n < 2 || !(step > 0)) return null
		const t = this.tableTorque(from)
		if (t === 0) return from
		const base = span ? h.minAngle : 0
		const u = (from - base) / step
		let i0 = Math.floor(u)
		if (span) i0 = Math.max(0, Math.min(n - 2, i0))
		const k0 = ((i0 % n) + n) % n
		const k1 = span ? i0 + 1 : (k0 + 1) % n
		const a = this.lim[k0]
		const b = this.lim[k1]
		let x: number // in samples, unwrapped like u
		if (t > 0) x = b <= 0 ? i0 + a / (a - b) : i0 + 1 + this.stopRight[k1]
		else x = a >= 0 ? i0 + a / (a - b) : i0 - this.stopLeft[k0]
		x = base + x * step
		return Number.isFinite(x) && Math.abs(x - from) <= REST_SNAP_MAX ? x : null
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
		const a = this.lim[i0]
		const b = this.lim[i1]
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

		// Jog: the value runs ahead of the knob by the gain. The coordinate slips under
		// the knob like the clutch below, and everything that follows works on the value.
		// The backlash and the friction bristle move along, so their play stays in knob angle.
		this.jogV += (Math.abs(velocity) - this.jogV) * (dt / (JOG_TF + dt))
		this.jogG = 1
		if (h.jogGain > 1 && h.jogSpeed > 0 && !bounded) {
			// Flat while slow (a detent per frame stays a detent per frame), half at jogSpeed.
			const r = this.jogV / h.jogSpeed
			const r4 = r * r * r * r
			this.jogG = 1 + ((Math.min(h.jogGain, JOG_GAIN_MAX) - 1) * r4) / (1 + r4)
			const extra = (this.jogG - 1) * (rawAngle - this.lastRaw)
			this.origin -= extra
			this.thetaE += extra
			this.frictionAnchor += extra
		}
		this.lastRaw = rawAngle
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

		// Speed fade: 1 at rest, 0.5 at fade_speed, towards 0 when spun fast. On a jog it
		// is the speed of the value: how many detents go by each second. A speed curve,
		// when given, sets it point by point instead.
		let fade = 1
		if (h.fadeCurveSpeed > 0) {
			fade = curveGain(h, this.jogV)
		} else if (h.fadeSpeed > 0) {
			const r = (this.feelVelocity * this.jogG) / h.fadeSpeed
			fade = 1 / (1 + r * r)
		}

		let flags = 0
		let torque = 0
		let stiffness = 0 // local restoring stiffness, for the automatic damping
		let land = 0
		let landSlope = 0

		this.engaged = true
		// Energy landscape (the table already holds -dE/dtheta).
		if (h.table.length >= 2 && h.strength > 0) {
			let gain = h.strength * this.guardScale_
			if (bounded && h.warnRange > 0 && h.warnGain !== 0) {
				const d = Math.min(tv - h.minAngle, h.maxAngle - tv)
				if (d < h.warnRange) gain *= 1 + h.warnGain * (1 - d / h.warnRange)
			}
			// On a jog the knob turns the landscape faster by the gain: so much stiffer.
			if (this.maxTableSlope > 0 && this.maxTableSlope * gain * this.jogG > g[Global.MAX_SLOPE])
				gain = g[Global.MAX_SLOPE] / (this.maxTableSlope * this.jogG)
			// The speed fade comes after the stiffness cap. Before it, a steep shape
			// (ratchet) that was already cut down by the cap did not fade until far
			// higher speeds. While the free-wheel coasts the landscape is off: a detent
			// coming back as it slows would catch the knob and stop it dead. The wheel
			// lands on one instead.
			gain *= this.flyW !== 0 ? 0 : fade
			const s = {slope: 0}
			land = gain * this.tableTorque(tv, s)
			landSlope = gain * s.slope
			// Backlash: inside the play the landscape lets go (the teeth are apart), and
			// takes hold again over a ramp at the edge, soft enough to stay under the
			// stiffness cap. The force is the slope of E(theta_e(theta)): E'(theta_e)
			// times dtheta_e/dtheta.
			let engage = 1
			let engageSlope = 0
			if (half > 0) {
				const kmax = g[Global.MAX_SLOPE] * this.guardScale_
				const need = Math.max(BACKLASH_RAMP, Math.abs(land) / kmax)
				const ramp = Math.min(half, need)
				const depth = Math.min(1, half / need) // a play shorter than the ramp only lets go partly
				const x = clamp((Math.abs(theta - this.thetaE) - (half - ramp)) / ramp, 0, 1)
				engage = 1 - depth * (1 - x)
				engageSlope = x > 0 && x < 1 ? depth / ramp : 0
			}
			torque += land * engage
			stiffness += Math.abs(land) * engageSlope
			landSlope *= engage
			if (landSlope < 0) stiffness -= landSlope * this.jogG
			this.engaged = engage > 0.99
		}

		const loose = h.backlash >= LOOSE_PLAY && h.endImpact > 0
		const gap = half - Math.abs(theta - this.thetaE) // to the nearer tooth
		if (loose) {
			if (gap > IMPACT_REARM) this.toothArmed = true
			else if (gap < 1e-4 && this.toothArmed) {
				this.toothArmed = false
				const v = Math.abs(velocity)
				if (v > IMPACT_MIN_SPEED)
					this.pulse((theta > this.thetaE ? -1 : 1) * clamp(h.endImpact * (IMPACT_BASE + IMPACT_PER_SPEED * v), 0, 1), IMPACT_MS, false)
			}
		}

		// Index and the click when it changes.
		if (h.period > 0) {
			const x = tv / h.period
			if (Math.abs(x - this.index_) > 0.5 + INDEX_HYSTERESIS) {
				this.index_ = lround(x)
				// While the free-wheel spins, the detents fade but the clicks stay audible:
				// a run of faint ticks whose pitch falls as the wheel runs down. A speed
				// curve says itself how strong they are at each speed.
				const keep = this.flyW !== 0 && !(h.fadeCurveSpeed > 0) ? FLY_CLICK_KEEP : 0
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
					// The knock of hitting the end: one short push back, there even on a
					// gentle arrival and harder with speed. It fires once per visit: the
					// knob has to come back inside the range before it is armed again, so
					// a knob resting on the edge does not tick with sensor noise.
					if (h.endImpact > 0 && this.wallArmed && this.entrySpeed > IMPACT_MIN_SPEED) {
						const amp =
							h.endImpact * (IMPACT_BASE + IMPACT_PER_SPEED * this.entrySpeed) * (this.flyW !== 0 ? IMPACT_COASTING : 1.0)
						// A drive that brings the knob to this end gets none: the knock would
						// throw it back out, the drive would bring it in again, for ever.
						const driven =
							h.driveSpeed * wall > 0 && h.driveTorque > 0 && this.entrySpeed < Math.abs(h.driveSpeed) + IMPACT_DRIVEN_MARGIN
						if (!driven) this.pulse(-wall * clamp(amp, 0, 1), IMPACT_MS, false)
						this.wallArmed = false
					}
					if (this.entrySpeed <= WALL_SLOW_ENTRY) this.entrySpeed = 0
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
				let d = Math.min(h.endDamping * (1 + this.entrySpeed * 0.2), WALL_DAMP_MAX)
				if (!pushing && !(h.flags & PF.END_SOFT)) d *= WALL_EXIT_DAMPING
				// Fade the damping in over the first degree and ignore velocity below the
				// noise floor: a knob resting on a detent at the wall sits right on this
				// edge, and damping that switches with the sign of noisy velocity keeps it buzzing.
				d *= clamp(Math.abs(pen) / WALL_DAMP_RAMP, 0, 1)
				const wv = velocity > DAMP_DEADBAND ? velocity - DAMP_DEADBAND : velocity < -DAMP_DEADBAND ? velocity + DAMP_DEADBAND : 0
				torque -= d * wv
			}
		}
		if (bounded && theta > h.minAngle + IMPACT_REARM && theta < h.maxAngle - IMPACT_REARM) this.wallArmed = true
		this.wall = wall

		// Velocity dependent terms.
		// Dry friction as a bristle: a spring to an anchor that is dragged along
		// once the spring force reaches the friction level. It depends on position
		// only, so sensor noise in the velocity cannot make it tremble (a
		// sign(velocity) model does).
		// A loose gear has it only where the teeth touch. Leaving them the bristle is slack after `reach`.
		const kf = g[Global.MAX_SLOPE] * this.guardScale_
		const reach = h.coulomb / kf
		const apart = loose && gap > Math.max(reach, BACKLASH_RAMP)
		if (h.coulomb > 0 && !apart) {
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
		if (!apart) torque -= h.viscous * fv
		// Friction assist: give back part of the rotor's own drag in the way the knob
		// turns. It fades in above the velocity noise, so a knob at rest is left alone,
		// and it is never all of it, so a knob let go still comes to a stop by itself.
		// Starting from rest the speed says nothing yet: a knob moved ASSIST_START from
		// where it rested is being turned, and gets the assist at once, for a moment
		// after each step on (so a slow turn is light all along) and not after it
		// turns back.
		if (h.assist > 0 && this.flyW === 0 && h.driveSpeed === 0 && wall === 0) {
			const d = theta - this.assistAnchor
			if (d > ASSIST_START || d < -ASSIST_START) {
				this.assistDir = d > 0 ? 1 : -1
				this.assistAnchor = theta - this.assistDir * ASSIST_START
				this.assistHold = ASSIST_START_HOLD
			} else if (d * this.assistDir < 0) this.assistHold = 0
			else this.assistHold = Math.max(0, this.assistHold - dt)
			const a = Math.min(h.assist, ASSIST_MAX)
			const av = Math.abs(fv)
			const sv = clamp((av - DAMP_DEADBAND) / ASSIST_V0, 0, 1)
			const ss = this.assistHold / ASSIST_START_HOLD
			if (sv >= ss) torque += (fv > 0 ? 1 : -1) * sv * a * this.rotorDrag(av)
			else torque += this.assistDir * ss * a * this.rotorDrag(0)
		} else {
			this.assistAnchor = theta
			this.assistHold = 0
		}
		// Free-wheel. While the hand turns the knob faster than the wheel, the wheel
		// just takes that speed (no torque, so a flick feels light). Otherwise the
		// wheel runs down on its own and pulls the knob along. If the knob falls well
		// behind (a hand holds it, or a wall), the wheel lets go at once.
		if (h.flyEngage > 0 && h.flyCoupling > 0 && wall === 0) {
			const v = fv
			// Only a hand makes the knob clearly faster than the wheel: the motor's own
			// push stops short of that (see FLY_AHEAD), so the wheel cannot wind itself up.
			if (this.wallCooldown > 0) this.wallCooldown -= dt // the rebound off an end must not start the wheel
			if (
				this.wallCooldown <= 0 &&
				Math.abs(v) > Math.abs(this.flyW) + (this.flyW !== 0 ? FLY_RELATCH : 0) &&
				Math.abs(v) > h.flyEngage &&
				(this.flyW === 0 || v * this.flyW > 0)
			) {
				this.flyW = clamp(v, -FLY_MAX_SPEED, FLY_MAX_SPEED)
				this.flyLag = 0
				this.flyLand = 0
			} else if (this.flyW !== 0) {
				const dir = this.flyW > 0 ? 1 : -1
				this.flyW -= (h.flyDecay * this.flyW + dir * FLY_COAST_FRICTION) * dt
				let lag = (this.flyW - v) * dir // how far the knob is behind the wheel
				// The wheel has no weight of its own: when something slows the knob, the
				// wheel slows with it at once. So the motor only ever cancels the rotor's
				// friction (plus a small pull), and a finger laid on the knob stops it the
				// way it stops a light wheel on a good bearing: no fight, no knock when
				// the wheel lets go. Up to `reach` behind, the wheel keeps its own speed
				// (friction that varies around the turn must not eat it); the pull is
				// capped well before that.
				const reach = FLY_REACH + FLY_REACH_PER_SPEED * Math.abs(this.flyW)
				const held = lag > reach
				if (held) {
					this.flyW = v + dir * reach
					lag = reach
				}
				// Run down to the stop speed, the wheel does not stop there but crawls on to
				// the next detent and stops on it: the detents come back with the knob
				// already in the bottom of one. A hand that holds it stops it where it is.
				if (this.flyW * dir < FLY_STOP_SPEED && h.period > 0 && !held && this.flyLand < FLY_LAND_MAX) {
					if (this.flyLand === 0)
						this.flyLandTarget = dir > 0 ? Math.ceil(tv / h.period + 0.05) : Math.floor(tv / h.period - 0.05)
					this.flyLand += dt
					const left = (this.flyLandTarget * h.period - tv) * dir
					if (left <= FLY_LAND_THERE) this.flyLand = FLY_LAND_MAX // there
					else this.flyW = dir * clamp(FLY_LAND_RATE * left, FLY_LAND_MIN_SPEED, FLY_STOP_SPEED)
				}
				if (this.flyLand >= FLY_LAND_MAX || (this.flyLand === 0 && this.flyW * dir < FLY_STOP_SPEED)) {
					this.flyW = 0
					this.flyLag = 0
					this.flyLand = 0
				} else {
					// flyLag learns what the friction guess misses (slowly: a finger is not friction).
					this.flyLag = clamp(this.flyLag + FLY_LEARN * h.flyCoupling * lag * dt, -FLY_LEARN_MAX, FLY_LEARN_MAX)
					const w = Math.abs(this.flyW)
					// With detents to land on it cancels the friction down to the end: a knob
					// that stopped short would be pulled into the nearest one with a jolt.
					let ff =
						(FLY_DRAG_SHARE * this.rotorDrag(w) + this.flyLag) *
						(h.period > 0 ? 1 : clamp((w - FLY_STOP_SPEED) / FLY_FADE_IN, 0, 1))
					ff *= clamp(1 + lag / FLY_AHEAD, 0, 1) // knob ahead of the wheel: stop pushing
					// No braking when the knob is ahead: that is a hand adding speed, and it should feel free.
					torque += dir * (ff + clamp(h.flyCoupling * lag, 0, FLY_PULL))
				}
			}
			// A spinning wheel that runs towards an end slows down ahead of it, like a
			// list that eases to its last item, and arrives at walking pace: the end
			// then only has a small overshoot to bring back.
			if (bounded && this.flyW !== 0) {
				const dir = this.flyW > 0 ? 1 : -1
				const dist = dir > 0 ? h.maxAngle - theta : theta - h.minAngle
				const vmax = Math.sqrt(2 * FLY_END_DECEL * Math.max(dist, 0)) + FLY_END_SPEED
				if (this.flyW * dir > vmax) this.flyW = dir * vmax
				const over = v * dir - vmax
				if (over > 0) torque -= dir * clamp(FLY_END_BRAKE * over, 0, FLY_END_BRAKE_MAX)
			}
		} else {
			this.flyW = 0 // a wall stops the wheel dead
			this.flyLag = 0
			this.flyLand = 0
			if (wall !== 0) this.wallCooldown = FLY_WALL_COOLDOWN
		}
		// Pressing down on the knob works like a finger on a spinning wheel: it brakes.
		const brake = clamp((this.press - PRESS_BRAKE_START) / (1 - PRESS_BRAKE_START), 0, 1)

		// Drive (turntable). Not into an end, but out of one: or a knob left leaning on it would stay there.
		if (h.driveSpeed !== 0 && h.driveTorque > 0 && h.driveSpeed * wall <= 0) {
			const k = h.flyCoupling > 0 ? h.flyCoupling : 0.05
			let target = clamp(h.driveSpeed, -FLY_MAX_SPEED, FLY_MAX_SPEED)
			const dir = target > 0 ? 1 : -1
			// Driven towards an end, it slows down and arrives standing: a drive that
			// kept pushing would fight the wall and tremble on its edge.
			if (bounded) {
				const dist = dir > 0 ? h.maxAngle - theta : theta - h.minAngle
				// Close to the end the speed falls in proportion to the distance (a square
				// root there is infinitely steep, and the loop hunts around it).
				const d = Math.max(dist + DRIVE_END_MARGIN, 0)
				const vmax = Math.min(Math.sqrt(2 * DRIVE_END_DECEL * d), DRIVE_END_GAIN * d)
				if (Math.abs(target) > vmax) {
					target = dir * vmax
					if (vmax === 0) this.driveI = 0
				}
			}
			// The rotor's own drag is cancelled in whichever way the knob is moving, also
			// when a hand scratches it backwards, so the hand feels the clutch torque and
			// little else. At a standstill the cancelling points towards the target, or a
			// weak clutch could not break the platter loose again.
			const s = clamp((fv * dir + DRIVE_V0) / DRIVE_V0, -1, 1) * dir * clamp(Math.abs(target) / DRIVE_V0, 0, 1)
			torque += DRIVE_DRAG_SHARE * this.rotorDrag(Math.abs(fv)) * s * (1 - brake)
			// The speed loop works inside the clutch torque plus a small trim for what the
			// drag model misses: that is all a hand has to overcome to hold or reverse it.
			const limit = (Math.min(h.driveTorque, DRIVE_MAX_TORQUE) + DRIVE_TRIM * this.rotorDrag(Math.abs(target))) * (1 - brake)
			const err = target - fv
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
		// Virtual inertia. A torque against the measured acceleration rang as soon as the
		// mass was a few times the rotor's: the acceleration comes from a filtered velocity,
		// too late, and the knob shook at 30 Hz both while spinning and when left alone.
		// Instead a virtual wheel turns alongside the knob, tied to it by a spring and a
		// damper no stiffer than a detent. Slow motions carry the whole wheel (the same feel
		// as before); fast ones only meet the tie, which is stable for any mass. A wall
		// stops the wheel dead.
		if (h.inertia > 0 && wall === 0) {
			const J = h.inertia
			if (!this.massOn) {
				this.massX = rawAngle
				this.massW = fv
				this.massOn = true
			}
			const k = g[Global.MAX_SLOPE] * MASS_STIFFNESS * this.guardScale_
			const b = clamp(k * g[Global.DELAY_COMP], MASS_DAMPING, WALL_DAMP_MAX)
			// The wheel's own drag relative to the knob: it settles on the tie without the
			// knob having to carry more damping than is stable, and is nothing while they
			// turn together.
			const c = Math.max(0, 2 * MASS_ZETA * Math.sqrt(k * J) - b)
			// Implicit step, stable however light the wheel.
			let w =
				(J * this.massW + dt * (k * (rawAngle - this.massX) + (b + c) * velocity)) /
				(J + dt * (b + c) + dt * dt * k)
			// Across the tie the knob feels the same soft threshold as the other damping, so
			// the velocity noise of a knob at rest is not turned into hiss.
			let rel = velocity - w
			rel = rel > DAMP_DEADBAND ? rel - DAMP_DEADBAND : rel < -DAMP_DEADBAND ? rel + DAMP_DEADBAND : 0
			let f = k * (rawAngle - this.massX - dt * w) + b * rel
			if (Math.abs(f) > MASS_MAX_TORQUE) {
				f = clamp(f, -MASS_MAX_TORQUE, MASS_MAX_TORQUE)
				w = (J * this.massW + dt * (f + c * velocity)) / (J + dt * c)
			}
			this.massW = w
			this.massX += dt * w
			// The tie slips rather than winding up: stretched any further than it can
			// pull, it would later drag the knob all the way back.
			const reach = MASS_MAX_TORQUE / k
			const d = rawAngle - this.massX
			if (d > reach) this.massX = rawAngle - reach
			else if (d < -reach) this.massX = rawAngle + reach
			torque -= f
		} else {
			this.massOn = false
			// A lighter knob (negative inertia) still works from the acceleration; it only takes away.
			if (h.inertia < 0) torque -= clamp(h.inertia * this.accel, -0.5, 0.5)
		}

		// Buzz.
		if (h.buzzAmp > 0 && h.buzzHz > 0) {
			this.buzzPhase += clamp(h.buzzHz, 5, 400) * dt
			this.buzzPhase -= Math.floor(this.buzzPhase)
			let amp = Math.min(h.buzzAmp, 0.5)
			if (h.flags & PF.BUZZ_MOVING) amp *= Math.min(1.0, Math.abs(this.feelVelocity) / BUZZ_FULL_SPEED)
			torque += amp * Math.sin(6.2831853 * this.buzzPhase)
		}

		// Host force: what the host adds on top of the feel. It has to be renewed, so a
		// host that hangs or a cable that is pulled does not leave the knob pushing.
		this.forceTime -= dt
		if (this.forceTime <= 0) this.forceTarget = 0
		this.force += (this.forceTarget - this.force) * Math.min(1.0, dt / FORCE_TF)
		torque += this.force

		// Angle triggers: pulses the host has placed on the dial. Each keeps the cell
		// it is in with a little hysteresis, so resting on a trigger does not chatter.
		for (let i = 0; i < this.triggerList.length; i++) {
			const t = this.triggerList[i]
			const period = (t.period ?? 0) > 0 ? t.period! : 1e6
			const x = theta - t.angle
			if (this.triggerInit) {
				this.triggerK[i] = Math.floor(x / period)
				continue
			}
			const up = Math.floor((x - TRIGGER_HYST) / period)
			const down = Math.floor((x + TRIGGER_HYST) / period)
			const dir = up > this.triggerK[i] ? 1 : down < this.triggerK[i] ? -1 : 0
			if (dir === 0) continue
			this.triggerK[i] = dir > 0 ? up : down
			const flags = t.flags ?? 0
			if ((dir > 0 && flags & TF.CCW_ONLY) || (dir < 0 && flags & TF.CW_ONLY)) continue
			let amp = clamp(t.amplitude, -1, 1)
			if (flags & TF.AGAINST) amp = -dir * Math.abs(amp)
			this.pulse(amp, t.durationMs, !(flags & TF.ONE_SIDED))
			this.triggerByte = ((i << 4) | ((this.triggerByte + 1) & 0x0f)) & 0xff
		}
		this.triggerInit = false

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
		// End latch: a knob that reached an end and bounced back a little (or was left a
		// little short by friction) still reads the end. The latch lets go when the knob
		// is turned away from the end, not by the rebound itself.
		if (bounded && wall !== 0) {
			this.endLatch = wall
			this.endRested = false
			this.endLatchT = 0
		} else if (this.endLatch !== 0) {
			const end = this.endLatch > 0 ? h.maxAngle : h.minAngle
			let range = END_LATCH_RANGE
			if (h.period > 0 && h.table.length >= 2 && h.strength > 0 && !(h.flags & PF.TABLE_SPAN)) range = Math.min(range, 0.4 * h.period)
			if (this.resting_) this.endRested = true
			this.endLatchT += dt
			// Let go when the knob is clearly away from the end, when it is still moving
			// well after the rebound would have died, or when it had come to rest and is
			// turned again. The last two are a hand; the rebound itself does none of them.
			const stillMoving = this.endLatchT > END_LATCH_TIME && !this.resting_ && Math.abs(this.feelVelocity) > REST_VELOCITY
			if (!bounded || Math.abs(end - tv) > range || stillMoving || (this.endRested && !this.resting_)) {
				this.endLatch = 0
				this.restOffset = this.valueAngle - tv // fades out, no jump
				this.resting_ = false
				this.restTime = 0
			}
		}
		const endAngle = this.endLatch > 0 ? h.maxAngle : h.minAngle
		const valueHalf = 0.5 * Math.max(0, VALUE_PLAY - h.backlash)
		this.restTime = Math.abs(this.feelVelocity) < REST_VELOCITY ? this.restTime + dt : 0
		if (!this.resting_ && this.restTime > REST_DELAY) {
			this.resting_ = true
			this.restTv = tv
			this.restValue = this.valueAngle // start from what was last reported and ease to the target
			// Nothing to snap to: keep what was reported (it is within the play of the
			// knob), so coming to rest does not change the value.
			this.restTarget = clamp(this.valueAngle, tv - valueHalf, tv + valueHalf)
			this.restEase = REST_EASE
			this.restBand = REST_BAND
			if (this.endLatch !== 0 && wall === 0) {
				this.restTarget = endAngle
				this.restBand = REST_BAND_MAX
			} else if (h.table.length >= 2 && h.strength > 0 && wall === 0 && !(h.flags & PF.TEXTURE)) {
				// Where the landscape says the knob should be: downhill from where it
				// stopped, the first point where the landscape stops pushing. Without a
				// flat bottom that is the bottom of the valley; with one, the edge where
				// the slope meets it; on the flat itself nothing pushes and the knob
				// stays where it is. Friction leaves the real knob a little short of it,
				// and pushing harder to close the gap would only make it ring, so the
				// value is taken as arrived. Near a detent this holds with a hand on the
				// knob too; further out only where the landscape pushes less than the
				// motor's own friction (a stronger push means a hand is holding it).
				const nearDetent =
					h.period > 0 && !(h.flags & PF.TABLE_SPAN) && Math.abs(tv - this.index_ * h.period) < REST_SNAP * h.period
				let x: number | null = null
				if (nearDetent || Math.abs(land) < REST_DRAG_MARGIN * this.rotorDrag(0) + h.coulomb) x = this.restPoint(tv)
				// A bottom within a sample of the detent is the detent (a ratchet's torque
				// jumps across it, so its zero falls between two samples).
				if (x !== null && nearDetent && Math.abs(x - this.index_ * h.period) < h.period / h.table.length)
					x = this.index_ * h.period
				if (x !== null) {
					if (bounded) x = clamp(x, h.minAngle, h.maxAngle)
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
		} else if (this.endLatch !== 0) {
			this.valueAngle = endAngle // during the rebound
		} else {
			this.restOffset -= this.restOffset * Math.min(1.0, dt / REST_BLEND)
			// Turning: the reported angle follows with VALUE_PLAY of play.
			const to = tv + this.restOffset
			this.valueAngle = clamp(this.valueAngle, to - valueHalf, to + valueHalf)
		}
		if (bounded) this.valueAngle = clamp(this.valueAngle, h.minAngle, h.maxAngle)
		if (Math.abs(this.idleEwma) > IDLE_VELOCITY || Math.abs(velocity) > 1.0) this.idleTime = 0
		else this.idleTime += dt
		// At rest, let the friction bristle relax too so no torque is held for nothing.
		if (g[Global.IDLE_CORRECTION] > 0 && this.idleTime > IDLE_DELAY)
			this.frictionAnchor += (this.theta - this.frictionAnchor) * Math.min(1.0, IDLE_RATE * 4 * dt)
		if (
			g[Global.IDLE_CORRECTION] > 0 &&
			this.idleTime > IDLE_DELAY &&
			wall === 0 &&
			!(h.flags & PF.TEXTURE) &&
			this.engaged &&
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
		// What the hand is doing, without a torque sensor: whatever the motion needs
		// beyond the motor's command and the rotor's own drag must come from the hand.
		// Best while the knob turns steadily (turntable, free-wheel); during fast
		// changes it is only rough.
		{
			const fvel = this.feelVelocity
			const drag = clamp(fvel / HAND_V0, -1, 1) * (g[Global.ROTOR_DRAG] + g[Global.ROTOR_DRAG_SPEED] * Math.abs(fvel))
			let est = g[Global.ROTOR_INERTIA] * this.accel - this.lastOut + drag
			if (Math.abs(fvel) < HAND_V0) {
				// At rest static friction can hide up to the rotor drag either way.
				const hd = g[Global.ROTOR_DRAG]
				est = -this.lastOut
				est = est > hd ? est - hd : est < -hd ? est + hd : 0
			}
			this.hand_ += (est - this.hand_) * (dt / (HAND_TF + dt))
		}
		let out = clamp(torque, -1, 1) * g[Global.TORQUE_LIMIT]
		// Power guard: when the torque opposes the motion, leave room for the back-EMF
		// (braking a spinning motor adds it to the drive voltage: a current spike).
		if (out * velocity < 0) {
			const room = Math.max(BRAKE_MIN_TORQUE, g[Global.TORQUE_LIMIT] - g[Global.BRAKE_DERATE] * Math.abs(velocity))
			out = clamp(out, -room, room)
		}
		// Supply budget (Global.SUPPLY_RMS): the mean square of the current the torque asks for,
		// and the output scaled by budget / rms while that is over it (so a steady push
		// settles at the budget exactly).
		{
			const i = out - g[Global.ROTOR_DRAG_SPEED] * velocity
			this.supplyMs += (i * i - this.supplyMs) * Math.min(1, dt / SUPPLY_TAU)
			const b = g[Global.SUPPLY_RMS]
			if (b > 0 && this.supplyMs > b * b) {
				out *= b / Math.sqrt(this.supplyMs)
				if (this.supplyMs > 1.2 * b * b) this.flags_ |= SF.SUPPLY
			}
		}
		this.lastOut = out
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
	/**
	 * Estimated torque from the hand, signed like the motor torque (a finger braking
	 * a knob that turns in + reads negative). Output units, i.e. after torque_limit.
	 */
	get hand(): number {
		return this.hand_
	}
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
