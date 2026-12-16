// Canvas drawing for the demo: dial, energy landscape, torque trace, shape editor.
// Copyright 2026 Baku Hashimoto. MIT.

import {colorHex, Engine, Global, PF, sampleSpeedBezier, SF, speedBezierGain, type CurvePoint, type RGB, type SpeedBezier, type State, type WireProfile} from '../lib'

const LABEL_FONT = '10px system-ui, sans-serif'

// Everything is achromatic, from the theme's text and border colors. The accent
// color is kept for the live marker only (needle, ball).
const C = {
	line: '#2a2f36',
	dim: '#808894',
	fg: '#e6e6e6',
	curve: 'rgba(230,230,230,0.7)',
	wall: 'rgba(230,230,230,0.07)',
	accent: '#f2b84b',
	knob: '#1b1f24',
	knobHi: '#262b32',
	knobEdge: '#343a43',
}

/** Take the canvas colors from Tweeq's theme variables (set on <body>). */
export function refreshColors() {
	const cs = getComputedStyle(document.body)
	const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
	C.line = v('--tq-color-border', C.line)
	C.dim = v('--tq-color-text-mute', C.dim)
	C.fg = v('--tq-color-text', C.fg)
	C.curve = `color-mix(in srgb, ${C.fg} 70%, transparent)`
	C.wall = `color-mix(in srgb, ${C.fg} 7%, transparent)`
	C.accent = v('--tq-color-accent', C.accent)
	C.knob = v('--tq-color-input', C.knob)
	C.knobHi = v('--tq-color-input-hover', C.knobHi)
	C.knobEdge = v('--tq-color-neutral-hover', C.knobEdge)
}

/** Size a canvas for the device pixel ratio; returns CSS-pixel width/height. */
export function fit(canvas: HTMLCanvasElement, aspect: number) {
	const dpr = Math.min(2, window.devicePixelRatio || 1)
	const w = canvas.clientWidth || canvas.width
	// Wide panes would make the plots very tall: cap the height.
	const h = aspect < 1 ? Math.min(220, Math.round(w * aspect)) : Math.round(w * aspect)
	if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
		canvas.width = Math.round(w * dpr)
		canvas.height = Math.round(h * dpr)
	}
	const ctx = canvas.getContext('2d')!
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
	return {ctx, w, h}
}

export interface DialView {
	state: State | null
	wire: WireProfile | null
	leds: [number, number, number][]
	grabbed: boolean
	/** Marks of a page-driven feel, at profile angles. With them 0 is up. */
	marks?: {angle: number; label: string}[]
	/** Rotation of the scale (rad, clockwise): a profile angle θ is drawn at θ + markOffset from the top. Default: a bounded range centered at the top. */
	markOffset?: number
	/** Body color of the knob. Default: the theme's input color. */
	color?: RGB | null
}

/** Screen angle (rad, canvas convention) for a profile angle: 0 is up, clockwise positive. */
function screenAngle(theta: number, offset: number) {
	return theta + offset - Math.PI / 2
}

