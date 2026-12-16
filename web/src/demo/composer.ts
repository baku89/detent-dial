// Composer: the demo's single source of truth. Parameter type + options +
// detent shape + feel sliders -> a binding (profile and value mapping).
// Copyright 2026 Baku Hashimoto. MIT.

import type {ToyId} from './toys'
import {autoMarkOffset, makeProfile, MAX_TABLE, sampleSpeedBezier, params, shapeEnergy, shapeValues, well, type Binding, type Profile, type ShapeName, type ShapeValues, type SpeedBezier, type State} from '../lib'

export type ParamType =
	| 'number'
	| 'integer'
	| 'enum'
	| 'boolean'
	| 'endless'
	| 'center'
	| 'log'
	| 'magnetic'
	| 'span'

export const typeLabels: Record<ParamType, string> = {
	number: 'Number',
	integer: 'Integer',
	enum: 'Options (enum)',
	boolean: 'Toggle (boolean)',
	endless: 'Endless angle',
	center: 'Return to center',
	log: 'Log-scale number',
	magnetic: 'Number with magnetic snaps',
	span: 'Landscape over a range',
}

/**
 * Energy over a whole bounded range, phase 0..1 from min to max. `start` is
 * where the knob is placed when the feel is selected. `notch` is the half width
 * of the center notch as a share of the range.
 */
export const spanCurves: Record<string, {label: string; start: number; energy: (p: number, notch: number) => number}> = {
	bowl: {label: 'Bowl (rests in the middle)', start: 0.5, energy: p => (2 * p - 1) ** 2},
	hill: {label: 'Hill (falls off the middle)', start: 0.5, energy: p => -Math.cos(2 * Math.PI * p)},
	bistable: {label: 'Two wells', start: 0.2, energy: p => ((2 * p - 1) ** 2 - 0.36) ** 2},
	tristable: {label: 'Three wells', start: 0.5, energy: p => Math.cos(6 * Math.PI * p)},
	spring: {label: 'Wind-up spring (constant pull back)', start: 0, energy: p => p},
	progressive: {label: 'Detents that grow denser and heavier', start: 0, energy: p => -Math.cos(2 * Math.PI * 10 * (0.35 * p + 0.65 * p * p)) * (0.35 + 0.65 * p)},
	// Level everywhere, one narrow well at the center, no rim: free turning that drops into the middle.
	// The well's stiffness is strength * pi / half width (rad): 0.3 over 14 degrees is 7.7, under the cap of 8.
	centerNotch: {label: 'One notch in the middle', start: 0.5, energy: (p, notch) => well(p - 0.5, notch)},
	repel: {label: 'Magnet that repels in the middle', start: 0.25, energy: p => Math.exp(-(((p - 0.5) / 0.09) ** 2))},
}

export type Opts = Record<string, number | string | boolean>

export const typeIcons: Record<ParamType, string> = {
	number: 'mdi:numeric',
	integer: 'mdi:counter',
	enum: 'mdi:format-list-bulleted',
	boolean: 'mdi:toggle-switch-outline',
	endless: 'mdi:rotate-360',
	center: 'mdi:arrow-collapse-horizontal',
	log: 'mdi:chart-bell-curve-cumulative',
	magnetic: 'mdi:magnet',
	span: 'mdi:chart-areaspline',
}

/** One option of a parameter type. Angles are in degrees in the UI. */
export interface Field {
	key: string
	label: string
	kind: 'num' | 'text' | 'check' | 'select' | 'dropdown'
	labels?: string[]
	options?: string[]
	icons?: string[]
	min?: number
	max?: number
	step?: number
	precision?: number
	prefix?: string
	suffix?: string
	hint?: string
}

const sweep: Field = {
	key: 'sweep',
	label: 'Sweep',
	kind: 'num',
	min: 1,
	max: 3600,
	step: 5,
	precision: 0,
	suffix: '°',
	hint: 'Knob travel from min to max',
}
const ends: Field = {
	key: 'ends',
	label: 'Ends',
	kind: 'select',
	options: ['hard', 'soft'],
	icons: ['mdi:wall', 'mdi:arrow-expand-horizontal'],
	hint: 'Hard: a wall. Soft: overscroll that springs back',
}
const min: Field = {key: 'min', label: 'Min', kind: 'num', precision: 3}
const max: Field = {key: 'max', label: 'Max', kind: 'num', precision: 3}

export const typeFields: Record<ParamType, Field[]> = {
	number: [
		min,
		max,
		{key: 'step', label: 'Step', kind: 'num', min: 0, precision: 4, hint: '0 = smooth, no steps'},
		{key: 'detents', label: 'Detent per step', kind: 'check'},
		{key: 'places', label: 'Decimals', kind: 'num', min: -1, max: 6, step: 1, precision: 0, hint: 'Digits shown after the point. -1 = automatic'},
		{key: 'unit', label: 'Unit', kind: 'text', hint: 'Shown after the value'},
		sweep,
		ends,
	],
	integer: [{...min, step: 1, precision: 0}, {...max, step: 1, precision: 0}, sweep, ends],
	enum: [
		{key: 'labels', label: 'Options', kind: 'text', hint: 'Comma separated'},
		{key: 'pitch', label: 'Pitch', kind: 'num', min: 2, max: 180, step: 1, precision: 1, suffix: '°', hint: 'Angle between two options'},
	],
	boolean: [{key: 'throw', label: 'Throw', kind: 'num', min: 5, max: 180, step: 1, precision: 1, suffix: '°', hint: 'Angle between off and on'}],
	endless: [
		{key: 'detentsPerRev', label: 'Detents', kind: 'num', min: 0, max: 360, step: 1, precision: 0, suffix: ' /turn', hint: '0 = no detents'},
		{
			key: 'readout',
			label: 'Readout',
			kind: 'dropdown',
			options: ['angle', 'wrapped', 'value', 'timecode'],
			labels: ['Angle, accumulating', 'Angle, 0 to 360', 'Number, accumulating', 'Timecode, a frame per detent (24 fps)'],
		},
		{key: 'perTurn', label: 'Per turn', kind: 'num', precision: 3, hint: 'For the number readout: how much one turn adds'},
	],
	center: [{key: 'range', label: 'Range', kind: 'num', min: 5, max: 180, step: 1, precision: 1, prefix: '±', suffix: '°'}],
	log: [{...min, min: 0}, max, sweep, ends],
	span: [
		{
			key: 'curve',
			label: 'Curve',
			kind: 'dropdown',
			options: Object.keys(spanCurves),
			labels: Object.values(spanCurves).map(c => c.label),
			hint: 'Energy landscape drawn over the whole range instead of repeating',
		},
		sweep,
		{key: 'notchWidth', label: 'Notch width', kind: 'num', min: 2, max: 60, step: 1, precision: 0, suffix: '°', hint: 'For the center notch: how wide the dip is, edge to edge. Outside it the knob turns free'},
		{key: 'readout', label: 'Readout', kind: 'select', options: ['percent', 'bipolar', 'db', 'labels']},
		{key: 'labels', label: 'Labels', kind: 'text', hint: 'For the "labels" readout: comma separated, spread evenly over the range'},
		ends,
	],
	magnetic: [
		min,
		max,
		{key: 'positions', label: 'Snap at', kind: 'text', hint: 'Comma separated values'},
		{key: 'width', label: 'Snap width', kind: 'num', min: 0, precision: 2, hint: 'In value units'},
		sweep,
		ends,
	],
}

