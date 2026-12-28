// Parameter bindings: describe what the knob controls, get a profile and the
// mapping between State and a value.
// Copyright 2026 Baku Hashimoto. MIT.

import {makeProfile, type EnergyInput, type Profile} from './profile'
import type {State} from './protocol'
import {shapeEnergy} from './shapes'

/**
 * Call `listener` with the binding's value whenever it changes (and once for the
 * first state). Discrete values come from the index and continuous ones from the
 * rest-held angle, so a knob nobody touches emits nothing. Returns the unsubscribe.
 */
export function watchValue<T>(
	dial: {on(type: 'state', fn: (s: State) => void): () => void},
	binding: Binding<T>,
	listener: (value: T, state: State) => void
): () => void {
	let has = false
	let last: T
	return dial.on('state', s => {
		const v = binding.toValue(s)
		if (has && Object.is(v, last)) return
		has = true
		last = v
		listener(v, s)
	})
}

export interface Binding<T> {
	profile: Profile
	/** Value for a device state. */
	toValue(state: Pick<State, 'angle' | 'index'>): T
	/** Angle that represents a value (use as profile.initialAngle). */
	fromValue(value: T): number
}

export type Ends = 'hard' | 'soft'

interface Common {
	/** Overrides applied last to the generated profile. */
	feel?: Partial<Profile>
	/** Landscape for the detents. Default: sine. */
	energy?: EnergyInput
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/** Decimal places needed to write a number (0.25 -> 2, 1e-3 -> 3, 5 -> 0). */
function decimals(v: number): number {
	if (!Number.isFinite(v)) return 0
	for (let d = 0; d <= 12; d++) if (Math.abs(v - Number(v.toFixed(d))) < 1e-12 * Math.max(1, Math.abs(v))) return d
	return 12
}
/** Round to a number of decimal places, giving the closest double to the decimal (0.3, not 0.30000000000000004). */
const round = (v: number, places: number) => Number(v.toFixed(clamp(places, 0, 12)))
/** Places for a continuous value over `range`: about four significant digits of the range. */
const placesFor = (range: number) => clamp(Math.ceil(-Math.log10(Math.abs(range) || 1)) + 4, 0, 12)

/**
 * Play given to values read from the angle (no detents), rad: the angle noise stays
 * inside it, so the value only changes when the knob is really turned, with a hand on
 * it too. Firmware from protocol 11 on has the same play built in (the engine's
 * VALUE_PLAY) and counts this one towards it; older firmware gets it from here.
 */
const SMOOTH_PLAY = 0.008

function ends(kind: Ends): Partial<Profile> {
	return kind === 'soft'
		? {softEnds: true, endStiffness: 3, endDamping: 0.06, endImpact: 0, clutchAngle: 0}
		: {softEnds: false, endStiffness: 20, endDamping: 0.1, endImpact: 0.35}
}

function finish<T>(profile: Profile, b: Omit<Binding<T>, 'profile'>, value: T | undefined, feel?: Partial<Profile>): Binding<T> {
	const p = {...profile, ...feel}
	if (value !== undefined) p.initialAngle = b.fromValue(value)
	return {profile: p, ...b}
}

export interface NumberOptions extends Common {
	min: number
	max: number
	/** Value increment. With `detents` each step is a detent. */
	step?: number
	/** Default: true when `step` is given. */
	detents?: boolean
	ends?: Ends
	/** Total rotation from min to max, rad. Default: steps * anglePerStep, or 270 deg. */
	sweep?: number
	/** rad per step when `sweep` is not given. Default chosen from the step count. */
	anglePerStep?: number
	value?: number
	strength?: number
}

/** A number between min and max, continuous or stepped. */
export function number(o: NumberOptions): Binding<number> {
	const range = o.max - o.min
	const steps = o.step ? Math.max(1, Math.round(range / o.step)) : 0
	const detents = o.detents ?? steps > 0
	const perStep = o.anglePerStep ?? clamp((1.5 * Math.PI) / Math.max(1, steps), 0.05, 0.6)
	const sweep = o.sweep ?? (steps ? steps * perStep : 1.5 * Math.PI)
	const period = steps ? sweep / steps : 0
	const stepSize = steps ? range / steps : 0
	const places = steps
		? Math.max(decimals(o.step!), decimals(o.min), decimals(stepSize) < 12 ? decimals(stepSize) : 0)
		: placesFor(range)
	const profile = makeProfile({
		bounded: true,
		minAngle: 0,
		maxAngle: sweep,
		period,
		strength: detents ? (o.strength ?? 0.5) : 0,
		energy: detents ? (o.energy ?? shapeEnergy('sine')) : undefined,
		clickAmp: detents && period < 0.12 ? 0.25 : 0,
		viscous: detents ? 0.005 : 0.01,
		backlash: steps ? 0 : SMOOTH_PLAY,
		...ends(o.ends ?? 'hard'),
	})
	return finish(
		profile,
		{
			toValue(s) {
				// Stepped: from the index, never the angle, and written with the step's
				// decimals so the values are clean (0.3, not 0.30000000000000004).
				if (steps) return clamp(round(o.min + clamp(s.index, 0, steps) * stepSize, places), o.min, o.max)
				return round(o.min + clamp(s.angle / sweep, 0, 1) * range, places)
			},
			fromValue: v => clamp((v - o.min) / range, 0, 1) * sweep,
		},
		o.value,
		o.feel
	)
}

/** An integer between min and max with one detent per value. */
export function integer(o: Omit<NumberOptions, 'step'>): Binding<number> {
	const b = number({...o, step: 1})
	return {...b, toValue: s => Math.round(b.toValue(s))}
}

export interface LogNumberOptions extends Common {
	min: number
	max: number
	ends?: Ends
	sweep?: number
	value?: number
}

/** A positive number on a logarithmic scale (frequency, zoom, time). */
export function logNumber(o: LogNumberOptions): Binding<number> {
	if (!(o.min > 0 && o.max > o.min)) throw new Error('logNumber needs 0 < min < max')
	const sweep = o.sweep ?? 1.5 * Math.PI
	const ratio = Math.log(o.max / o.min)
	const profile = makeProfile({
		bounded: true,
		minAngle: 0,
		maxAngle: sweep,
		viscous: 0.01,
		backlash: SMOOTH_PLAY,
		...ends(o.ends ?? 'hard'),
	})
	return finish(
		profile,
		{
			// Four significant digits: finer than the knob resolves, and steady at rest.
			toValue: s => clamp(Number((o.min * Math.exp(clamp(s.angle / sweep, 0, 1) * ratio)).toPrecision(4)), o.min, o.max),
			fromValue: v => clamp(Math.log(clamp(v, o.min, o.max) / o.min) / ratio, 0, 1) * sweep,
		},
		o.value,
		o.feel
	)
}

export interface EnumOptions<T> extends Common {
	options: readonly T[]
	/** rad between options. Default 0.5 (about 29 deg). */
	anglePerOption?: number
	value?: T
	strength?: number
}

/** One of N options, a detent each, walls at both ends. */
export function enumeration<T>(o: EnumOptions<T>): Binding<T> {
	const n = o.options.length
	if (n < 1) throw new Error('enumeration needs at least one option')
	const a = o.anglePerOption ?? 0.5
	const profile = makeProfile({
		bounded: true,
		minAngle: 0,
		maxAngle: (n - 1) * a,
		period: a,
		strength: o.strength ?? 0.7,
		energy: o.energy ?? shapeEnergy('sine'),
		viscous: 0.005,
		...ends('hard'),
	})
	return finish(
		profile,
		{
			toValue: s => o.options[clamp(s.index, 0, n - 1)],
			fromValue: v => Math.max(0, o.options.indexOf(v)) * a,
		},
		o.value,
		o.feel
	)
}

export interface BooleanOptions extends Common {
	/** rad between off and on. Default 0.6. */
	throw?: number
	value?: boolean
	strength?: number
}

/** A toggle switch: two stable positions with a firm snap between. */
export function boolean(o: BooleanOptions = {}): Binding<boolean> {
	const a = o.throw ?? 0.6
	const profile = makeProfile({
		bounded: true,
		minAngle: 0,
		maxAngle: a,
		period: a,
		strength: o.strength ?? 0.9,
		energy: o.energy ?? shapeEnergy('hooke', {tip: 0.5}),
		clickAmp: 0.4,
		clickMs: 6,
		viscous: 0.004,
		...ends('hard'),
	})
	return finish(
		profile,
		{
			toValue: s => s.index >= 1,
			fromValue: v => (v ? a : 0),
		},
		o.value,
		o.feel
	)
}

export interface EndlessOptions extends Common {
	/** Detents per revolution. 0 = smooth. */
	detentsPerRev?: number
	/** The value moves smoothly between the detents, which are only felt. Default: it steps with them. */
	continuous?: boolean
	value?: number
	strength?: number
}

/** Unbounded rotation. The value is the angle in radians. */
export function endless(o: EndlessOptions = {}): Binding<number> {
	const n = o.detentsPerRev ?? 0
	const period = n > 0 ? (2 * Math.PI) / n : 0
	const profile = makeProfile({
		bounded: false,
		period,
		strength: n > 0 ? (o.strength ?? 0.5) : 0,
		energy: n > 0 ? (o.energy ?? shapeEnergy('sine')) : undefined,
		clickAmp: n > 0 && period < 0.12 ? 0.25 : 0,
		viscous: n > 0 ? 0.004 : 0.012,
		backlash: n > 0 ? 0 : SMOOTH_PLAY,
	})
	return finish(
		profile,
		{
			// With detents: from the index (index * 2 pi / n). Smooth or continuous: the rest-held angle.
			toValue: s => (n > 0 && !o.continuous ? (s.index * 2 * Math.PI) / n : round(s.angle, 4)),
			fromValue: v => v,
		},
		o.value,
		o.feel
	)
}

export interface ReturnToCenterOptions extends Common {
	/** rad to either side. Default 0.8. */
	range?: number
	/** Peak torque ratio at the ends. Default 0.8. */
	strength?: number
}

/** Jog/shuttle: springs back to the center. The value is -1..1. */
export function returnToCenter(o: ReturnToCenterOptions = {}): Binding<number> {
	const range = o.range ?? 0.8
	const profile = makeProfile({
		bounded: true,
		tableSpan: true,
		minAngle: -range,
		maxAngle: range,
		initialAngle: 0,
		strength: o.strength ?? 0.8,
		energy: o.energy ?? ((p: number) => (2 * p - 1) ** 2),
		tableLength: 65,
		viscous: 0.02,
		...ends('hard'),
	})
	return finish(
		profile,
		{
			toValue: s => round(clamp(s.angle / range, -1, 1), 3),
			fromValue: v => clamp(v, -1, 1) * range,
		},
		undefined,
		o.feel
	)
}

export interface MagneticOptions extends Common {
	min: number
	max: number
	/** Values that attract the knob. */
	positions: readonly number[]
	/** Reach of each magnet, in value units. Default: 4% of the range. */
	width?: number
	ends?: Ends
	sweep?: number
	value?: number
	strength?: number
}

/** A continuous number with snaps at arbitrary values. */
export function magnetic(o: MagneticOptions): Binding<number> {
	const range = o.max - o.min
	const sweep = o.sweep ?? 1.5 * Math.PI
	const width = o.width ?? range * 0.04
	const energy = (p: number) => {
		const v = o.min + p * range
		let e = 0
		for (const pos of o.positions) e -= Math.exp(-(((v - pos) / width) ** 2))
		return e
	}
	const profile = makeProfile({
		bounded: true,
		tableSpan: true,
		minAngle: 0,
		maxAngle: sweep,
		strength: o.strength ?? 0.6,
		energy: o.energy ?? energy,
		tableLength: 256,
		viscous: 0.01,
		...ends(o.ends ?? 'hard'),
	})
	return finish(
		profile,
		{
			toValue(s) {
				const v = o.min + clamp(s.angle / sweep, 0, 1) * range
				// Report the magnet's exact value while resting in it.
				for (const pos of o.positions) if (Math.abs(v - pos) < width * 0.25) return pos
				return round(v, placesFor(range))
			},
			fromValue: v => clamp((v - o.min) / range, 0, 1) * sweep,
		},
		o.value,
		o.feel
	)
}