export function drawDial(canvas: HTMLCanvasElement, v: DialView) {
	const {ctx, w, h} = fit(canvas, 1)
	ctx.clearRect(0, 0, w, h)
	const cx = w / 2
	const cy = h / 2
	const R = w * 0.36
	const s = v.state
	const p = v.wire
	const angle = s?.angle ?? 0
	const raw = s?.rawAngle ?? 0
	const bounded = !!p && (p.flags & PF.BOUNDED) !== 0
	const sweep = bounded ? p!.maxAngle - p!.minAngle : 0
	const fitsTurn = bounded && sweep <= Math.PI * 1.9
	// Center a bounded range at the top; otherwise 0 is up.
	const offset = v.markOffset ?? (fitsTurn && !v.marks ? -(p!.minAngle + p!.maxAngle) / 2 : 0)
	// Body color: the profile's, shaded like the theme's knob.
	const body = v.color ? colorHex(v.color) : null
	const knob = body ?? C.knob
	const knobEdge = body ?? C.knobEdge

	// LEDs
	const n = v.leds.length
	for (let i = 0; i < n; i++) {
		const a = (i / n) * Math.PI * 2 - Math.PI / 2
		const [r, g, b] = v.leds[i]
		ctx.fillStyle = `rgb(${r},${g},${b})`
		ctx.beginPath()
		ctx.arc(cx + Math.cos(a) * R * 1.33, cy + Math.sin(a) * R * 1.33, 3, 0, Math.PI * 2)
		ctx.fill()
	}

	// Range track
	const trackR = R * 1.16
	ctx.lineWidth = 3
	ctx.lineCap = 'round'
	ctx.strokeStyle = C.line
	ctx.beginPath()
	if (fitsTurn) ctx.arc(cx, cy, trackR, screenAngle(p!.minAngle, offset), screenAngle(p!.maxAngle, offset))
	else ctx.arc(cx, cy, trackR, 0, Math.PI * 2)
	ctx.stroke()

	if (fitsTurn) {
		// Filled part and walls
		ctx.strokeStyle = C.fg
		ctx.beginPath()
		ctx.arc(cx, cy, trackR, screenAngle(p!.minAngle, offset), screenAngle(Math.max(p!.minAngle, angle), offset))
		ctx.stroke()
		for (const [wall, flag] of [
			[p!.minAngle, SF.AT_MIN],
			[p!.maxAngle, SF.AT_MAX],
		] as const) {
			const a = screenAngle(wall, offset)
			const hit = !!s && (s.flags & flag) !== 0
			ctx.strokeStyle = hit ? C.fg : C.dim
			ctx.lineWidth = hit ? 4 : 2
			ctx.beginPath()
			ctx.moveTo(cx + Math.cos(a) * (trackR - 9), cy + Math.sin(a) * (trackR - 9))
			ctx.lineTo(cx + Math.cos(a) * (trackR + 9), cy + Math.sin(a) * (trackR + 9))
			ctx.stroke()
		}
		// Overscroll past a wall
		if (s && Math.abs(raw - angle) > 0.002 && s.flags & (SF.AT_MIN | SF.AT_MAX)) {
			const wall = s.flags & SF.AT_MAX ? p!.maxAngle : p!.minAngle
			ctx.strokeStyle = C.fg
			ctx.lineWidth = 3
			ctx.beginPath()
			const a0 = screenAngle(wall, offset)
			const a1 = screenAngle(raw, offset)
			ctx.arc(cx, cy, trackR, Math.min(a0, a1), Math.max(a0, a1))
			ctx.stroke()
		}
	}

	// Detent ticks
	if (p && p.period > 0) {
		const perTurn = (Math.PI * 2) / p.period
		if (perTurn <= 240) {
			const i0 = Math.round(angle / p.period)
			const span = Math.min(Math.ceil(perTurn / 2), 120)
			ctx.lineWidth = 1.5
			for (let i = i0 - span; i <= i0 + span; i++) {
				const t = i * p.period
				if (bounded && (t < p.minAngle - 1e-6 || t > p.maxAngle + 1e-6)) continue
				if (Math.abs(t - angle) > Math.PI) continue
				const a = screenAngle(t, offset)
				const current = !!s && i === s.index
				ctx.strokeStyle = current ? C.fg : C.dim
				ctx.globalAlpha = current ? 1 : 0.55
				const r0 = R * 1.04
				const r1 = R * (current ? 1.11 : 1.085)
				ctx.beginPath()
				ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
				ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
				ctx.stroke()
			}
			ctx.globalAlpha = 1
		}
	}

	// Marks on the panel around the knob
	if (v.marks) {
		ctx.font = '600 13px system-ui, sans-serif'
		ctx.textAlign = 'center'
		ctx.textBaseline = 'middle'
		for (const m of v.marks) {
			const a = screenAngle(m.angle, offset)
			const near = !!s && Math.abs(raw - m.angle) < 0.12
			ctx.fillStyle = near ? C.fg : C.dim
			ctx.fillText(m.label, cx + Math.cos(a) * R * 1.31, cy + Math.sin(a) * R * 1.31)
		}
		ctx.textAlign = 'start'
		ctx.textBaseline = 'alphabetic'
	}

	// Knob body
	const pressed = !!s && (s.flags & SF.PRESSED) !== 0
	const press = Math.max(0, Math.min(1.5, s?.press ?? 0))
	const kr = R * (1 - 0.025 * Math.min(1, press))
	// Flat: one color, the same as the LEDs and the face of the real knob.
	ctx.fillStyle = knob
	ctx.beginPath()
	ctx.arc(cx, cy, kr, 0, Math.PI * 2)
	ctx.fill()
	ctx.lineWidth = v.grabbed ? 2 : 1.5
	ctx.strokeStyle = pressed ? C.accent : v.grabbed ? C.dim : knobEdge
	ctx.stroke()
	if (press > 0.02) {
		ctx.strokeStyle = C.fg
		ctx.globalAlpha = Math.min(1, press)
		ctx.lineWidth = 3
		ctx.beginPath()
		ctx.arc(cx, cy, kr * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, press))
		ctx.stroke()
		ctx.globalAlpha = 1
	}

	// Pointer mark: the reported angle, which is held still at rest. Only past a
	// wall does it follow the raw angle, to show the overshoot. With backlash it
	// is the knob itself (raw), and a ghost shows where the teeth have taken hold
	// (the value angle) as the knob turns through the play.
	const atWall = !!s && (s.flags & (SF.AT_MIN | SF.AT_MAX)) !== 0
	const play = !!s && !!p && p.backlash > 0
	const pointer = (theta: number) => {
		const a = screenAngle(theta, offset)
		ctx.beginPath()
		ctx.moveTo(cx + Math.cos(a) * kr * 0.72, cy + Math.sin(a) * kr * 0.72)
		ctx.lineTo(cx + Math.cos(a) * kr * 0.95, cy + Math.sin(a) * kr * 0.95)
		ctx.stroke()
	}
	ctx.strokeStyle = C.accent
	ctx.lineWidth = 3
	if (play && !atWall && Math.abs(raw - angle) > 0.002) {
		ctx.globalAlpha = 0.35
		pointer(angle)
		ctx.globalAlpha = 1
	}
	pointer(atWall || play ? raw : angle)
	if (atWall && Math.abs(raw - angle) > 0.002) {
		// Value angle, when it differs (backlash, walls)
		const av = screenAngle(angle, offset)
		ctx.fillStyle = C.fg
		ctx.beginPath()
		ctx.arc(cx + Math.cos(av) * R * 1.04, cy + Math.sin(av) * R * 1.04, 2.5, 0, Math.PI * 2)
		ctx.fill()
	}
}

