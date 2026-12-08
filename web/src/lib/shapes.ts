// Energy landscapes over one period, phase 0..1, with the detent at phase 0.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

const dist = (p: number) => {
	const f = p - Math.floor(p)
	return Math.min(f, 1 - f) // distance to the detent, 0..0.5
}

/** Phase within the period, 0..1, mirrored when the `reverse` coefficient is on. */
const phase = (p: number, c: ShapeValues) => {
	const q = c.reverse ? -p : p
	return q - Math.floor(q)
}

/** Smooth periodic value noise: `bumps` random levels per period, cosine blended. */
function noise(p: number, bumps: number, seed: number) {
	const level = (i: number) => {
		const x = Math.sin((((i % bumps) + bumps) % bumps) * 127.1 + seed * 311.7) * 43758.5453
		return (x - Math.floor(x)) * 2 - 1
	}
	const u = (p - Math.floor(p)) * bumps
	const i = Math.floor(u)
	const t = (1 - Math.cos(Math.PI * (u - i))) / 2
	return level(i) * (1 - t) + level(i + 1) * t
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

export const shapes = {
	/** Smooth sinusoidal detent. */
	sine: (p: number) => -Math.cos(2 * Math.PI * p),
	/** Narrow well with free travel in between. `width`: its size as a share of the period. */
	notch: (p: number, c: ShapeValues = {}) => -Math.exp(-((dist(p) / (c.width ?? 0.11)) ** 2)),
	/** Flat bottom with steep sides: rests anywhere near the detent, firm step between. */
	plateau: (p: number) => (2 * dist(p)) ** 6,
	/**
	 * Triangle-wave torque (piecewise parabolic energy). At the same strength it
	 * feels close to `sine` and its energy looks almost the same; it is a little
	 * softer around the detent and keeps more of the peak torque towards the top.
	 * Its steepest slope is 4 x strength per period against 2 pi x strength for
	 * `sine`, so under the stiffness cap it reaches about 1.57 times the peak
	 * torque. For a crisp tip-over use `hooke` with a small `tip`.
	 */
	crest: (p: number) => {
		const d = dist(p)
		return d < 0.25 ? 2 * d * d : 0.25 - 2 * (0.5 - d) ** 2
	},
	/**
	 * Hooke's law: the torque grows in proportion to the distance from the detent
	 * (the energy is a parabola), all the way to the midpoint, where it snaps
	 * over to the next detent. `tip` is how wide that tip-over is, as a share of
	 * the period: 0 is as sharp as the table allows, 0.5 is `crest`.
	 */
	hooke: (p: number, c: ShapeValues = {}) => {
		const d = dist(p)
		const a = 0.5 - Math.min(0.5, Math.max(0, c.tip ?? 0.1)) / 2 // the torque peaks here
		if (d <= a) return 4 * d * d
		return 4 * a * a + (8 * a * ((0.5 - a) * (d - a) - (d - a) ** 2 / 2)) / (0.5 - a)
	},
	/** Ratchet: easy clockwise, steep drop behind each tooth. `reverse`: easy counterclockwise. */
	ratchet: (p: number, c: ShapeValues = {}) => {
		const f = phase(p, c)
		return f < 0.8 ? f / 0.8 : (1 - f) / 0.2
	},
	/** A coarse detent with three lighter sub-ticks in between (two-scale). */
	twoScale: (p: number) => -Math.cos(2 * Math.PI * p) - 0.35 * Math.cos(8 * Math.PI * p),
	/** Cam: a long slow climb clockwise, then it drops off the edge. `reverse`: climbs counterclockwise. */
	cam: (p: number, c: ShapeValues = {}) => {
		const f = phase(p, c)
		return f < 0.93 ? (f / 0.93) ** 1.6 : (1 - f) / 0.07
	},
	/** Irregular bumps, from gravel (few grains) to sandpaper (many). See `rough`. */
	rough,
	/** No landscape. */
	flat: (_p: number) => 0,
} as const satisfies Record<string, (p: number, c?: ShapeValues) => number>

export type ShapeName = keyof typeof shapes

const reverse = (hint: string): ShapeParam => ({key: 'reverse', label: 'Reverse', kind: 'switch', min: 0, max: 1, step: 1, default: 0, hint})

/** The coefficients each shape takes (none for most). */
export const shapeParams: Partial<Record<ShapeName, readonly ShapeParam[]>> = {
	notch: [{key: 'width', label: 'Width', min: 0.04, max: 0.3, step: 0.005, default: 0.11, hint: 'How wide the well is, as a share of the detent spacing'}],
	hooke: [{key: 'tip', label: 'Tip-over', min: 0, max: 0.5, step: 0.01, default: 0.1, hint: 'How wide the snap over the top is, as a share of the detent spacing. 0: as sharp as it gets. 0.5: the same as Crest'}],
	ratchet: [reverse('Easy counterclockwise, steep clockwise')],
	cam: [reverse('Climbs counterclockwise and drops off clockwise')],
	rough: [
		{key: 'grain', label: 'Grain', min: 3, max: 16, step: 0.1, default: 7, hint: 'Bumps per period: few are gravel, many are sandpaper'},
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
export function shapeEnergy(name: ShapeName, values: ShapeValues = {}): (p: number) => number {
	const c = shapeValues(name, values)
	const f = shapes[name] as (p: number, c?: ShapeValues) => number
	return (p: number) => f(p, c)
}
