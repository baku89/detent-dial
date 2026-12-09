// The speed curve as a cubic Bezier: strength of the detents and clicks (0..1)
// against the knob's speed (rad/s). The knob gets it as a table (fadeCurve,
// fadeCurveSpeed) it looks up linearly.

import {FADE_CURVE_POINTS} from './protocol'

/** [speed rad/s, gain 0..1] */
export type CurvePoint = [number, number]
/** Start anchor, its handle, the end anchor's handle, end anchor. */
export type SpeedBezier = [CurvePoint, CurvePoint, CurvePoint, CurvePoint]

/** Past the end the line goes on along the end's tangent up to this many times the end speed, then holds. */
const EXTEND_SPAN = 2
/** The table never reaches past this, rad/s. */
const MAX_TABLE_SPEED = 60

/**
 * Keep the curve a function of speed: speeds from 0, the start no later than the end,
 * the handles' speeds between the anchors, gains 0..1.
 */
export function normalizeSpeedBezier(b: SpeedBezier): SpeedBezier {
	const g = (v: number) => Math.max(0, Math.min(1, v))
	const x0 = Math.max(0, b[0][0])
	const x3 = Math.max(x0, b[3][0])
	const x = (v: number) => Math.max(x0, Math.min(x3, v))
	return [
		[x0, g(b[0][1])],
		[x(b[1][0]), g(b[1][1])],
		[x(b[2][0]), g(b[2][1])],
		[x3, g(b[3][1])],
	]
}

const cubic = (a: number, b: number, c: number, d: number, t: number) => {
	const u = 1 - t
	return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
}

/** Slope (gain per rad/s) of the tangent at an end, 0 when it is vertical or the handles sit on the anchor. */
function endSlope(b: SpeedBezier, end: 0 | 3): number {
	const [a, n1, n2] = end === 0 ? [b[0], b[1], b[2]] : [b[3], b[2], b[1]]
	for (const n of [n1, n2]) {
		const dx = a[0] - n[0]
		const dy = a[1] - n[1]
		if (Math.hypot(dx, dy) > 1e-6) return Math.abs(dx) > 1e-6 ? dy / dx : 0
	}
	return 0
}

/** Gain at a speed: the Bezier between its anchors, straight lines along its tangents outside, 0..1. */
export function speedBezierGain(bezier: SpeedBezier, speed: number): number {
	const b = normalizeSpeedBezier(bezier)
	const s = Math.abs(speed)
	const [x0, y0] = b[0]
	const [x3, y3] = b[3]
	let g: number
	if (s <= x0) g = y0 + endSlope(b, 0) * (s - x0)
	else if (s >= x3) g = y3 + endSlope(b, 3) * (s - x3)
	else {
		// x(t) rises with t while the handles stay between the anchors.
		let lo = 0
		let hi = 1
		for (let k = 0; k < 40; k++) {
			const t = (lo + hi) / 2
			if (cubic(x0, b[1][0], b[2][0], x3, t) < s) lo = t
			else hi = t
		}
		g = cubic(y0, b[1][1], b[2][1], y3, (lo + hi) / 2)
	}
	return Math.max(0, Math.min(1, g))
}

/**
 * The table the knob looks up: FADE_CURVE_POINTS gains (0..1) evenly spaced from 0 to
 * fadeCurveSpeed, held past the end. It reaches as far as the line past the end
 * keeps changing, up to EXTEND_SPAN times the end speed.
 */
export function sampleSpeedBezier(bezier: SpeedBezier): {fadeCurve: number[]; fadeCurveSpeed: number} {
	const b = normalizeSpeedBezier(bezier)
	const [x3, y3] = b[3]
	const slope = endSlope(b, 3)
	let range = x3
	if (Math.abs(slope) > 1e-9) range = x3 + ((slope < 0 ? 0 : 1) - y3) / slope
	range = Math.min(range, Math.max(x3 * EXTEND_SPAN, x3 + 1), MAX_TABLE_SPEED)
	range = Math.max(range, 0.1)
	const fadeCurve = Array.from({length: FADE_CURVE_POINTS}, (_, i) => speedBezierGain(b, (i / (FADE_CURVE_POINTS - 1)) * range))
	return {fadeCurve, fadeCurveSpeed: range}
}