/**
 * Energy around the current angle, integrated from the engine's own torque so
 * the plot shows what the device really applies (strength cap, end warning,
 * walls).
 */
/** A record that turns with the knob, for the turntable feels. */
/** `finger`: braking force of a finger on the record, 0..1, shown as a meter beside it. */
export function drawRecord(canvas: HTMLCanvasElement, s: State | null, finger = 0) {
	const {ctx, w, h} = fit(canvas, 0.42)
	ctx.clearRect(0, 0, w, h)
	const cx = w / 2
	const cy = h / 2
	const R = Math.min(w, h) / 2 - 6
	const a = (s?.angle ?? 0) - Math.PI / 2 // clockwise positive, marker up at 0
	ctx.fillStyle = C.knob
	ctx.strokeStyle = C.knobEdge
	ctx.lineWidth = 1.5
	ctx.beginPath()
	ctx.arc(cx, cy, R, 0, Math.PI * 2)
	ctx.fill()
	ctx.stroke()
	// Grooves: arcs that do not close, so the rotation shows everywhere.
	ctx.strokeStyle = C.line
	ctx.lineWidth = 1
	for (let i = 0; i < 9; i++) {
		const r = R * (0.42 + 0.06 * i)
		const start = a + i * 2.4
		ctx.beginPath()
		ctx.arc(cx, cy, r, start, start + Math.PI * 1.7)
		ctx.stroke()
	}
	// Label and spindle
	ctx.fillStyle = C.knobHi
	ctx.beginPath()
	ctx.arc(cx, cy, R * 0.34, 0, Math.PI * 2)
	ctx.fill()
	ctx.strokeStyle = C.dim
	ctx.lineWidth = 2
	ctx.beginPath()
	ctx.moveTo(cx + Math.cos(a) * R * 0.1, cy + Math.sin(a) * R * 0.1)
	ctx.lineTo(cx + Math.cos(a) * R * 0.3, cy + Math.sin(a) * R * 0.3)
	ctx.stroke()
	ctx.fillStyle = C.fg
	ctx.beginPath()
	ctx.arc(cx, cy, 2.5, 0, Math.PI * 2)
	ctx.fill()
	// Marker on the rim: the one accent, like the dial's needle.
	ctx.fillStyle = C.accent
	ctx.beginPath()
	ctx.arc(cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92, 4, 0, Math.PI * 2)
	ctx.fill()
	// Speed readout
	if (s) {
		ctx.fillStyle = C.dim
		ctx.font = LABEL_FONT
		ctx.textBaseline = 'alphabetic'
		ctx.fillText(`${((s.velocity * 60) / (2 * Math.PI)).toFixed(1)} rpm`, 6, h - 6)
	}
	// Finger meter: how hard a finger brakes the record.
	const bw = 10
	const bx = Math.round(w - 16 - bw) + 0.5
	const top = 22.5
	const bh = h - 30 - top
	const f = Math.min(1, Math.max(0, finger))
	ctx.fillStyle = C.fg
	ctx.fillRect(bx, top + bh * (1 - f), bw, bh * f)
	ctx.strokeStyle = C.dim
	ctx.lineWidth = 1
	ctx.strokeRect(bx, top, bw, bh)
	ctx.fillStyle = C.dim
	ctx.font = LABEL_FONT
	ctx.textBaseline = 'alphabetic'
	ctx.textAlign = 'right'
	ctx.fillText('finger', w - 6, 14)
	ctx.fillText(`${Math.round(f * 100)}%`, w - 6, h - 6)
	ctx.textAlign = 'left'
}

const ROW = 30
/** Pixels of list travel per radian of knob travel. */
/** The picture of a page-driven feel: a flame of that size, or a bar that full. */
export function drawToy(canvas: HTMLCanvasElement, picture: 'flame' | 'bar' | undefined, level: number) {
	const {ctx, w, h} = fit(canvas, picture === 'flame' ? 0.3 : 0.06)
	ctx.clearRect(0, 0, w, h)
	const v = Math.min(1, Math.max(0, level))
	if (picture === 'bar') {
		const y = h / 2 - 3
		ctx.fillStyle = C.line
		ctx.fillRect(8, y, w - 16, 6)
		ctx.fillStyle = C.accent
		ctx.fillRect(8, y, (w - 16) * v, 6)
		return
	}
	// A burner seen from the side: a ring of small flames that grow with the level.
	const base = h - 14
	ctx.fillStyle = C.knobEdge
	ctx.fillRect(w / 2 - 70, base, 140, 5)
	if (v <= 0) return
	const flicker = (i: number) => 0.9 + 0.1 * Math.sin(performance.now() / 70 + i * 1.7)
	for (let i = 0; i < 9; i++) {
		const x = w / 2 - 60 + i * 15
		const height = (h - 26) * (0.25 + 0.75 * v) * flicker(i)
		const half = 5 + 3 * v
		for (const [scale, color] of [[1, 'rgba(70,140,255,0.85)'], [0.5, 'rgba(190,225,255,0.9)']] as const) {
			ctx.fillStyle = color
			ctx.beginPath()
			ctx.moveTo(x - half * scale, base)
			ctx.quadraticCurveTo(x - half * scale, base - height * scale * 0.5, x, base - height * scale)
			ctx.quadraticCurveTo(x + half * scale, base - height * scale * 0.5, x + half * scale, base)
			ctx.fill()
		}
	}
}