export const typeDefaults: Record<ParamType, Opts> = {
	number: {min: 0, max: 100, step: 0, detents: true, places: -1, unit: '', sweep: 270, ends: 'hard'},
	integer: {min: 0, max: 10, sweep: 270, ends: 'hard'},
	enum: {labels: 'Sine, Triangle, Saw, Square, Noise', pitch: 30},
	boolean: {throw: 35},
	endless: {detentsPerRev: 24, readout: 'angle', perTurn: 1},
	center: {range: 45},
	log: {min: 20, max: 20000, sweep: 270, ends: 'hard'},
	magnetic: {min: 0, max: 100, positions: '0, 25, 50, 75, 100', width: 4, sweep: 270, ends: 'hard'},
	span: {curve: 'bowl', sweep: 180, notchWidth: 10, readout: 'bipolar', labels: 'A, B', ends: 'hard'},
}

export type FeelGroup = 'detent' | 'motion' | 'jog' | 'flywheel' | 'drive' | 'buzz' | 'click' | 'ends'
export const feelGroups: {id: FeelGroup; label: string; icon: string}[] = [
	{id: 'detent', label: 'Detents', icon: 'mdi:sine-wave'},
	{id: 'motion', label: 'Friction and inertia', icon: 'mdi:water-outline'},
	{id: 'jog', label: 'Jog (faster turns cover more)', icon: 'mdi:fast-forward'},
	{id: 'flywheel', label: 'Free-wheel (inertial scroll)', icon: 'mdi:ship-wheel'},
	{id: 'drive', label: 'Drive (turntable)', icon: 'mdi:album'},
	{id: 'buzz', label: 'Buzz and texture', icon: 'mdi:vibrate'},
	{id: 'click', label: 'Clicks', icon: 'mdi:cursor-default-click-outline'},
	{id: 'ends', label: 'Ends', icon: 'mdi:wall'},
]

const RPM = 60 / (2 * Math.PI)
const RPM33 = (100 / 3 / 60) * 2 * Math.PI
const PCT = 100
const PER_DEG = (100 * Math.PI) / 180 // ratio per rad -> % per degree

/**
 * Feel sliders. The composer stores profile units, except angles (`deg`),
 * which it stores in degrees. The UI shows value * scale with the unit; min,
 * max and step are in those display units. "%" is percent of the torque limit.
 */
export const feelFields = [
	{key: 'strength', group: 'detent', label: 'Strength', min: 0, max: 100, step: 1, precision: 0, scale: PCT, suffix: '%', deg: false, hint: 'Peak torque of the detent landscape'},
	{key: 'backlash', group: 'detent', label: 'Backlash', min: 0, max: 20, step: 0.1, precision: 1, scale: 1, suffix: '°', deg: true, hint: 'Free play: inside it the detents let go, like gear teeth apart, and they bite again at its edge'},
	{key: 'fadeSpeed', group: 'detent', label: 'Fade speed', min: 0, max: 30, step: 0.5, precision: 1, scale: 1, suffix: ' rad/s', deg: false, hint: 'Detents and clicks fade out when spun faster than this (half strength here). 0 = never. The speed curve below replaces it when on'},
	{key: 'viscous', group: 'motion', label: 'Viscosity', min: 0, max: 10, step: 0.1, precision: 1, scale: PCT, suffix: ' %·s/rad', deg: false, hint: 'Drag proportional to speed'},
	{key: 'coulomb', group: 'motion', label: 'Dry friction', min: 0, max: 50, step: 0.5, precision: 1, scale: PCT, suffix: '%', deg: false, hint: 'Constant drag against the motion'},
	{key: 'inertia', group: 'motion', label: 'Virtual inertia', min: 0, max: 0.5, step: 0.005, precision: 3, scale: PCT, suffix: ' %·s²/rad', deg: false, hint: 'A heavier knob: a virtual wheel turns with it, tied by a spring'},
	{key: 'assist', group: 'motion', label: 'Friction assist', min: 0, max: 90, step: 5, precision: 0, scale: PCT, suffix: '%', deg: false, hint: "Gives back this share of the motor's own measured friction in the way the knob turns: lighter than the bare motor. Up to 90%, so it still stops"},
	{key: 'jogGain', group: 'jog', label: 'Gain', min: 0, max: 50, step: 0.5, precision: 1, scale: 1, suffix: '×', deg: false, hint: 'Spun fast, the value covers this many times more per turn; turned slowly it stays one to one, a detent at a time. 1 or less = off. Unbounded feels only'},
	{key: 'jogSpeed', group: 'jog', label: 'Gain speed', min: 0, max: 20, step: 0.5, precision: 1, scale: 1, suffix: ' rad/s', deg: false, hint: 'Knob speed where the gain is halfway up'},
	{key: 'flyEngage', group: 'flywheel', label: 'Engage speed', min: 0, max: 30, step: 0.5, precision: 1, scale: 1, suffix: ' rad/s', deg: false, hint: 'A flick faster than this starts the free-wheel, which keeps the knob spinning. 0 = off'},
	{key: 'flyCoupling', group: 'flywheel', label: 'Coupling', min: 0, max: 10, step: 0.1, precision: 1, scale: PCT, suffix: ' %·s/rad', deg: false, hint: 'How hard the wheel pulls the knob along while it coasts'},
	{key: 'flyDecay', group: 'flywheel', label: 'Decay', min: 0, max: 3, step: 0.05, precision: 2, scale: 1, suffix: ' /s', deg: false, hint: 'How fast the wheel runs down on its own'},
	{key: 'driveSpeed', group: 'drive', label: 'Speed', min: -120, max: 120, step: 0.01, precision: 2, scale: RPM, suffix: ' rpm', deg: false, hint: 'The motor turns the knob at this speed; negative = counterclockwise. 0 = off'},
	{key: 'driveTorque', group: 'drive', label: 'Clutch torque', min: 1, max: 40, step: 1, precision: 0, scale: PCT, suffix: '%', deg: false, hint: 'The most the drive pulls: how hard the platter is to hold back. It holds its speed even at 1 or 2%'},
	{key: 'buzzAmp', group: 'buzz', label: 'Amplitude', min: 0, max: 50, step: 0.5, precision: 1, scale: PCT, suffix: '%', deg: false, hint: 'Vibration strength'},
	{key: 'buzzHz', group: 'buzz', label: 'Frequency', min: 0, max: 400, step: 1, precision: 0, scale: 1, suffix: ' Hz', deg: false, hint: 'Vibration frequency, 5 to 400 Hz'},
	{key: 'buzzMoving', group: 'buzz', label: 'Only while turning', min: 0, max: 1, step: 1, precision: 0, scale: 1, suffix: '', deg: false, toggle: true, hint: 'A texture: the buzz grows with speed and stops at rest'},
	{key: 'clickAmp', group: 'click', label: 'Click strength', min: 0, max: 100, step: 1, precision: 0, scale: PCT, suffix: '%', deg: false, hint: 'Pulse when the index changes'},
	{key: 'clickMs', group: 'click', label: 'Click length', min: 1, max: 20, step: 0.5, precision: 1, scale: 1, suffix: ' ms', deg: false, hint: 'Total length of the two-phase pulse'},
	{key: 'pressClickAmp', group: 'click', label: 'Press click', min: 0, max: 100, step: 1, precision: 0, scale: PCT, suffix: '%', deg: false, hint: 'Pulse when the knob is pressed and released'},
	{key: 'endStiffness', group: 'ends', label: 'Stiffness', min: 0, max: 70, step: 0.5, precision: 1, scale: PER_DEG, suffix: ' %/°', deg: false, hint: 'Wall spring. Never stiffer than "Max stiffness" on the Device tab'},
	{key: 'endDamping', group: 'ends', label: 'Damping', min: 0, max: 50, step: 0.5, precision: 1, scale: PCT, suffix: ' %·s/rad', deg: false, hint: 'Drag while pushing into the wall'},
	{key: 'endImpact', group: 'ends', label: 'Knock', min: 0, max: 60, step: 1, precision: 0, scale: PCT, suffix: ' %', deg: false, hint: 'One short push back on hitting the wall: half of this at a gentle arrival, all of it at about 4 rad/s'},
	{key: 'clutchAngle', group: 'ends', label: 'Slip clutch', min: 0, max: 90, step: 1, precision: 0, scale: 1, suffix: '°', deg: true, hint: 'Past this angle the wall gives way. 0 = never'},
	{key: 'warnRange', group: 'ends', label: 'Warning range', min: 0, max: 90, step: 1, precision: 0, scale: 1, suffix: '°', deg: true, hint: 'Detents get heavier this close to an end'},
	{key: 'warnGain', group: 'ends', label: 'Warning gain', min: 0, max: 300, step: 5, precision: 0, scale: PCT, prefix: '+', suffix: '%', deg: false, hint: 'Extra detent strength right at the wall'},
] as const

