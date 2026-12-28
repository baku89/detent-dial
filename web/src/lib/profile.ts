// User-facing profile and its conversion to the wire format.
// Copyright 2026 Baku Hashimoto. MIT.

import {FADE_CURVE_POINTS, MAX_TABLE, PF, type RGB, type WireProfile} from './protocol'

/** Energy over one period (or over the whole range with `tableSpan`), phase 0..1. */
export type EnergyInput = ((phase: number) => number) | ArrayLike<number>

export interface Profile {
	/** min/max are walls. */
	bounded: boolean
	/** Overscroll style ends instead of hard walls. */
	softEnds: boolean
	/** The landscape maps [minAngle, maxAngle] instead of repeating every period. */
	tableSpan: boolean
	/** Angle assigned to the current pose. NaN keeps the current angle. */
	initialAngle: number
	/** rad. Detent pitch: landscape period, index grid, click grid. 0 = none. */
	period: number
	/**
	 * Detent strength. With an energy input and `normalize` (default) this is
	 * the peak torque ratio of the landscape.
	 */
	strength: number
	/** ratio per rad/s */
	viscous: number
	/** ratio */
	coulomb: number
	/** ratio per rad/s^2 */
	inertia: number
	/** rad */
	backlash: number
	/** ratio. Pulse when the index changes. */
	clickAmp: number
	clickMs: number
	minAngle: number
	maxAngle: number
	/** ratio per rad */
	endStiffness: number
	/** ratio per rad/s */
	endDamping: number
	/** ratio per rad/s of entry speed */
	endImpact: number
	/** rad past the wall where the wall starts to slip. 0 = never. */
	clutchAngle: number
	/** rad before an end where detents get heavier */
	warnRange: number
	/** strength multiplier - 1 at the wall */
	warnGain: number
	/** ratio. Click the knob plays itself when it is pressed. 0 (the default) = none. */
	pressClickAmp: number
	/** ms, total length of the press click. This and the fields below need protocol 13. */
	pressClickMs: number
	/** ratio. Click when the knob is let go. 0 = none. */
	releaseClickAmp: number
	releaseClickMs: number
	/** The press and release clicks are one push instead of a push and pull. */
	pressOneSided: boolean
	/**
	 * Free-wheel for inertial scrolling, like a free-spinning mouse wheel: a
	 * flick faster than this (rad/s) is remembered as the wheel speed, and the
	 * motor keeps the knob turning while it runs down. It lets go when the knob
	 * is held back or meets a wall. 0 = off. Needs protocol 4.
	 */
	flyEngage: number
	/** ratio per rad/s: how hard the wheel pulls the knob along */
	flyCoupling: number
	/** 1/s, how fast the wheel loses speed on its own */
	flyDecay: number
	/** rad/s. Detents and clicks fade out as the knob spins faster (half strength at this speed). 0 = never */
	fadeSpeed: number
	/** ratio, capped at 0.5. Steady vibration */
	buzzAmp: number
	/** Hz, 5..400 */
	buzzHz: number
	/** The buzz only sounds while the knob turns: a texture (full strength at 5 rad/s) */
	buzzMoving: boolean
	/**
	 * The landscape is a texture (rough): a knob left on it stays where it is. No
	 * rest target downhill and no idle correction. Firmware older than this flag
	 * ignores it.
	 */
	texture: boolean
	/**
	 * Drive (turntable): the motor turns the knob at this speed (rad/s, signed)
	 * through a slipping clutch. A hand can hold it or scratch it, a press brakes
	 * it, and it spins back up when let go. 0 = off. Needs protocol 5.
	 */
	driveSpeed: number
	/** ratio, capped at 0.4. The most the clutch transmits (how hard it pulls) */
	driveTorque: number
	/**
	 * Jog: turned slowly the value follows the knob one to one (a detent per frame,
	 * say); spun faster it covers up to this many times more per turn, like pointer
	 * acceleration. Detents, index, clicks and triggers sit on the value, so with a
	 * `fadeSpeed` slow turns meet every detent and fast ones glide. A value read at
	 * the same knob angle is not the same after a fast turn. `initialAngle` sets the
	 * value (to follow a playhead moved elsewhere). <= 1 = off. Unbounded only. Needs protocol 9.
	 */
	jogGain: number
	/** rad/s of the knob where the jog gain is halfway up */
	jogSpeed: number
	/**
	 * Friction assist: the motor gives back this share of the rotor's own measured drag
	 * in the way the knob turns, so it turns lighter than the bare motor. 0..1, used up
	 * to 0.9, so a knob let go still stops. Needs protocol 9.
	 */
	assist: number
	/**
	 * Speed curve: the strength of the detents and clicks at evenly spaced knob speeds
	 * from 0 to `fadeCurveSpeed` (0..1 each, resampled to 32 points, linear in between,
	 * the last one held beyond). `sampleSpeedBezier` makes one from a Bezier. The speed is the knob's, smoothed over about 80 ms, also on a
	 * jog. Used instead of `fadeSpeed` when `fadeCurveSpeed` > 0. Needs protocol 10.
	 */
	fadeCurve: number[] | null
	/** rad/s of the knob at the last point of `fadeCurve`. 0 = no curve */
	fadeCurveSpeed: number
	/** Echoed in every State. */
	profileId: number
	/**
	 * Body color: the knob's LEDs take it when the profile is set (and keep it after
	 * power off, with the rest of the feel). An `[r, g, b]` triple (0..255) or a CSS
	 * hex string (`#rgb`, `#rrggbb`). null leaves the LEDs as they are. Needs protocol 8.
	 */
	color: RGB | string | null
	/**
	 * Where a host draws the scale (detent marks, range): a profile angle θ is drawn
	 * at θ + markOffset, clockwise from the top (rad). Not sent to the knob. NaN lets
	 * the host choose (the demo centers a bounded range at the top, else 0 is up).
	 */
	markOffset: number