const SCROLL_PX_PER_RAD = 150

/** A list that scrolls with the knob, to see inertial scrolling as well as feel it. */
export function drawScroll(canvas: HTMLCanvasElement, wire: WireProfile | null, s: State | null) {
	const {ctx, w, h} = fit(canvas, 0.42)
	ctx.clearRect(0, 0, w, h)
	if (!wire || !s) return
	const bounded = (wire.flags & PF.BOUNDED) !== 0
	const origin = bounded ? wire.minAngle : 0
	// rawAngle goes past the walls, so overscroll shows as the list pulling away.
	const px = ((s.flags & (SF.AT_MIN | SF.AT_MAX) ? s.rawAngle : s.angle) - origin) * SCROLL_PX_PER_RAD
	const rows = bounded ? Math.max(1, Math.round(((wire.maxAngle - wire.minAngle) * SCROLL_PX_PER_RAD + h) / ROW)) : Infinity
	const first = Math.floor(px / ROW)
	ctx.font = `13px ${getComputedStyle(document.body).getPropertyValue('--tq-font-ui') || 'system-ui'}`
	ctx.textBaseline = 'middle'
	for (let i = first - 1; i <= first + Math.ceil(h / ROW) + 1; i++) {
		if (i < 0 && bounded) continue
		if (i >= rows) break
		const y = i * ROW - px
		const n = ((i % 12) + 12) % 12
		ctx.fillStyle = i % 2 ? C.knob : C.knobHi
		ctx.fillRect(0, y, w, ROW - 1)
		ctx.fillStyle = C.fg
		ctx.globalAlpha = 0.25 + 0.06 * n
		ctx.fillRect(10, y + 8, 14, ROW - 17)
		ctx.globalAlpha = 1
		ctx.fillStyle = C.dim
		ctx.fillText(`Item ${i + 1}`, 36, y + ROW / 2)
		ctx.fillRect(110, y + ROW / 2 - 2, 40 + ((i * 53) % 9) * 18, 4)
	}
	if (bounded) {
		// Scrollbar.
		const total = rows * ROW
		const bar = Math.max(16, (h / total) * h)
		const pos = Math.max(0, Math.min(h - bar, (px / (total - h)) * (h - bar)))
		ctx.fillStyle = C.dim
		ctx.fillRect(w - 5, pos, 3, bar)
	}
}

/** Top of the energy plot, in torque ratio (after the torque limit) times rad. */
const ENERGY_FULL_SCALE = 0.1

function hline(ctx: CanvasRenderingContext2D, y: number, w: number, dash: number[] = []) {
	ctx.strokeStyle = C.line
	ctx.lineWidth = 1
	ctx.setLineDash(dash)
	ctx.beginPath()
	ctx.moveTo(0, y)
	ctx.lineTo(w, y)
	ctx.stroke()
	ctx.setLineDash([])
}