export type FeelKey = (typeof feelFields)[number]['key']
export type Feel = Record<FeelKey, number>

export type HostPattern = 'metronome' | 'heartbeat' | 'morse' | ToyId

export const EDITOR_SAMPLES = 64
/**
 * Samples per period of a shape: EDITOR_SAMPLES, but a `rough` finer than 16
 * grains gets 4 samples a bump, up to the whole table (MAX_TABLE). Up to 16 the
 * table stays what it was: more samples would resolve steeper bumps, which the
 * stiffness cap answers by weakening the whole texture.
 */
export function shapeSampleCount(name: ShapeName, values: ShapeValues = {}): number {
	if (name !== 'rough') return EDITOR_SAMPLES
	return Math.min(MAX_TABLE, Math.max(EDITOR_SAMPLES, 4 * Math.ceil(shapeValues(name, values).grain)))
}

export interface Composer {
	type: ParamType
	opts: Opts
	shape: ShapeName | 'custom'
	/** Coefficients of the shape (grain of `rough`, width of `notch`), by key. */
	shapeOpts: ShapeValues
	/** One period of energy in -1..1 (shapeSampleCount values, or EDITOR_SAMPLES once drawn by hand), detent at index 0. */
	samples: number[]
	feel: Feel
	/** Pulses sent by the page on a timer (dial.pulse). */
	host: HostPattern | null
	/** Extra view next to the dial: a list that scrolls with the knob, a record that turns with it, or a film the timecode scrubs. */
	view: View | null
	/** What the braking force of a finger on a motor driven knob controls on the page. */
	finger: 'muffle' | null
	/**
	 * Speed curve: strength of the detents and clicks (0..1) against the knob's speed,
	 * a Bezier with straight lines past its ends. null: off, Fade speed applies.
	 */
	speedCurve: SpeedBezier | null
	/** Body color, CSS hex: the knob on the page, its face and the LEDs of the knob. */
	color: string
	/**
	 * Rotation of the drawn scale, degrees clockwise: a profile angle θ is drawn at
	 * θ + markOffset from the top (Profile.markOffset, in degrees). A toy's marks too.
	 */
	markOffset: number
}

export const DEFAULT_COLOR = '#203040'

export type View = 'scroll' | 'record' | 'film'

/** Speed curve the editor starts from: full detents up to 2 rad/s, gone from 10. */
export const DEFAULT_SPEED_CURVE: SpeedBezier = [
	[2, 1],
	[5, 1],
	[6, 0.15],
	[10, 0],
]
export const copyCurve = (b: SpeedBezier): SpeedBezier => b.map(p => [p[0], p[1]]) as SpeedBezier


const DEG = Math.PI / 180

/** A shape sampled for the composer, and the 2 / (hi - lo) that scaled it into -1..1. */
function sampleShape(name: ShapeName, values: ShapeValues) {
	const energy = shapeEnergy(name, values)
	const n = shapeSampleCount(name, values)
	const raw = Array.from({length: n}, (_, i) => energy(i / n))
	const lo = Math.min(...raw)
	const hi = Math.max(...raw)
	return {energy, raw, lo, scale: hi - lo < 1e-9 ? 0 : 2 / (hi - lo)}
}

export function shapeSamples(name: ShapeName, values: ShapeValues = {}): number[] {
	const {raw, lo, scale} = sampleShape(name, values)
	return raw.map(v => (scale === 0 ? 0 : (v - lo) * scale - 1))
}

/**
 * dE/dphase of the composer's samples, written out. None for a shape drawn by
 * hand, and none for rough: at 4 samples a bump the difference of its samples
 * smooths it, and Gravel and Sandpaper were tuned on that table.
 */
export function composerSlope(c: Composer): ((p: number) => number) | null {
	if (c.shape === 'custom' || c.shape === 'rough') return null
	const {energy, scale} = sampleShape(c.shape, c.shapeOpts)
	return (p: number) => energy.slope(p) * scale
}

const num = (v: unknown, fallback: number) => {
	const n = typeof v === 'number' ? v : parseFloat(String(v))
	return Number.isFinite(n) ? n : fallback
}
const list = (v: unknown) =>
	String(v)
		.split(',')
		.map(s => s.trim())
		.filter(s => s.length)

export interface Built {
	binding: Binding<unknown>
	format(state: State): string
	/** Whether the detent shape editor affects this profile. */
	usesShape: boolean
	/** Frame number (24 fps) of the timecode readout: a frame per detent. */
	frame?: (state: State) => number
}

/** Where the page draws the scale when nothing says otherwise (autoMarkOffset), in whole degrees. */
export function autoOffsetDeg(c: Composer): number {
	return Math.round(autoMarkOffset(build(c, false, true).binding.profile) / DEG) || 0
}