	/** Energy landscape E(phase). Minima are detents; put one at phase 0. */
	energy?: EnergyInput
	/**
	 * dE/dphase of `energy`. The torque table is then sampled from it instead of
	 * differencing the energy samples, so it is exact at every sample. A function
	 * from shapeEnergy() carries its own (`.slope`) and needs none here.
	 */
	energySlope?: (phase: number) => number
	/** Torque samples (ratio, -1..1 before strength) given directly instead of `energy`. */
	torque?: ArrayLike<number>
	/** Samples in the table when `energy` is a function. Default 64 (256 with tableSpan). */
	tableLength?: number
	/** Scale the landscape so its peak torque equals `strength`. Default true. */
	normalize?: boolean
}

export const defaultProfile: Profile = {
	bounded: false,
	softEnds: false,
	tableSpan: false,
	initialAngle: NaN,
	period: 0,
	strength: 0,
	viscous: 0,
	coulomb: 0,
	inertia: 0,
	backlash: 0,
	clickAmp: 0,
	clickMs: 4,
	minAngle: 0,
	maxAngle: 0,
	endStiffness: 12,
	endDamping: 0.05,
	endImpact: 0.35,
	clutchAngle: 0,
	warnRange: 0,
	warnGain: 0,
	pressClickAmp: 0,
	pressClickMs: 6,
	releaseClickAmp: 0,
	releaseClickMs: 6,
	pressOneSided: false,
	flyEngage: 0,
	flyCoupling: 0,
	flyDecay: 0,
	fadeSpeed: 0,
	buzzAmp: 0,
	buzzHz: 0,
	buzzMoving: false,
	texture: false,
	driveSpeed: 0,
	driveTorque: 0,
	jogGain: 0,
	jogSpeed: 0,
	assist: 0,
	fadeCurve: null,
	fadeCurveSpeed: 0,
	profileId: 0,
	color: null,
	markOffset: NaN,
}