export function drawLandscape(canvas: HTMLCanvasElement, plot: Engine, wire: WireProfile | null, s: State | null) {
	const {ctx, w, h} = fit(canvas, 0.3)
	ctx.clearRect(0, 0, w, h)
	if (!wire) return
	const angle = s?.angle ?? 0
	const raw = s?.rawAngle ?? angle
	const bounded = (wire.flags & PF.BOUNDED) !== 0
	const sweep = wire.maxAngle - wire.minAngle
	let x0: number, x1: number
	if (bounded && sweep <= 2.2) {
		const m = Math.max(0.12, sweep * 0.12)
		x0 = wire.minAngle - m
		x1 = wire.maxAngle + m
	} else {
		const half = Math.min(1.1, Math.max(0.35, wire.period * 3))
		x0 = raw - half
		x1 = raw + half
	}
	const N = 320
	const k = Math.min(wire.endStiffness, plot.global(Global.MAX_SLOPE))
	const torqueAt = (t: number) => {
		const tv = bounded ? Math.max(wire.minAngle, Math.min(wire.maxAngle, t)) : t
		let tq = plot.effectiveGain(tv) * plot.tableTorque(tv)
		if (bounded) {
			if (t > wire.maxAngle) tq -= k * (t - wire.maxAngle)
			else if (t < wire.minAngle) tq -= k * (t - wire.minAngle)
		}
		return tq
	}
	const xs = new Float64Array(N + 1)
	const es = new Float64Array(N + 1)
	const dx = (x1 - x0) / N
	let prev = torqueAt(x0)
	let lo = 0
	for (let i = 0; i <= N; i++) {
		xs[i] = x0 + i * dx
		if (i > 0) {
			const t = torqueAt(xs[i])
			es[i] = es[i - 1] - 0.5 * (t + prev) * dx
			prev = t
		}
		lo = Math.min(lo, es[i])
	}
	// Fixed vertical scale, the same for every feel: the height is the real depth
	// (after the stiffness cap and the torque limit), so a weak detent looks
	// shallow. Only the offset floats: the lowest point in view sits on the floor.
	let inLo = Infinity
	for (let i = 0; i <= N; i++) {
		if (bounded && (xs[i] < wire.minAngle || xs[i] > wire.maxAngle)) continue
		inLo = Math.min(inLo, es[i])
	}
	if (inLo !== Infinity) lo = inLo
	const limit = plot.global(Global.TORQUE_LIMIT)
	const pad = 14
	const X = (t: number) => ((t - x0) / (x1 - x0)) * w
	const Y = (e: number) => Math.max(-10, h - pad - (((e - lo) * limit) / ENERGY_FULL_SCALE) * (h - pad * 2))

	// Scale: energy in torque % times rad
	ctx.font = LABEL_FONT
	ctx.textBaseline = 'alphabetic'
	for (const g of [0, 0.5, 1]) {
		const y = Math.round(h - pad - g * (h - pad * 2)) + 0.5
		hline(ctx, y, w)
		ctx.fillStyle = C.dim
		ctx.fillText(g === 0 ? '0' : `${Math.round(g * ENERGY_FULL_SCALE * 100)} %·rad`, 4, y - 3)
	}

	// Walls
	if (bounded) {
		ctx.fillStyle = C.wall
		ctx.globalAlpha = 0.5
		if (wire.minAngle > x0) ctx.fillRect(0, 0, X(wire.minAngle), h)
		if (wire.maxAngle < x1) ctx.fillRect(X(wire.maxAngle), 0, w - X(wire.maxAngle), h)
		ctx.globalAlpha = 1
	}
	// Detent grid
	if (wire.period > 0 && (x1 - x0) / wire.period < 80) {
		ctx.strokeStyle = C.line
		ctx.lineWidth = 1
		ctx.beginPath()
		for (let i = Math.ceil(x0 / wire.period); i * wire.period <= x1; i++) {
			const x = Math.round(X(i * wire.period)) + 0.5
			ctx.moveTo(x, 0)
			ctx.lineTo(x, h)
		}
		ctx.stroke()
	}
	// Curve
	ctx.strokeStyle = C.curve
	ctx.lineWidth = 1.75
	ctx.lineJoin = 'round'
	ctx.beginPath()
	for (let i = 0; i <= N; i++) {
		const x = X(xs[i])
		const y = Y(es[i])
		if (i === 0) ctx.moveTo(x, y)
		else ctx.lineTo(x, y)
	}
	ctx.stroke()
	// Ball
	const u = Math.max(0, Math.min(N, (raw - x0) / dx))
	const i0 = Math.min(N - 1, Math.floor(u))
	const e = es[i0] + (es[i0 + 1] - es[i0]) * (u - i0)
	ctx.fillStyle = C.accent
	ctx.beginPath()
	ctx.arc(X(raw), Y(e) - 5, 5, 0, Math.PI * 2)
	ctx.fill()
	// Backlash: a ghost where the teeth have taken hold (the value angle), the
	// point the landscape actually pushes from while the knob turns in the play.
	if (s && wire.backlash > 0 && Math.abs(angle - raw) > 0.002) {
		const ug = Math.max(0, Math.min(N, (angle - x0) / dx))
		const j = Math.min(N - 1, Math.floor(ug))
		const eg = es[j] + (es[j + 1] - es[j]) * (ug - j)
		ctx.globalAlpha = 0.35
		ctx.beginPath()
		ctx.arc(X(angle), Y(eg) - 5, 5, 0, Math.PI * 2)
		ctx.fill()
		ctx.globalAlpha = 1
	}
}

