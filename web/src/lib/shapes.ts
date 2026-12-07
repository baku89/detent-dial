// Energy landscapes over one period, phase 0..1, with the detent at phase 0.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

const dist = (p: number) => {
	const f = p - Math.floor(p)
	return Math.min(f, 1 - f) // distance to the detent, 0..0.5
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

export const shapes = {
	/** Smooth sinusoidal detent. */
	sine: (p: number) => -Math.cos(2 * Math.PI * p),
	/** Narrow well with free travel in between. */
	notch: (p: number) => -Math.exp(-((dist(p) / 0.11) ** 2)),
	/** Flat bottom with steep sides: rests anywhere near the detent, firm step between. */
	plateau: (p: number) => (2 * dist(p)) ** 6,
	/**
	 * Triangle-wave torque (piecewise parabolic energy): the firmest detent for
	 * a given stiffness cap, with a crisp tip-over half way.
	 */
	crest: (p: number) => {
		const d = dist(p)
		return d < 0.25 ? 2 * d * d : 0.25 - 2 * (0.5 - d) ** 2
	},
	/** Ratchet: easy clockwise, steep drop behind each tooth. */
	ratchet: (p: number) => {
		const f = p - Math.floor(p)
		return f < 0.8 ? f / 0.8 : (1 - f) / 0.2
	},
	/** A coarse detent with three lighter sub-ticks in between (two-scale). */
	twoScale: (p: number) => -Math.cos(2 * Math.PI * p) - 0.35 * Math.cos(8 * Math.PI * p),
	/** Cam: a long slow climb, then it drops off the edge. */
	cam: (p: number) => {
		const f = p - Math.floor(p)
		return f < 0.93 ? (f / 0.93) ** 1.6 : (1 - f) / 0.07
	},
	/** Coarse irregular bumps (repeats every period). */
	gravel: (p: number) => noise(p, 7, 11),
	/** Fine irregular grain (repeats every period). */
	sandpaper: (p: number) => noise(p, 16, 5),
	/** No landscape. */
	flat: (_p: number) => 0,
} as const

export type ShapeName = keyof typeof shapes
