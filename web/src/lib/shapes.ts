// Energy landscapes over one period, phase 0..1, with the detent at phase 0.
// Copyright 2026 Baku Hashimoto. MIT.

const dist = (p: number) => {
	const f = p - Math.floor(p)
	return Math.min(f, 1 - f) // distance to the detent, 0..0.5
}

/** Phase within the period, 0..1, mirrored when the `reverse` coefficient is on. */
const phase = (p: number, c: ShapeValues) => {
	const q = c.reverse ? -p : p
	return q - Math.floor(q)
}

/** dist() and its derivative by the phase (+1 going away from the detent, -1 coming back). */
const distSign = (p: number) => (p - Math.floor(p) < 0.5 ? 1 : -1)

const noiseLevel = (i: number, bumps: number, seed: number) => {
	const x = Math.sin((((i % bumps) + bumps) % bumps) * 127.1 + seed * 311.7) * 43758.5453
	return (x - Math.floor(x)) * 2 - 1
}

/** Smooth periodic value noise: `bumps` random levels per period, cosine blended. */
function noise(p: number, bumps: number, seed: number) {
	const u = (p - Math.floor(p)) * bumps
	const i = Math.floor(u)
	const t = (1 - Math.cos(Math.PI * (u - i))) / 2
	return noiseLevel(i, bumps, seed) * (1 - t) + noiseLevel(i + 1, bumps, seed) * t
}

/** d noise / d phase. */
function noiseSlope(p: number, bumps: number, seed: number) {
	const u = (p - Math.floor(p)) * bumps
	const i = Math.floor(u)
	return (noiseLevel(i + 1, bumps, seed) - noiseLevel(i, bumps, seed)) * (Math.PI / 2) * Math.sin(Math.PI * (u - i)) * bumps
}

/**
 * A single notch for a landscape over a range: level everywhere (0), with one
 * smooth well (down to -1 at x = 0) that is `halfWidth` wide to either side.
 * No rim: outside the well the energy is exactly flat, so the knob turns free.
 * `x` and `halfWidth` are in the same unit (phase, or radians).
 */
export function well(x: number, halfWidth: number): number {
	const u = Math.abs(x) / halfWidth
	return u >= 1 ? 0 : -(0.5 + 0.5 * Math.cos(Math.PI * u))
}

/** A coefficient of a shape: shown as a slider, passed to the shape by key. */
export interface ShapeParam {
	key: string
	label: string
	min: number
	max: number
	step: number
	default: number
	hint?: string
	/** 'switch': an on/off coefficient, 0 or 1. */
	kind?: 'switch'
}
export type ShapeValues = Record<string, number>

/**
 * A rough surface: irregular bumps, `grain` of them per period (it repeats
 * every period). Few grains are gravel, many are sandpaper. A fractional grain
 * blends the two whole numbers around it, so it sweeps without a jump. `seed`
 * picks the pattern; the same seed always gives the same surface.
 */
export function rough(p: number, c: ShapeValues = {}): number {
	const grain = Math.max(1, c.grain ?? 7)
	const seed = Math.round(c.seed ?? 11)
	const n = Math.floor(grain)
	const t = grain - n
	return t === 0 ? noise(p, n, seed) : noise(p, n, seed) * (1 - t) + noise(p, n + 1, seed) * t
}

/**
 * A smooth gamma on 0..1 (Schlick's bias), bent by `t` in -1..1: 0 is the
 * identity, above 0 it sags like x ** gamma with gamma > 1, below 0 it bulges.
 * Opposite `t` are point symmetric about (0.5, 0.5): bias(x, -t) = 1 - bias(1 - x, t).
 * Its slope at the ends stays finite (b / (1 - b) and (1 - b) / b with
 * b = (1 - 0.9 t) / 2, so 0.05 to 19 at the extremes), where a power's is
 * infinite or zero, so a curve bent by it stays differentiable.
 */
export function bias(x: number, t: number): number {
	const b = (1 - 0.9 * Math.max(-1, Math.min(1, t))) / 2
	return x / ((1 / b - 2) * (1 - x) + 1)
}

/** d bias / dx. */
export function biasSlope(x: number, t: number): number {
	const k = 1 / ((1 - 0.9 * Math.max(-1, Math.min(1, t))) / 2) - 2
	const d = k * (1 - x) + 1
	return (k + 1) / (d * d)
}