export class Trace {
	private buf = new Float32Array(600)
	private hand = new Float32Array(600)
	private head = 0
	/** torque: the motor command. hand: the estimated torque of the hand (State.hand). */
	push(torque: number, hand = 0) {
		this.buf[this.head] = torque
		this.hand[this.head] = hand
		this.head = (this.head + 1) % this.buf.length
	}
	/** Fixed scale: -100%..+100% of the motor's torque, with the torque limit marked. */
	draw(canvas: HTMLCanvasElement, limit = 1) {
		const {ctx, w, h} = fit(canvas, 0.17)
		ctx.clearRect(0, 0, w, h)
		const Y = (v: number) => h / 2 - v * (h / 2 - 4)
		ctx.font = LABEL_FONT
		ctx.textBaseline = 'alphabetic'
		hline(ctx, Math.round(Y(0)) + 0.5, w)
		ctx.fillStyle = C.dim
		ctx.fillText('0', 4, Y(0) - 3)
		ctx.fillText('+100%', 4, 12)
		ctx.fillText('-100%', 4, h - 4)
		if (limit < 0.95) {
			hline(ctx, Math.round(Y(limit)) + 0.5, w, [3, 3])
			hline(ctx, Math.round(Y(-limit)) + 0.5, w, [3, 3])
			ctx.fillStyle = C.dim
			ctx.fillText(`limit ${Math.round(limit * 100)}%`, 4, Y(limit) - 3)
		}
		const n = this.buf.length
		const plot = (buf: Float32Array) => {
			ctx.beginPath()
			for (let i = 0; i < n; i++) {
				const x = (i / (n - 1)) * w
				const y = Y(buf[(this.head + i) % n])
				if (i === 0) ctx.moveTo(x, y)
				else ctx.lineTo(x, y)
			}
			ctx.stroke()
		}
		// The hand estimate: thinner, dimmer and dashed, under the motor torque.
		ctx.strokeStyle = C.dim
		ctx.lineWidth = 1
		ctx.setLineDash([4, 3])
		plot(this.hand)
		ctx.setLineDash([])
		ctx.strokeStyle = C.curve
		ctx.lineWidth = 1.25
		plot(this.buf)
		// Legend, top right.
		ctx.textAlign = 'right'
		ctx.fillStyle = C.dim
		ctx.fillText('motor', w - 30, 12)
		ctx.fillText('hand', w - 30, 24)
		ctx.textAlign = 'left'
		ctx.strokeStyle = C.curve
		ctx.lineWidth = 1.25
		ctx.beginPath()
		ctx.moveTo(w - 26, 8.5)
		ctx.lineTo(w - 4, 8.5)
		ctx.stroke()
		ctx.strokeStyle = C.dim
		ctx.lineWidth = 1
		ctx.setLineDash([4, 3])
		ctx.beginPath()
		ctx.moveTo(w - 26, 20.5)
		ctx.lineTo(w - 4, 20.5)
		ctx.stroke()
		ctx.setLineDash([])
	}
}

/** Shape editor: one period of energy with the detent (sample 0) in the middle. */
export function drawEditor(canvas: HTMLCanvasElement, samples: number[]) {
	const {ctx, w, h} = fit(canvas, 0.28)
	ctx.clearRect(0, 0, w, h)
	const n = samples.length
	const pad = 10
	ctx.strokeStyle = C.line
	ctx.lineWidth = 1
	ctx.beginPath()
	ctx.moveTo(Math.round(w / 2) + 0.5, 0)
	ctx.lineTo(Math.round(w / 2) + 0.5, h)
	ctx.stroke()
	// Fixed scale: energy 0 (bottom of the detent) to 1.
	ctx.font = LABEL_FONT
	ctx.textBaseline = 'alphabetic'
	for (const g of [0, 0.5, 1]) {
		const y = Math.round(h - pad - g * (h - pad * 2)) + 0.5
		hline(ctx, y, w)
		ctx.fillStyle = C.dim
		ctx.fillText(String(g), 4, y - 3)
	}
	ctx.strokeStyle = C.curve
	ctx.lineWidth = 2
	ctx.lineJoin = 'round'
	ctx.beginPath()
	for (let k = 0; k <= n; k++) {
		const i = (k + n / 2) % n // leftmost column is phase 0.5
		const x = (k / n) * w
		const y = h - pad - ((samples[i] + 1) / 2) * (h - pad * 2)
		if (k === 0) ctx.moveTo(x, y)
		else ctx.lineTo(x, y)
	}
	ctx.stroke()
}

/** Pointer position on the editor -> sample index and value. */
export function editorHit(canvas: HTMLCanvasElement, clientX: number, clientY: number, n: number) {
	const r = canvas.getBoundingClientRect()
	const pad = 10
	const k = Math.max(0, Math.min(n - 1, Math.floor(((clientX - r.left) / r.width) * n)))
	const y = (clientY - r.top) / r.height
	const hpx = r.height
	const value = 1 - ((y * hpx - pad) / (hpx - pad * 2)) * 2
	return {column: k, index: (k + n / 2) % n, value: Math.max(-1, Math.min(1, value))}
}

// ---------------------------------------------------------------- speed curve

const CURVE_PAD = {l: 34, r: 12, t: 10, b: 18}
const CURVE_AXES = [4, 6, 8, 10, 12, 16, 20, 30, 40, 60]

/** Speed at the right edge of the plot for a curve: past its end, with room for the line beyond. */
export function speedCurveAxis(b: SpeedBezier): number {
	const want = Math.max(b[3][0] * 1.3, b[3][0] + 2)
	return CURVE_AXES.find(x => x >= want) ?? 60
}

function curvePlot(w: number, h: number, xMax: number) {
	const {l, r, t, b} = CURVE_PAD
	const pw = w - l - r
	const ph = h - t - b
	return {
		X: (speed: number) => l + (speed / xMax) * pw,
		Y: (g: number) => t + (1 - g) * ph,
		speed: (x: number) => ((x - l) / pw) * xMax,
		gain: (y: number) => 1 - (y - t) / ph,
	}
}