/** An `[r, g, b]` triple from a color given as a triple or a CSS hex string; null if it is neither. */
export function parseColor(c: RGB | string | null | undefined): RGB | null {
	if (Array.isArray(c)) return c.map(v => Math.max(0, Math.min(255, Math.round(v) || 0))) as RGB
	if (typeof c !== 'string') return null
	let h = c.trim().replace(/^#/, '')
	if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, ch => ch + ch)
	if (!/^[0-9a-f]{6}/i.test(h)) return null
	return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/**
 * Where to draw the scale when a profile leaves it to the host (markOffset NaN): a
 * bounded range that fits in a turn is centered at the top, otherwise 0 is up.
 */
export function autoMarkOffset(p: Pick<Profile, 'bounded' | 'minAngle' | 'maxAngle'>): number {
	const sweep = p.maxAngle - p.minAngle
	return p.bounded && sweep <= Math.PI * 1.9 ? -(p.minAngle + p.maxAngle) / 2 : 0
}

/** The rotation to draw a profile's scale with: its markOffset, or autoMarkOffset. */
export function markOffsetOf(p: Pick<Profile, 'bounded' | 'minAngle' | 'maxAngle' | 'markOffset'>): number {
	return Number.isFinite(p.markOffset) ? p.markOffset : autoMarkOffset(p)
}

/** CSS hex string of a color, e.g. `#203040`. */
export function colorHex(c: RGB): string {
	return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')
}

export function makeProfile(p: Partial<Profile> = {}): Profile {
	return {...defaultProfile, ...p}
}

/** Sample an energy input at n phases (i / n, or i / (n - 1) when spanning a range). */
export function sampleEnergy(energy: EnergyInput, n: number, span: boolean): Float64Array {
	const out = new Float64Array(n)
	const denom = span ? n - 1 : n
	if (typeof energy === 'function') {
		for (let i = 0; i < n; i++) out[i] = energy(i / denom)
		return out
	}
	const m = energy.length
	if (m === n) {
		for (let i = 0; i < n; i++) out[i] = energy[i]
		return out
	}
	// Resample linearly (periodic, or clamped for a span).
	for (let i = 0; i < n; i++) {
		const u = span ? (i / denom) * (m - 1) : (i / denom) * m
		const i0 = Math.floor(u)
		const f = u - i0
		const a = energy[span ? Math.min(i0, m - 1) : i0 % m]
		const b = energy[span ? Math.min(i0 + 1, m - 1) : (i0 + 1) % m]
		out[i] = a + (b - a) * f
	}
	return out
}

/**
 * tau = -dE/dtheta at each sample. `length` is the angle covered by the
 * samples: one period, or max - min for a span.
 */
export function energyToTorque(e: ArrayLike<number>, length: number, span: boolean): Float64Array {
	const n = e.length
	const out = new Float64Array(n)
	if (n < 2 || !(length > 0)) return out
	const step = span ? length / (n - 1) : length / n
	for (let i = 0; i < n; i++) {
		if (span) {
			const a = Math.max(0, i - 1)
			const b = Math.min(n - 1, i + 1)
			out[i] = -(e[b] - e[a]) / ((b - a) * step)
		} else {
			out[i] = -(e[(i + 1) % n] - e[(i - 1 + n) % n]) / (2 * step)
		}
	}
	return out
}

/** Integrate a torque table back into energy samples (for plotting). */
export function torqueToEnergy(t: ArrayLike<number>, length: number, span: boolean): Float64Array {
	const n = t.length
	const out = new Float64Array(n)
	if (n < 2) return out
	const step = span ? length / (n - 1) : length / n
	for (let i = 1; i < n; i++) out[i] = out[i - 1] - 0.5 * (t[i] + t[i - 1]) * step
	return out
}

/** Build the wire profile: differentiate the energy, quantize, fold the scale into strength. */
export function toWire(p: Profile): WireProfile {
	const span = p.tableSpan
	let flags = 0
	if (p.bounded) flags |= PF.BOUNDED
	if (p.softEnds) flags |= PF.END_SOFT
	if (span) flags |= PF.TABLE_SPAN
	if (p.buzzMoving) flags |= PF.BUZZ_MOVING
	if (p.texture) flags |= PF.TEXTURE
	if (p.pressOneSided) flags |= PF.PRESS_ONE_SIDED
	const color = parseColor(p.color)
	if (color) flags |= PF.COLOR

	let strength = p.strength
	let table = new Int8Array(0)
	const length = span ? p.maxAngle - p.minAngle : p.period
	let torque: Float64Array | null = null

	if (p.torque && p.torque.length >= 2) {
		torque = Float64Array.from(p.torque as ArrayLike<number>)
	} else if (p.energy && length > 0) {
		const n = Math.max(
			2,
			Math.min(
				MAX_TABLE,
				typeof p.energy === 'function' ? (p.tableLength ?? (span ? 256 : 64)) : (p.tableLength ?? p.energy.length)
			)
		)
		const slope = p.energySlope ?? (p.energy as {slope?: (phase: number) => number}).slope
		if (typeof slope === 'function') {
			// tau = -dE/dtheta = -(dE/dphase) / length, at the same phases as the energy samples.
			const denom = span ? n - 1 : n
			torque = new Float64Array(n)
			for (let i = 0; i < n; i++) torque[i] = -slope(i / denom) / length
		} else torque = energyToTorque(sampleEnergy(p.energy, n, span), length, span)
	}

	if (torque) {
		if (torque.length > MAX_TABLE) throw new Error(`table too long: ${torque.length}`)
		let peak = 0
		for (const t of torque) peak = Math.max(peak, Math.abs(t))
		if (peak > 0) {
			table = new Int8Array(torque.length)
			for (let i = 0; i < torque.length; i++) table[i] = Math.round((torque[i] / peak) * 127)
			// Energy input: peak torque = strength when normalizing, else strength * dE/dtheta.
			// Torque input: samples are ratios, so the peak is folded back in.
			const normalize = p.torque ? false : (p.normalize ?? true)
			if (!normalize) strength = p.strength * peak
		}
	}

	return {
		flags,
		initialAngle: p.initialAngle,
		period: p.period,
		strength,
		viscous: p.viscous,
		coulomb: p.coulomb,
		inertia: p.inertia,
		backlash: p.backlash,
		clickAmp: p.clickAmp,
		clickMs: p.clickMs,
		minAngle: p.minAngle,
		maxAngle: p.maxAngle,
		endStiffness: p.endStiffness,
		endDamping: p.endDamping,
		endImpact: p.endImpact,
		clutchAngle: p.clutchAngle,
		warnRange: p.warnRange,
		warnGain: p.warnGain,
		pressClickAmp: p.pressClickAmp,
		pressClickMs: p.pressClickMs,
		releaseClickAmp: p.releaseClickAmp,
		releaseClickMs: p.releaseClickMs,
		profileId: p.profileId,
		flyEngage: p.flyEngage,
		flyCoupling: p.flyCoupling,
		flyDecay: p.flyDecay,
		fadeSpeed: p.fadeSpeed,
		buzzAmp: p.buzzAmp,
		buzzHz: p.buzzHz,
		driveSpeed: p.driveSpeed,
		driveTorque: p.driveTorque,
		jogGain: p.jogGain,
		jogSpeed: p.jogSpeed,
		assist: p.assist,
		fadeCurveSpeed: p.fadeCurve && p.fadeCurve.length ? p.fadeCurveSpeed : 0,
		fadeCurve: curvePoints(p.fadeCurve),
		color: color ?? [0, 0, 0],
		table,
	}
}

/**
 * The speed curve as sent: FADE_CURVE_POINTS bytes (0..255), resampled from however
 * many points were given (none: all 255).
 */
export function curvePoints(curve: number[] | null | undefined): number[] {
	const out: number[] = []
	for (let i = 0; i < FADE_CURVE_POINTS; i++) {
		let g = 1
		if (curve && curve.length === 1) g = curve[0]
		else if (curve && curve.length > 1) {
			const x = (i / (FADE_CURVE_POINTS - 1)) * (curve.length - 1)
			const j = Math.min(curve.length - 2, Math.floor(x))
			g = curve[j] + (curve[j + 1] - curve[j]) * (x - j)
		}
		out.push(Math.round(Math.max(0, Math.min(1, g)) * 255))
	}
	return out
}