/** The flats of `sine`, held to 0.9 of the period together. */
function sineFlats(c: ShapeValues) {
	let bottom = Math.max(0, c.bottom ?? 0)
	let top = Math.max(0, c.top ?? 0)
	const sum = bottom + top
	if (sum > 0.9) {
		bottom *= 0.9 / sum
		top *= 0.9 / sum
	}
	return {bottom, top, gamma: c.gamma ?? 0}
}

export const shapes = {
	/**
	 * Sinusoidal detent, with optional flat stretches: `bottom` is how much of the
	 * period lies flat in the detent (the knob rests anywhere there, then meets a
	 * firm step: 0.73 is the old plateau), `top` how much lies flat between
	 * detents (free travel, then a narrow well: 0.62 is the old notch). The rest
	 * of the period is a half cosine, so the joins are smooth. The two together
	 * are held to 0.9 of the period, which keeps the steepest slope at about 3.2
	 * times that of the plain sine.
	 *
	 * `gamma` (-1..1) bends the energy the other way, along its height: above 0
	 * the well stays low longer and climbs late (wider rest, steeper step), below
	 * 0 it climbs early and levels off (a narrow well, a broad top); +g and -g are
	 * the same curve turned upside down. It is a smooth gamma (see `bias`): unlike
	 * a power its slope stays finite at both ends, so the torque stays smooth and
	 * is still zero at the detent and at the top.
	 */
	sine: (p: number, c: ShapeValues = {}) => {
		const {bottom, top, gamma} = sineFlats(c)
		if (bottom === 0 && top === 0 && gamma === 0) return -Math.cos(2 * Math.PI * p)
		const u = (dist(p) - bottom / 2) / (0.5 - bottom / 2 - top / 2)
		const e = (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2 // 0 at the detent, 1 at the top
		return 2 * bias(e, gamma) - 1
	},
	/**
	 * Hooke's law: the torque grows in proportion to the distance from the detent
	 * (the energy is a parabola), all the way to the midpoint, where it snaps
	 * over to the next detent. `tip` is how wide that tip-over is, as a share of
	 * the period: 0 is as sharp as the table allows, 0.5 is a triangle-wave torque
	 * (parabolic energy), which feels much like `sine`.
	 */
	hooke: (p: number, c: ShapeValues = {}) => {
		const d = dist(p)
		const a = 0.5 - Math.min(0.5, Math.max(0, c.tip ?? 0.1)) / 2 // the torque peaks here
		if (d <= a) return 4 * d * d
		return 4 * a * a + (8 * a * ((0.5 - a) * (d - a) - (d - a) ** 2 / 2)) / (0.5 - a)
	},
	/**
	 * Ratchet: a slow climb clockwise, then a steep drop behind each tooth.
	 * `rise`: share of the period spent climbing (0.8 a ratchet, 0.93 a cam that
	 * drops off its edge). `curve`: 1 climbs straight; above 1 it starts gentle and
	 * steepens toward the edge (a cam is 1.6). `reverse`: climbs counterclockwise.
	 */
	ratchet: (p: number, c: ShapeValues = {}) => {
		const f = phase(p, c)
		const rise = c.rise ?? 0.8
		return f < rise ? (f / rise) ** (c.curve ?? 1) : (1 - f) / (1 - rise)
	},
	/** Irregular bumps, from gravel (few grains) to sandpaper (many). See `rough`. */
	rough,
	/** No landscape. */
	flat: (_p: number) => 0,
} as const satisfies Record<string, (p: number, c?: ShapeValues) => number>

export type ShapeName = keyof typeof shapes

/**
 * dE/dphase of each shape, written out rather than differenced from samples:
 * the torque table is sampled from these, so it is exact at every sample and a
 * flat stretch ends exactly where the shape says.
 */
const slopes: Record<ShapeName, (p: number, c: ShapeValues) => number> = {
	sine: (p, c) => {
		const {bottom, top, gamma} = sineFlats(c)
		if (bottom === 0 && top === 0 && gamma === 0) return 2 * Math.PI * Math.sin(2 * Math.PI * p)
		const L = 0.5 - bottom / 2 - top / 2
		const u = (dist(p) - bottom / 2) / L
		if (u <= 0 || u >= 1) return 0
		const e = (1 - Math.cos(Math.PI * u)) / 2
		return 2 * biasSlope(e, gamma) * (Math.PI / 2) * Math.sin(Math.PI * u) * (distSign(p) / L)
	},
	hooke: (p, c) => {
		const d = dist(p)
		const a = 0.5 - Math.min(0.5, Math.max(0, c.tip ?? 0.1)) / 2
		const s = d <= a ? 8 * d : (8 * a * (0.5 - d)) / (0.5 - a)
		return s * distSign(p)
	},
	ratchet: (p, c) => {
		const f = phase(p, c)
		const rise = c.rise ?? 0.8
		const curve = c.curve ?? 1
		const s = f < rise ? (curve * (f / rise) ** (curve - 1)) / rise : -1 / (1 - rise)
		return c.reverse ? -s : s
	},
	rough: (p, c) => {
		const grain = Math.max(1, c.grain ?? 7)
		const seed = Math.round(c.seed ?? 11)
		const n = Math.floor(grain)
		const t = grain - n
		return t === 0 ? noiseSlope(p, n, seed) : noiseSlope(p, n, seed) * (1 - t) + noiseSlope(p, n + 1, seed) * t
	},
	flat: () => 0,
}

const reverse = (hint: string): ShapeParam => ({key: 'reverse', label: 'Reverse', kind: 'switch', min: 0, max: 1, step: 1, default: 0, hint})

/** The coefficients each shape takes (none for most). */
export const shapeParams: Partial<Record<ShapeName, readonly ShapeParam[]>> = {
	sine: [
		{key: 'bottom', label: 'Flat bottom', min: 0, max: 0.9, step: 0.01, default: 0, hint: 'Share of the detent spacing that lies flat in the detent: rests anywhere there, then a firm step (0.73: plateau steps)'},
		{key: 'top', label: 'Flat top', min: 0, max: 0.9, step: 0.01, default: 0, hint: 'Share of the detent spacing that lies flat between detents: free travel, then a narrow well (0.62: notches)'},
		{key: 'gamma', label: 'Gamma', min: -1, max: 1, step: 0.01, default: 0, hint: 'Bends the height of the energy, smoothly. Above 0: rests low longer, then a steep climb. Below 0: a narrow well that climbs early to a broad top. +g and -g are the same curve upside down'},
	],
	hooke: [{key: 'tip', label: 'Tip-over', min: 0, max: 0.5, step: 0.01, default: 0.1, hint: 'How wide the snap over the top is, as a share of the detent spacing. 0: as sharp as it gets. 0.5: a triangle-wave torque, close to a sine'}],
	ratchet: [
		{key: 'rise', label: 'Climb', min: 0.5, max: 0.97, step: 0.01, default: 0.8, hint: 'Share of the tooth spent climbing; the rest is the drop. 0.8: a ratchet. 0.93: a cam that drops off its edge'},
		{key: 'curve', label: 'Curve', min: 1, max: 3, step: 0.05, default: 1, hint: '1: a straight climb. Higher starts gentle and gets steep toward the edge (a cam is 1.6)'},
		reverse('Climbs counterclockwise and drops clockwise'),
	],
	rough: [
		{key: 'grain', label: 'Grain', min: 3, max: 64, step: 0.1, default: 7, hint: 'Bumps per period: few are gravel, many are sandpaper'},
		{key: 'seed', label: 'Pattern', min: 1, max: 20, step: 1, default: 11, hint: 'Which random surface. The same number always gives the same one'},
	],
}

/** The default coefficients of a shape, overridden by `values`. */
export function shapeValues(name: ShapeName, values: ShapeValues = {}): ShapeValues {
	const out: ShapeValues = {}
	for (const p of shapeParams[name] ?? []) out[p.key] = Math.max(p.min, Math.min(p.max, values[p.key] ?? p.default))
	return out
}

/** A shape with its coefficients filled in, as an energy function of the phase. */
export function shapeEnergy(name: ShapeName, values: ShapeValues = {}): ShapeEnergy {
	const c = shapeValues(name, values)
	const f = shapes[name] as (p: number, c?: ShapeValues) => number
	const s = slopes[name]
	return Object.assign((p: number) => f(p, c), {slope: (p: number) => s(p, c)})
}

/** dE/dphase of a shape with its coefficients filled in. */
export function shapeSlope(name: ShapeName, values: ShapeValues = {}): (p: number) => number {
	return shapeEnergy(name, values).slope
}

/** An energy function that knows its own derivative (dE/dphase); toWire samples the torque from it. */
export type ShapeEnergy = ((p: number) => number) & {slope: (p: number) => number}