export interface SpeedCurveView {
	/** The curve, or the one a first drag starts from while off. */
	bezier: SpeedBezier
	on: boolean
	/** Fade speed (rad/s), drawn instead while the curve is off. */
	fadeSpeed: number
	/** rad/s at the right edge. */
	xMax: number
	/** Smoothed speed of the knob now, rad/s. */
	speed: number
	/** Gain the knob applies now. */
	gain: number
	/** Point under the pointer or being dragged. */
	active: number | null
}

/**
 * Strength of the detents and clicks against the knob's speed: a Bezier (anchors
 * filled, handles hollow) with straight lines past its ends, and the table the knob
 * gets as dots. The live speed shows as a line, and the gain at it as a dot.
 */
export function drawSpeedCurve(canvas: HTMLCanvasElement, v: SpeedCurveView) {
	const {ctx, w, h} = fit(canvas, 0.42)
	ctx.clearRect(0, 0, w, h)
	const {l, r, t, b} = CURVE_PAD
	const P = curvePlot(w, h, v.xMax)

	ctx.font = LABEL_FONT
	ctx.lineWidth = 1
	for (const g of [0, 0.5, 1]) {
		const y = Math.round(P.Y(g)) + 0.5
		ctx.strokeStyle = C.line
		ctx.beginPath()
		ctx.moveTo(l, y)
		ctx.lineTo(w - r, y)
		ctx.stroke()
		ctx.fillStyle = C.dim
		ctx.textAlign = 'right'
		ctx.textBaseline = 'middle'
		ctx.fillText(`${g * 100}%`, l - 5, y)
	}
	ctx.textAlign = 'center'
	ctx.textBaseline = 'top'
	const step = v.xMax <= 8 ? 1 : v.xMax <= 20 ? 2 : v.xMax <= 40 ? 5 : 10
	for (let s = 0; s < v.xMax - step / 2; s += step) ctx.fillText(String(s), P.X(s), h - b + 4)
	ctx.textAlign = 'right'
	ctx.fillText('rad/s', w - r, h - b + 4)
	ctx.textAlign = 'start'

	const trace = (gainAt: (s: number) => number) => {
		ctx.beginPath()
		for (let x = l; x <= w - r; x += 2) {
			const y = P.Y(gainAt(P.speed(x)))
			if (x === l) ctx.moveTo(x, y)
			else ctx.lineTo(x, y)
		}
		ctx.stroke()
	}
	ctx.lineJoin = 'round'
	if (!v.on) {
		// What applies now: Fade speed.
		ctx.strokeStyle = C.curve
		ctx.lineWidth = 2
		trace(s => (v.fadeSpeed > 0 ? 1 / (1 + (s / v.fadeSpeed) ** 2) : 1))
	}
	ctx.globalAlpha = v.on ? 1 : 0.35
	ctx.strokeStyle = C.curve
	ctx.lineWidth = 2
	trace(s => speedBezierGain(v.bezier, s))
	if (v.on) {
		// The table the knob looks up.
		const tbl = sampleSpeedBezier(v.bezier)
		ctx.fillStyle = C.dim
		tbl.fadeCurve.forEach((g, i) => {
			const s = (i / (tbl.fadeCurve.length - 1)) * tbl.fadeCurveSpeed
			if (s > v.xMax) return
			ctx.beginPath()
			ctx.arc(P.X(s), P.Y(g), 1.5, 0, Math.PI * 2)
			ctx.fill()
		})
	}
	// Handles.
	const pts = v.bezier.map(p => [P.X(p[0]), P.Y(p[1])])
	ctx.strokeStyle = C.dim
	ctx.lineWidth = 1
	for (const [a, hd] of [
		[0, 1],
		[3, 2],
	]) {
		ctx.beginPath()
		ctx.moveTo(pts[a][0], pts[a][1])
		ctx.lineTo(pts[hd][0], pts[hd][1])
		ctx.stroke()
	}
	pts.forEach(([x, y], i) => {
		const anchor = i === 0 || i === 3
		const big = v.active === i
		ctx.beginPath()
		ctx.arc(x, y, (anchor ? 4.5 : 3.5) + (big ? 1.5 : 0), 0, Math.PI * 2)
		if (anchor) {
			ctx.fillStyle = C.fg
			ctx.fill()
		} else {
			ctx.fillStyle = C.knob
			ctx.fill()
			ctx.strokeStyle = C.fg
			ctx.lineWidth = 1.5
			ctx.stroke()
		}
	})
	ctx.globalAlpha = 1

	// Live speed.
	const x = P.X(Math.min(Math.abs(v.speed), v.xMax))
	ctx.strokeStyle = C.accent
	ctx.lineWidth = 1.5
	ctx.beginPath()
	ctx.moveTo(x, t)
	ctx.lineTo(x, h - b)
	ctx.stroke()
	ctx.fillStyle = C.accent
	ctx.beginPath()
	ctx.arc(x, P.Y(v.gain), 4.5, 0, Math.PI * 2)
	ctx.fill()
	if (!v.on) {
		ctx.fillStyle = C.dim
		ctx.textBaseline = 'top'
		ctx.fillText(v.fadeSpeed > 0 ? 'Off: Fade speed applies. Drag a point to use a curve' : 'Off. Drag a point to use a curve', l + 6, t + 4)
	}
}