/** Create the binding for a composer state. `feel` overrides are applied when given. */
export function build(c: Composer, withFeel: boolean, initial: boolean): Built {
	const o = c.opts
	const energy = c.samples
	const feel: Partial<Profile> | undefined = withFeel
		? Object.fromEntries(
				feelFields.map(f => [f.key, 'toggle' in f ? c.feel[f.key] > 0 : f.deg ? c.feel[f.key] * DEG : c.feel[f.key]])
			)
		: undefined
	if (feel && c.speedCurve) Object.assign(feel, sampleSpeedBezier(c.speedCurve))
	const ends = o.ends === 'soft' ? 'soft' : 'hard'
	const sweepOf = (fallback: number) => Math.max(1, num(o.sweep, fallback)) * DEG
	let binding: Binding<any>
	let format: (s: State) => string
	let usesShape = true
	let frame: Built['frame']

	switch (c.type) {
		case 'number': {
			const min = num(o.min, 0)
			const max = Math.max(min + 1e-6, num(o.max, 100))
			const step = Math.max(0, num(o.step, 0))
			const places = Math.round(num(o.places, -1))
			const digits =
				places >= 0 ? Math.min(6, places) : step > 0 ? Math.min(6, Math.max(0, Math.ceil(-Math.log10(step)))) : max - min >= 50 ? 1 : 2
			const unit = String(o.unit ?? '')
			binding = params.number({
				min,
				max,
				step: step || undefined,
				detents: !!o.detents && step > 0,
				ends,
				sweep: sweepOf(270),
				value: initial ? (min + max) / 2 : undefined,
				energy,
				feel,
			})
			usesShape = !!o.detents && step > 0
			format = s => (binding.toValue(s) as number).toFixed(digits) + unit
			break
		}
		case 'integer': {
			const min = Math.round(num(o.min, 0))
			const max = Math.max(min + 1, Math.round(num(o.max, 10)))
			binding = params.integer({
				min,
				max,
				ends,
				sweep: sweepOf(270),
				value: initial ? Math.round((min + max) / 2) : undefined,
				energy,
				feel,
			})
			format = s => String(binding.toValue(s))
			break
		}
		case 'enum': {
			const options = list(o.labels)
			if (!options.length) options.push('A')
			binding = params.enumeration({
				options,
				anglePerOption: Math.max(2, num(o.pitch, 30)) * DEG,
				value: initial ? options[0] : undefined,
				energy,
				feel,
			})
			format = s => String(binding.toValue(s))
			break
		}
		case 'boolean': {
			binding = params.boolean({
				throw: Math.max(5, num(o.throw, 35)) * DEG,
				value: initial ? false : undefined,
				energy,
				feel,
			})
			format = s => (binding.toValue(s) ? 'ON' : 'OFF')
			break
		}
		case 'endless': {
			const n = Math.max(0, Math.round(num(o.detentsPerRev, 24)))
			binding = params.endless({detentsPerRev: n, energy, feel})
			usesShape = n > 0
			const places = n > 0 ? 0 : 1
			const perTurn = num(o.perTurn, 1)
			if (o.readout === 'timecode') frame = s => Math.round(((binding.toValue(s) as number) / (2 * Math.PI)) * Math.max(1, n))
			// All three come from the angle (the index only for detents, inside the binding).
			format =
				o.readout === 'wrapped'
					? s => {
							const deg = parseFloat(((binding.toValue(s) as number) / DEG).toFixed(places)) % 360
							return `${(deg < 0 ? deg + 360 : deg).toFixed(places)}°`
						}
					: o.readout === 'value'
						? s => (((binding.toValue(s) as number) / (2 * Math.PI)) * perTurn).toFixed(n > 0 ? 2 : 3)
						: o.readout === 'timecode'
							? s => timecode(Math.round(frame!(s)))
							: s => `${((binding.toValue(s) as number) / DEG).toFixed(places)}°`
			break
		}
		case 'center': {
			binding = params.returnToCenter({range: Math.max(5, num(o.range, 45)) * DEG, feel})
			usesShape = false
			format = s => {
				const v = (binding.toValue(s) as number) * 100
				return `${v > 0.5 ? '+' : ''}${v.toFixed(0)}%`
			}
			break
		}
		case 'log': {
			const min = Math.max(1e-6, num(o.min, 20))
			const max = Math.max(min * 1.001, num(o.max, 20000))
			binding = params.logNumber({
				min,
				max,
				ends,
				sweep: sweepOf(270),
				value: initial ? Math.sqrt(min * max) : undefined,
				feel,
			})
			usesShape = false
			format = s => {
				const v = binding.toValue(s) as number
				return v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${v >= 100 ? v.toFixed(0) : v.toPrecision(3)} Hz`
			}
			break
		}
		case 'magnetic': {
			const min = num(o.min, 0)
			const max = Math.max(min + 1e-6, num(o.max, 100))
			const positions = list(o.positions)
				.map(parseFloat)
				.filter(v => Number.isFinite(v))
			binding = params.magnetic({
				min,
				max,
				positions,
				width: Math.max(1e-6, num(o.width, (max - min) * 0.04)),
				ends,
				sweep: sweepOf(270),
				value: initial ? (min + max) / 2 + (max - min) * 0.1 : undefined,
				feel,
			})
			usesShape = false
			format = s => (binding.toValue(s) as number).toFixed(1)
			break
		}
		case 'span': {
			const curve = spanCurves[String(o.curve)] ?? spanCurves.bowl
			const range = sweepOf(180)
			const labels = list(o.labels)
			// Half width of the center notch as a share of the range, at least 1.5 table steps.
			const notch = Math.max(1.5 / 254, (Math.max(1, num(o.notchWidth, 10)) * DEG) / 2 / range)
			const profile = makeProfile({
				bounded: true,
				tableSpan: true,
				minAngle: 0,
				maxAngle: range,
				initialAngle: initial ? curve.start * range : NaN,
				strength: 0.6,
				energy: (p: number) => curve.energy(p, notch),
				tableLength: 255, // odd: a sample sits exactly on the center
				viscous: 0.012,
				...(ends === 'soft'
					? {softEnds: true, endStiffness: 3, endDamping: 0.06, endImpact: 0}
					: {softEnds: false, endStiffness: 20, endDamping: 0.1, endImpact: 0.35}),
				...feel,
			})
			binding = {
				profile,
				toValue: s => Number(Math.max(0, Math.min(1, s.angle / range)).toFixed(4)),
				fromValue: (v: number) => Math.max(0, Math.min(1, v)) * range,
			}
			usesShape = false
			format = s => {
				const v = binding.toValue(s) as number
				if (o.readout === 'labels' && labels.length)
					return labels[Math.min(labels.length - 1, Math.floor(v * labels.length))]
				if (o.readout === 'bipolar') {
					const b = Math.round((v * 2 - 1) * 100)
					return b === 0 ? 'C' : b < 0 ? `L${-b}` : `R${b}`
				}
				if (o.readout === 'db') {
					const d = (v * 2 - 1) * 12
					return `${d > 0.05 ? '+' : ''}${Math.abs(d) < 0.05 ? '0.0' : d.toFixed(1)} dB`
				}
				return `${(v * 100).toFixed(0)}%`
			}
			break
		}
	}
	binding.profile.color = c.color
	binding.profile.markOffset = c.markOffset * DEG
	// Rough is a texture: a knob let go on it stays where it is.
	if (usesShape && c.shape === 'rough') binding.profile.texture = true
	// The table from the shape's own derivative, where the binding took the composer's samples as they are.
	if (binding.profile.energy === energy) binding.profile.energySlope = composerSlope(c) ?? undefined
	return {binding, format, usesShape, frame}
}

/** Frames as HH:MM:SS:FF at 24 fps. */
export function timecode(frames: number, fps = 24): string {
	const sign = frames < 0 ? '-' : ''
	let f = Math.abs(frames)
	const ff = f % fps
	f = (f - ff) / fps
	const pad = (x: number) => String(x).padStart(2, '0')
	return `${sign}${pad(Math.floor(f / 3600))}:${pad(Math.floor(f / 60) % 60)}:${pad(f % 60)}:${pad(ff)}`
}

/** Read the feel sliders back from a profile (profile units -> slider units). */
export function feelOf(p: Profile): Feel {
	return Object.fromEntries(feelFields.map(f => [f.key, f.deg ? Number(p[f.key]) / DEG : Number(p[f.key])])) as Feel
}

export interface Preset {
	name: string
	icon: string
	/** One line shown as the tooltip. */
	note: string
	category: CategoryId
	type: ParamType
	opts?: Opts
	shape?: ShapeName
	/** Coefficients of the shape, e.g. {grain: 16} for `rough`. */
	shapeOpts?: ShapeValues
	feel?: Partial<Feel>
	/** Speed curve, a Bezier of [rad/s, gain] points. Default off. */
	speedCurve?: SpeedBezier
	view?: View
	host?: HostPattern
	finger?: 'muffle'
	/** Body color, CSS hex. Default DEFAULT_COLOR. */
	color?: string
	/**
	 * Degrees, see Composer.markOffset: where the scale sits, like on the thing the
	 * preset imitates. Every preset says it, so the page draws what the preset says.
	 */
	markOffset?: number
}

export type CategoryId = 'continuous' | 'detents' | 'smooth' | 'scroll' | 'drive' | 'texture' | 'switch' | 'spring' | 'control' | 'host'
export const categories: {id: CategoryId; label: string; icon: string}[] = [
	{id: 'continuous', label: 'Continuous values', icon: 'mdi:ray-start-end'},
	{id: 'detents', label: 'Detents', icon: 'mdi:sine-wave'},
	{id: 'smooth', label: 'Smooth and heavy', icon: 'mdi:water-outline'},
	{id: 'scroll', label: 'Scrolling and momentum', icon: 'mdi:gesture-swipe-vertical'},
	{id: 'drive', label: 'Motor driven', icon: 'mdi:record-player'},
	{id: 'texture', label: 'Textures', icon: 'mdi:grain'},
	{id: 'switch', label: 'Switches', icon: 'mdi:toggle-switch-outline'},
	{id: 'spring', label: 'Springs and landscapes', icon: 'mdi:chart-areaspline'},
	{id: 'control', label: 'Controls', icon: 'mdi:tune-vertical'},
	{id: 'host', label: 'Driven by the page', icon: 'mdi:metronome'},
]

const fly = {flyEngage: 5, flyCoupling: 0.05, flyDecay: 0.13, viscous: 0}
const freeEndless = {detentsPerRev: 0}
/**
 * A potentiometer: heavy, like the damping grease in a real pot, with a little
 * dry friction so it stays where it is left, and no clicks. The knob is stable
 * up to about 0.1 of damping in all, and the automatic damping of a notch (up
 * to 0.024) and the wall damping add to the viscosity, hence 0.075 and a low
 * end damping.
 */
export const pot = {viscous: 0.075, coulomb: 0.04, endDamping: 0.02}
/** A pot with a center notch (the rest hold counts the feel's dry friction, so the center still snaps). */
const potNotch = {...pot, strength: 0.3}

// Everything here stays within what is safe at torque limit 50% and stable at
// max stiffness 8 per rad (the engine caps steeper landscapes by itself).
export const presets: Preset[] = [
	// ---- Continuous values: no detents, no clicks. The readout follows the angle, not the index.
	{name: 'Value', icon: 'mdi:ray-start-end', note: 'a plain continuous value: 0 to 100%, smooth, hard walls, nothing else', category: 'continuous', type: 'number', opts: {min: 0, max: 100, step: 0, places: 1, unit: '%', sweep: 270, ends: 'hard'}, feel: {viscous: 0.012}, markOffset: -135},
	{name: 'Pot', icon: 'mdi:knob', note: 'the same value on a potentiometer: heavy like damping grease, stays where it is left, no clicks', category: 'continuous', type: 'number', opts: {min: 0, max: 100, step: 0, places: 1, unit: '%', sweep: 270, ends: 'hard'}, feel: pot, markOffset: -135},
	{name: 'Endless', icon: 'mdi:infinity', note: 'continuous and unbounded: an endless smooth number that adds up as you turn, like a jog or scrub', category: 'continuous', type: 'endless', opts: {detentsPerRev: 0, readout: 'value', perTurn: 1}, feel: {viscous: 0.012}, markOffset: 0},
	{name: 'Angle', icon: 'mdi:angle-acute', note: 'a continuous angle: 0 to 360 degrees, wraps around, smooth', category: 'continuous', type: 'endless', opts: {detentsPerRev: 0, readout: 'wrapped'}, feel: {viscous: 0.012}, markOffset: 0},
	{name: 'Fine float', icon: 'mdi:decimal', note: '0 to 1 with three decimals over two full turns', category: 'continuous', type: 'number', opts: {min: 0, max: 1, step: 0, places: 3, sweep: 720, ends: 'hard'}, feel: {viscous: 0.02}, markOffset: 0},
	{name: 'Frequency', icon: 'mdi:waveform', note: 'a continuous frequency: log scale, 20 Hz to 20 kHz, smooth', category: 'continuous', type: 'log', feel: {viscous: 0.02}, markOffset: -135},

	// ---- Detents
	{name: 'Coarse', icon: 'mdi:sine-wave', note: 'coarse detents: 12 per turn, firm', category: 'detents', type: 'endless', opts: {detentsPerRev: 12}, shape: 'sine', feel: {strength: 0.8, viscous: 0.006}, markOffset: 0},
	{name: 'Fine clicks', icon: 'mdi:dots-horizontal', note: '72 per turn, ticks', category: 'detents', type: 'endless', opts: {detentsPerRev: 72}, shape: 'sine', feel: {strength: 0.6, clickAmp: 0.35, clickMs: 3, viscous: 0.004}, markOffset: 0},
	{name: 'Notches', icon: 'mdi:square-wave', note: 'free travel, narrow wells', category: 'detents', type: 'endless', opts: {detentsPerRev: 10}, shape: 'sine', shapeOpts: {top: 0.62}, feel: {strength: 0.8, viscous: 0.008}, markOffset: 0},
	{name: 'Hooke', icon: 'mdi:chart-line-variant', note: "Hooke's law: the pull grows in proportion to the distance from the detent, then snaps over the top", category: 'detents', type: 'endless', opts: {detentsPerRev: 12}, shape: 'hooke', feel: {strength: 0.8, viscous: 0.008}, markOffset: 0},
	{name: 'Ratchet', icon: 'mdi:sawtooth-wave', note: 'easy one way, steep back', category: 'detents', type: 'endless', opts: {detentsPerRev: 16}, shape: 'ratchet', feel: {strength: 0.9, viscous: 0.004}, markOffset: 0},
	{name: 'Cam', icon: 'mdi:chart-bell-curve-cumulative', note: 'slow climb, then it drops off the edge', category: 'detents', type: 'endless', opts: {detentsPerRev: 8}, shape: 'ratchet', shapeOpts: {rise: 0.93, curve: 1.6}, feel: {strength: 0.8, viscous: 0.006}, markOffset: 0},
	{name: 'Safe dial', icon: 'mdi:safe', note: 'sparse heavy stops, dry drag, faint ticks', category: 'detents', type: 'endless', opts: {detentsPerRev: 20}, shape: 'sine', shapeOpts: {top: 0.62}, feel: {strength: 0.9, coulomb: 0.08, clickAmp: 0.15, clickMs: 3, viscous: 0.006}, markOffset: 0},
	{name: 'Loose gear', icon: 'mdi:cog-outline', note: 'backlash: rattles free in the play, then bites', category: 'detents', type: 'endless', opts: {detentsPerRev: 18}, shape: 'sine', feel: {backlash: 5, strength: 0.5, coulomb: 0.08, viscous: 0.02}, markOffset: 0},
	{name: 'Washboard', icon: 'mdi:waves', note: '120 shallow ridges per turn', category: 'detents', type: 'endless', opts: {detentsPerRev: 120}, shape: 'sine', feel: {strength: 0.5, viscous: 0.004}, markOffset: 0},

	// ---- Smooth and heavy. Every torque is halved by the torque limit and the
	// motor has a few percent of friction of its own, so neighbours are at least
	// a factor of two apart. Viscosity stays at or below 0.1.
	{name: 'Light', icon: 'mdi:circle-outline', note: 'nothing at all: the bare motor', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0}, markOffset: 0},
	{name: 'Feather', icon: 'mdi:feather', note: 'lighter than the bare motor: it gives back most of its own friction as you turn', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0, assist: 0.7}, markOffset: 0},
	{name: 'Silk', icon: 'mdi:water-outline', note: 'a light, even drag', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0.025}, markOffset: 0},
	{name: 'Honey', icon: 'mdi:water', note: 'thick drag that grows with speed', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0.06}, markOffset: 0},
	{name: 'Molasses', icon: 'mdi:beaker-outline', note: 'the thickest drag, and it holds on at rest', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0.1, coulomb: 0.06}, markOffset: 0},
	{name: 'Felt', icon: 'mdi:hand-back-right-outline', note: 'a light constant rub, the same at any speed', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0, coulomb: 0.1}, markOffset: 0},
	{name: 'Dry friction', icon: 'mdi:hand-back-right', note: 'a heavy constant rub, stays put', category: 'smooth', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 270, ends: 'hard'}, feel: {coulomb: 0.25, viscous: 0}, markOffset: -135},
	{name: 'Sticky', icon: 'mdi:sticker-outline', note: 'stick and slip: grips, lets go, grips', category: 'smooth', type: 'endless', opts: {detentsPerRev: 90}, shape: 'sine', shapeOpts: {top: 0.62}, feel: {strength: 0.3, coulomb: 0.26, viscous: 0.004}, markOffset: 0},
	{name: 'Lead', icon: 'mdi:weight', note: 'heavy to start and to stop', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0.01, inertia: 0.0015}, markOffset: 0},
	{name: 'Flywheel', icon: 'mdi:ship-wheel', note: 'very heavy, and a flick keeps it spinning', category: 'smooth', type: 'endless', opts: freeEndless, feel: {viscous: 0, inertia: 0.003, flyEngage: 5, flyCoupling: 0.05, flyDecay: 0.6}, markOffset: 0},
	{name: 'Ice', icon: 'mdi:snowflake', note: 'a flick glides on and on. Press down to brake', category: 'smooth', type: 'endless', opts: freeEndless, feel: {flyEngage: 5, flyCoupling: 0.05, flyDecay: 0.05, viscous: 0}, view: 'scroll', markOffset: 0},

	// ---- Scrolling and momentum (free-wheel)
	{name: 'Inertial', icon: 'mdi:gesture-swipe-vertical', note: 'inertial scroll. flick it: it spins freely for many seconds. Press down to brake', category: 'scroll', type: 'endless', opts: freeEndless, feel: fly, view: 'scroll', markOffset: 0},
	{name: 'Ticked scroll', icon: 'mdi:format-list-text', note: 'inertial scroll with ticks: free spin with a whirr of ticks that slows as it runs down. Press down to brake', category: 'scroll', type: 'endless', opts: {detentsPerRev: 48}, shape: 'sine', feel: {...fly, strength: 0.08, clickAmp: 0.25, clickMs: 3, fadeSpeed: 1.5}, view: 'scroll', markOffset: 0},
	{name: 'List', icon: 'mdi:view-list-outline', note: 'a scrolling list: free spin, soft ends: the wheel stops at the wall. Press down to brake', category: 'scroll', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 3600, ends: 'soft'}, feel: {...fly, endStiffness: 8, endDamping: 0.06}, view: 'scroll', markOffset: 0},
	{name: 'Smart scroll', icon: 'mdi:mouse', note: 'ratchet clicks when slow, a long ticking free spin when flicked. Press down to brake', category: 'scroll', type: 'endless', opts: {detentsPerRev: 40}, shape: 'ratchet', feel: {...fly, strength: 0.5, clickAmp: 0.25, clickMs: 3, fadeSpeed: 5}, view: 'scroll', markOffset: 0},
	{name: 'Thumb wheel', icon: 'mdi:circle-slice-8', note: 'fine ticks, a short spin after a flick. Press down to brake', category: 'scroll', type: 'endless', opts: {detentsPerRev: 72}, shape: 'sine', feel: {strength: 0.25, clickAmp: 0.12, clickMs: 3, fadeSpeed: 10, flyEngage: 10, flyCoupling: 0.04, flyDecay: 1.5, viscous: 0}, view: 'scroll', markOffset: 0},
	{name: 'Timecode jog', icon: 'mdi:filmstrip', note: 'a jog wheel for a timeline: turned slowly it clicks frame by frame (72 a turn), spun hard it keeps scrolling through seconds by itself. Press down to brake', category: 'scroll', type: 'endless', opts: {detentsPerRev: 72, readout: 'timecode'}, shape: 'hooke', feel: {strength: 0.35, clickAmp: 0.2, clickMs: 3, jogGain: 12, jogSpeed: 5, viscous: 0.004, flyEngage: 8, flyCoupling: 0.04, flyDecay: 0.6}, speedCurve: [[1, 1], [2.2, 1], [3, 0.1], [4.5, 0]], view: 'film', markOffset: 0},
	{name: 'Platter', icon: 'mdi:album', note: 'a vinyl platter: a push sets it turning, and it pulls your hand along. Press down to brake', category: 'scroll', type: 'endless', opts: freeEndless, feel: {flyEngage: 3, flyCoupling: 0.08, flyDecay: 0.2, viscous: 0.01}, markOffset: 0},

	// ---- Motor driven. The clutch gain is the coupling (0.1, the most viscous
	// gain known to be stable on the knob).
	{name: 'Turntable 33', icon: 'mdi:record-player', note: 'turns at 33 1/3 rpm: hold it, scratch it, let go and it spins up. Press down to stop', category: 'drive', type: 'endless', opts: freeEndless, feel: {driveSpeed: RPM33, driveTorque: 0.05, flyCoupling: 0.1, viscous: 0.005}, view: 'record', markOffset: 0},
	{name: 'Turntable 45', icon: 'mdi:album', note: 'the same at 45 rpm', category: 'drive', type: 'endless', opts: freeEndless, feel: {driveSpeed: (45 * 2 * Math.PI) / 60, driveTorque: 0.06, flyCoupling: 0.1, viscous: 0.005}, view: 'record', markOffset: 0},
	{name: 'Finger', icon: 'mdi:gesture-tap', note: 'finger pressure. a platter with a strong motor: rest a finger on it and the value rises with how hard you brake. With the sound on, it also dulls the music', category: 'drive', type: 'endless', opts: freeEndless, feel: {driveSpeed: RPM33, driveTorque: 0.3, flyCoupling: 0.1, viscous: 0.005}, view: 'record', finger: 'muffle', markOffset: 0},
	{name: 'Tape reel', icon: 'mdi:cassette', note: 'a slow reel with a weak motor: easy to hold back or wind on', category: 'drive', type: 'endless', opts: freeEndless, feel: {driveSpeed: 2.5, driveTorque: 0.03, flyCoupling: 0.1, viscous: 0.01}, view: 'record', markOffset: 0},
	{name: 'Conveyor', icon: 'mdi:transfer-left', note: 'steadily pulls counterclockwise, hard to resist', category: 'drive', type: 'endless', opts: freeEndless, feel: {driveSpeed: -3, driveTorque: 0.35, flyCoupling: 0.1, viscous: 0.01}, markOffset: 0},

	// ---- Textures
	{name: 'Purr', icon: 'mdi:cat', note: 'a low rumble that grows as you turn', category: 'texture', type: 'endless', opts: freeEndless, feel: {buzzAmp: 0.12, buzzHz: 35, buzzMoving: 1, viscous: 0.01}, markOffset: 0},
	{name: 'Engine idle', icon: 'mdi:engine-outline', note: 'a steady low throb, even at rest', category: 'texture', type: 'endless', opts: freeEndless, feel: {buzzAmp: 0.06, buzzHz: 28, viscous: 0.01}, markOffset: 0},
	{name: 'Corduroy', icon: 'mdi:texture', note: 'a fine buzz under the fingers while turning', category: 'texture', type: 'endless', opts: freeEndless, feel: {buzzAmp: 0.1, buzzHz: 140, buzzMoving: 1, viscous: 0.008}, markOffset: 0},
	{name: 'Sandpaper', icon: 'mdi:grain', note: 'fine irregular grain', category: 'texture', type: 'endless', opts: {detentsPerRev: 8}, shape: 'rough', shapeOpts: {grain: 16, seed: 5}, feel: {strength: 0.35, coulomb: 0.04, viscous: 0.004}, markOffset: 0},
	{name: 'Gravel', icon: 'mdi:dots-grid', note: 'coarse irregular bumps', category: 'texture', type: 'endless', opts: {detentsPerRev: 4}, shape: 'rough', shapeOpts: {grain: 7, seed: 11}, feel: {strength: 0.6, viscous: 0.006}, markOffset: 0},

	// ---- Switches
	{name: 'Toggle', icon: 'mdi:toggle-switch-outline', note: 'a toggle switch: two positions, snap', category: 'switch', type: 'boolean', shape: 'hooke', shapeOpts: {tip: 0.5}, markOffset: -17},
	{name: 'Selector', icon: 'mdi:format-list-bulleted', note: '5 options, plateau steps', category: 'switch', type: 'enum', shape: 'sine', shapeOpts: {bottom: 0.15, gamma: 0.7}, feel: {strength: 0.9}, markOffset: -60},
	{name: 'Heavy rotary', icon: 'mdi:knob', note: 'a heavy rotary switch: four positions, wide rests, a big clunk', category: 'switch', type: 'enum', opts: {labels: 'Off, Low, Mid, High', pitch: 45}, shape: 'sine', shapeOpts: {bottom: 0.3, gamma: 0.8}, feel: {strength: 1, clickAmp: 0.5, clickMs: 8, viscous: 0.01}, markOffset: 0},
	{name: 'Bistable', icon: 'mdi:swap-horizontal', note: 'two wells with a hump between', category: 'switch', type: 'span', opts: {curve: 'bistable', sweep: 90, readout: 'labels', labels: 'A, B', ends: 'hard'}, feel: {strength: 0.8}, markOffset: -45},
	{name: 'Tristable', icon: 'mdi:dots-horizontal-circle-outline', note: 'three wells: left, middle, right', category: 'switch', type: 'span', opts: {curve: 'tristable', sweep: 120, readout: 'labels', labels: 'I, O, II', ends: 'hard'}, feel: {strength: 0.8}, markOffset: -60},
	{name: 'Gear shifter', icon: 'mdi:car-shift-pattern', note: 'strong gates: 1, neutral, 2', category: 'switch', type: 'span', opts: {curve: 'tristable', sweep: 150, readout: 'labels', labels: '1, N, 2', ends: 'hard'}, feel: {strength: 1, coulomb: 0.05, viscous: 0.02}, markOffset: -75},
	{name: 'Attenuator', icon: 'mdi:stairs-down', note: 'a stepped attenuator: 13 firm steps, -60 to 0 dB', category: 'switch', type: 'enum', opts: {labels: '-60 dB, -55 dB, -50 dB, -45 dB, -40 dB, -35 dB, -30 dB, -25 dB, -20 dB, -15 dB, -10 dB, -5 dB, 0 dB', pitch: 20}, shape: 'hooke', shapeOpts: {tip: 0.5}, feel: {strength: 0.9, clickAmp: 0.25, clickMs: 4}, markOffset: -120},

	// ---- Springs and landscapes
	{name: 'Jog shuttle', icon: 'mdi:arrow-collapse-horizontal', note: 'springs back to center', category: 'spring', type: 'center', markOffset: 0},
	{name: 'Rubber band', icon: 'mdi:arrow-expand-horizontal', note: 'stretchy return to center, soft ends', category: 'spring', type: 'span', opts: {curve: 'bowl', sweep: 140, readout: 'bipolar', ends: 'soft'}, feel: {strength: 0.5, viscous: 0.02}, markOffset: -70},
	{name: 'Bowl', icon: 'mdi:bowl-outline', note: 'a ball in a bowl: rolls back to the bottom and rocks', category: 'spring', type: 'span', opts: {curve: 'bowl', sweep: 240, readout: 'bipolar', ends: 'hard'}, feel: {strength: 0.35, viscous: 0.002}, markOffset: -120},
	{name: 'Hill', icon: 'mdi:image-filter-hdr', note: 'balanced on a peak: falls to either side', category: 'spring', type: 'span', opts: {curve: 'hill', sweep: 120, readout: 'bipolar', ends: 'hard'}, feel: {strength: 0.5, viscous: 0.03}, markOffset: -60},
	{name: 'Repel', icon: 'mdi:magnet-on', note: 'repelling magnets: pushes you away from the middle', category: 'spring', type: 'span', opts: {curve: 'repel', sweep: 180, readout: 'bipolar', ends: 'hard'}, feel: {strength: 0.7, viscous: 0.02}, markOffset: -90},
	{name: 'Clock spring', icon: 'mdi:timer-sand', note: 'wind it up, it pulls back steadily', category: 'spring', type: 'span', opts: {curve: 'spring', sweep: 540, readout: 'percent', ends: 'hard'}, feel: {strength: 0.25, viscous: 0.03}, markOffset: 0},
	{name: 'Progressive', icon: 'mdi:signal-cellular-3', note: 'detents get denser and heavier toward the end', category: 'spring', type: 'span', opts: {curve: 'progressive', sweep: 300, readout: 'percent', ends: 'hard'}, feel: {strength: 0.8}, markOffset: -150},
	{name: 'Overscroll', icon: 'mdi:arrow-expand-horizontal', note: 'soft ends that spring back', category: 'spring', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 180, ends: 'soft'}, feel: {viscous: 0.012}, markOffset: -90},
	{name: 'Slip clutch', icon: 'mdi:cog-transfer-outline', note: 'wall gives way when forced', category: 'spring', type: 'integer', opts: {min: 0, max: 10, sweep: 200, ends: 'hard'}, shape: 'sine', feel: {clutchAngle: 12, warnRange: 40, warnGain: 1.5, strength: 0.4}, markOffset: -100},

	// ---- Controls
	{name: 'Hard walls', icon: 'mdi:wall', note: '0 to 100, heavy like a greased pot, solid ends', category: 'control', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 270, ends: 'hard'}, feel: {...pot, endStiffness: 30, endImpact: 0.35}, markOffset: -135},
	{name: 'EQ gain', icon: 'mdi:equalizer', note: 'a gain pot, -12 to +12 dB: heavy and smooth, with one notch at 0 dB', category: 'control', type: 'span', opts: {curve: 'centerNotch', sweep: 270, notchWidth: 14, readout: 'db', ends: 'hard'}, feel: potNotch, markOffset: -135},
	{name: 'Magnetic', icon: 'mdi:magnet', note: 'magnetic snaps: smooth, pulls at quarters', category: 'control', type: 'magnetic', markOffset: -135},
	{name: 'Focus ring', icon: 'mdi:camera-iris', note: 'long, damped, silky, hard stops', category: 'control', type: 'number', opts: {min: 0, max: 100, step: 0, sweep: 200, ends: 'hard'}, feel: {viscous: 0.06, coulomb: 0.03, inertia: 0.0004}, markOffset: -100},
	{name: 'Aperture', icon: 'mdi:camera-outline', note: 'an aperture ring: third-stop clicks, f/1.4 to f/22', category: 'control', type: 'enum', opts: {labels: 'f/1.4, f/1.6, f/1.8, f/2, f/2.2, f/2.5, f/2.8, f/3.2, f/3.5, f/4, f/4.5, f/5, f/5.6, f/6.3, f/7.1, f/8, f/9, f/10, f/11, f/13, f/14, f/16, f/18, f/20, f/22', pitch: 7}, shape: 'sine', feel: {strength: 0.5, clickAmp: 0.15, clickMs: 3, viscous: 0.01}, markOffset: -84},

	// ---- Driven by the page (dial.pulse on a timer)
	{name: 'Metronome', icon: 'mdi:metronome', note: '120 bpm ticks sent by the page, accent on one', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'metronome', markOffset: 0},
	{name: 'Heartbeat', icon: 'mdi:heart-pulse', note: 'lub-dub, sent by the page', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'heartbeat', markOffset: 0},
	{name: 'Morse', icon: 'mdi:dots-horizontal', note: 'SOS in short and long pulses', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'morse', markOffset: 0},
	// Real things that turn: the page watches the knob and answers with profiles, pulses and sounds (toys.ts).
	{name: 'Phone', icon: 'mdi:phone-dial', note: 'a rotary phone: wind it clockwise to a digit and let go; it returns ticking and dials', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'phone', markOffset: 0},
	{name: 'Safe', icon: 'mdi:safe-square-outline', note: 'a safe lock: right to 10, left to 30, right to 20, then it opens. Press to lock', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'safe', markOffset: 0},
	{name: 'Music box', icon: 'mdi:music-box-outline', note: 'a crank: turning clockwise plucks a tune note by note; a ratchet blocks the way back', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'musicbox', markOffset: 0},
	{name: 'Reel', icon: 'mdi:fish', note: 'a fishing reel: reel in clockwise; now and then the fish runs and pulls line out', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'reel', markOffset: 0},
	{name: 'Wind-up', icon: 'mdi:cog-clockwise', note: 'wind the spring up, heavier turn by turn, then press to let it run down', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'windup', markOffset: 0},
	{name: 'Fortune', icon: 'mdi:tire', note: 'a wheel of fortune: flick it, the pegs click, it slows down and stops on a prize', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'fortune', markOffset: 0},
	{name: 'Radio', icon: 'mdi:radio', note: 'a heavy tuning knob: static, and stations that come in clear in their notch', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'radio', markOffset: 0},
	{name: 'Clock', icon: 'mdi:clock-outline', note: 'a second hand that the page ticks on once a second: hold it to stop, turn it to set the time', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'clock', markOffset: 0},
	{name: 'Stove', icon: 'mdi:fire', note: 'a gas stove knob: press, turn left to the stop and hold until it lights; turn back for a lower flame, past low to put it out', category: 'host', type: 'endless', opts: freeEndless, feel: {viscous: 0.01}, host: 'stove', markOffset: 0},
]

/** Composer state for a preset: type defaults, then the binding's own feel, then overrides. */
export function fromPreset(p: Preset): Composer {
	const shape = p.shape ?? 'sine'
	const c: Composer = {
		type: p.type,
		opts: {...typeDefaults[p.type], ...p.opts},
		shape,
		shapeOpts: shapeValues(shape, p.shapeOpts),
		samples: shapeSamples(shape, p.shapeOpts),
		feel: {} as Feel,
		view: p.view ?? null,
		host: p.host ?? null,
		finger: p.finger ?? null,
		speedCurve: p.speedCurve ? copyCurve(p.speedCurve) : null,
		color: p.color ?? DEFAULT_COLOR,
		markOffset: 0,
	}
	c.markOffset = p.markOffset ?? autoOffsetDeg(c)
	c.feel = {...feelOf(build(c, false, true).binding.profile), ...p.feel}
	return c
}