/**
 * Pointer on the speed curve: the point within reach (null: none) and where the
 * pointer is, [rad/s, gain].
 */
export function speedCurveHit(canvas: HTMLCanvasElement, clientX: number, clientY: number, b: SpeedBezier, xMax: number) {
	const rect = canvas.getBoundingClientRect()
	const P = curvePlot(rect.width, rect.height, xMax)
	const px = clientX - rect.left
	const py = clientY - rect.top
	let index: number | null = null
	let best = 14
	// Anchors win over handles sitting on them.
	for (const i of [0, 3, 1, 2]) {
		const d = Math.hypot(P.X(b[i][0]) - px, P.Y(b[i][1]) - py)
		if (d < best - (i === 1 || i === 2 ? 2 : 0)) {
			best = d
			index = i
		}
	}
	const at: CurvePoint = [Math.max(0, Math.min(xMax, P.speed(px))), Math.max(0, Math.min(1, P.gain(py)))]
	return {index, at}
}

// ---------------------------------------------------------------- film

/** One frame of a short loop: a ball that bounces once a second (24 frames) and drifts sideways. */
function drawFrame(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, f: number, small: boolean) {
	ctx.save()
	ctx.beginPath()
	ctx.rect(x, y, w, h)
	ctx.clip()
	ctx.fillStyle = `color-mix(in srgb, ${C.fg} 8%, ${C.knob})`
	ctx.fillRect(x, y, w, h)
	const ground = y + h * 0.82
	ctx.strokeStyle = C.dim
	ctx.lineWidth = small ? 1 : 2
	ctx.beginPath()
	ctx.moveTo(x, ground)
	ctx.lineTo(x + w, ground)
	ctx.stroke()

	const fr = ((f % 96) + 96) % 96
	const u = (((f % 24) + 24) % 24) / 24 // 0 at the bounce
	const lift = 4 * u * (1 - u) // a parabola: up and down in a second
	const r = h * 0.09
	// Squashed on the frame it lands, stretched on the ones next to it.
	const squash = u === 0 ? 0.6 : u < 0.05 || u > 0.95 ? 1.2 : 1
	const bx = x + w * (0.5 + 0.32 * Math.sin((2 * Math.PI * fr) / 96))
	const by = ground - r * squash - lift * h * 0.55
	ctx.fillStyle = C.line
	ctx.globalAlpha = 0.8
	ctx.beginPath()
	ctx.ellipse(bx, ground + 1, r * (1.2 - lift * 0.5), r * 0.22, 0, 0, Math.PI * 2)
	ctx.fill()
	ctx.globalAlpha = 1
	ctx.fillStyle = C.accent
	ctx.beginPath()
	ctx.ellipse(bx, by, r / Math.sqrt(squash), r * squash, 0, 0, Math.PI * 2)
	ctx.fill()
	ctx.restore()
}

/**
 * A film the timecode scrubs: the frame at the readout, big, and a strip of the
 * frames around it that slides with the knob between detents.
 * `frame`: the readout's frame. `position`: where the strip is, in frames, fractional.
 */
export function drawFilm(canvas: HTMLCanvasElement, frame: number, position: number, label: string) {
	const {ctx, w, h} = fit(canvas, 0.78)
	ctx.clearRect(0, 0, w, h)
	const pad = 8
	const stripH = Math.round(h * 0.2)
	const pw = Math.min(w - pad * 2, ((h - stripH - pad * 3) * 16) / 9)
	const ph = (pw * 9) / 16
	const px = (w - pw) / 2
	drawFrame(ctx, px, pad, pw, ph, frame, false)
	// Burned-in timecode.
	ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace'
	ctx.textBaseline = 'bottom'
	ctx.textAlign = 'right'
	ctx.fillStyle = C.fg
	ctx.fillText(label, px + pw - 8, pad + ph - 6)
	ctx.textAlign = 'start'

	// Film strip: frames slide by as the knob turns.
	const sy = pad * 2 + ph
	const th = stripH - 10
	const tw = (th * 16) / 9
	ctx.fillStyle = C.line
	ctx.fillRect(0, sy, w, stripH)
	const center = w / 2
	const span = Math.ceil(center / (tw + 4)) + 1
	const base = Math.round(position)
	for (let i = base - span; i <= base + span; i++) {
		const x = center + (i - position) * (tw + 4) - tw / 2
		drawFrame(ctx, x, sy + 5, tw, th, i, true)
		if (i === frame) {
			ctx.strokeStyle = C.accent
			ctx.lineWidth = 2
			ctx.strokeRect(x - 1, sy + 4, tw + 2, th + 2)
		}
	}
	// The playhead.
	ctx.fillStyle = C.fg
	ctx.fillRect(center - 1, sy, 2, stripH)
}
