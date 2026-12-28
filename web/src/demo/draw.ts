// Canvas drawing for the demo: dial, energy landscape, torque trace, shape editor.
// Copyright 2026 Baku Hashimoto. MIT.

import {colorHex, Engine, Global, PF, sampleSpeedBezier, SF, speedBezierGain, type CurvePoint, type RGB, type SpeedBezier, type State, type WireProfile} from '../lib'
import type {Side} from './pressWays'
import {DIAL_STEP, FULL_PRESS, HALF_PRESS, hsvToRgb, PRESS_SPAN, type Finder, type Hsv, type Menu, SPIN_NUMBERS} from './toys'

// Everything is achromatic, from the theme's text and border colors. What is live
// (the ball, the tilt, a press) has the hue of the LED; the knob's own pointer is white.
const C = {
	line: '#2a2f36',
	dim: '#808894',
	fg: '#e6e6e6',
	live: '#e6e6e6',
	curve: 'rgba(230,230,230,0.7)',
	wall: 'rgba(230,230,230,0.07)',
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
	C.knob = v('--tq-color-input', C.knob)
	C.knobHi = v('--tq-color-input-hover', C.knobHi)
	C.knobEdge = v('--tq-color-neutral-hover', C.knobEdge)
}

/** Size a canvas for the device pixel ratio; returns CSS-pixel width/height. */
export function fit(canvas: HTMLCanvasElement, aspect: number) {
	const dpr = Math.min(2, window.devicePixelRatio || 1)
	// canvas.width is in device pixels: without the division a canvas with no layout would grow every frame.
	const w = canvas.clientWidth || canvas.width / dpr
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
	grabbed: boolean
	/** Rotation of the scale (rad, clockwise): a profile angle θ is drawn at θ + markOffset from the top. Default: a bounded range centered at the top. */
	markOffset?: number
	/** The side that is held down. */
	side?: Side | null
	/** Color of the LED under the knob, shown as the knob's drop shadow. Default: a plain dark shadow. */
	color?: RGB | null
	/** A bar inside the knob, that full (0..1). */
	bar?: number
}

/** Screen angle (rad, canvas convention) for a profile angle: 0 is up, clockwise positive. */
function screenAngle(theta: number, offset: number) {
	return theta + offset - Math.PI / 2
}

/** A color as light: the same hue at full brightness. The colors of the feels are dark, and a dark shadow does not read as a lamp. */
function glow(c: RGB): RGB {
	const k = 255 / Math.max(...c)
	return c.map(v => Math.round(v * k)) as RGB
}

/** The live color for all the pictures: the light of the LED, a little toward white so a deep blue still reads. */
export function setLive(c: RGB | null | undefined) {
	C.live = c && Math.max(...c) > 0 ? `color-mix(in srgb, ${colorHex(glow(c))} 80%, white)` : C.fg
}

/** How far from the pointer the scale shows where it goes on for more than a turn, and where it starts to fade (rad). */
const SCALE_REACH = (120 * Math.PI) / 180
const SCALE_CLEAR = (40 * Math.PI) / 180
/** 1 near the pointer, 0 from SCALE_REACH on: what is there belongs to another turn. */
function scaleFade(d: number) {
	const x = Math.max(0, Math.min(1, (SCALE_REACH - Math.abs(d)) / (SCALE_REACH - SCALE_CLEAR)))
	return x * x * (3 - 2 * x)
}

/** Share of the square a picture takes when the value stands under it. */
const SCENE = 0.82
/** Where a round thing stands in that share, from its top, and in the whole square. */
const SCENE_CENTER = 0.52
export const ROUND_CENTER = SCENE * SCENE_CENTER
/** A picture in place of the dial: the same square, so nothing on the page moves. */
function fitScene(canvas: HTMLCanvasElement, panel = false, share = SCENE) {
	const {ctx, w, h} = fit(canvas, 1)
	ctx.clearRect(0, 0, w, h)
	const height = Math.round(h * share)
	if (panel) {
		ctx.beginPath()
		ctx.roundRect(0, 0, w, height, 8)
		ctx.clip()
		ctx.fillStyle = C.knob
		ctx.fillRect(0, 0, w, height)
	}
	return {ctx, w, h: height}
}
/** The light of the LED under what is filled inside `paint`, as under the knob. */
function lit(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, color: RGB | null | undefined, R: number, paint: () => void) {
	const dpr = canvas.width / (canvas.clientWidth || canvas.width)
	ctx.save()
	ctx.shadowColor = color && Math.max(...color) > 0 ? colorHex(glow(color)) : 'rgba(0,0,0,0.5)'
	ctx.shadowBlur = R * 0.3 * dpr
	ctx.shadowOffsetY = R * 0.06 * dpr
	paint()
	ctx.restore()
}

export function drawDial(canvas: HTMLCanvasElement, v: DialView) {
	setLive(v.color)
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
	const offset = v.markOffset ?? (fitsTurn ? -(p!.minAngle + p!.maxAngle) / 2 : 0)
	const pressed = !!s && (s.flags & SF.PRESSED) !== 0
	const press = Math.max(0, Math.min(1.5, s?.press ?? 0))
	const kr = R * (1 - 0.025 * Math.min(1, press))

	// Drop shadow in the LED's color, under the track and the ticks: the light that
	// comes out from beneath the knob. The canvas measures shadows in device pixels.
	const dpr = canvas.width / w
	ctx.save()
	ctx.shadowColor = v.color && Math.max(...v.color) > 0 ? colorHex(glow(v.color)) : 'rgba(0,0,0,0.5)'
	ctx.shadowBlur = R * 0.3 * dpr
	ctx.shadowOffsetY = R * 0.06 * dpr
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, kr, 0, Math.PI * 2)
	ctx.fill()
	ctx.restore()

	// The scale around the knob. More than a turn does not fit: then only the part by the pointer shows.
	const fades = !!p && !fitsTurn
	const trackR = R * 1.16
	ctx.lineWidth = 3
	ctx.lineCap = 'round'

	if (fitsTurn) {
		// Filled part and walls
		ctx.strokeStyle = C.fg
		ctx.beginPath()
		ctx.arc(cx, cy, trackR, screenAngle(p!.minAngle, offset), screenAngle(Math.max(p!.minAngle, angle), offset))
		ctx.stroke()
	}
	if (bounded && (fitsTurn || fades)) {
		for (const [wall, flag] of [
			[p!.minAngle, SF.AT_MIN],
			[p!.maxAngle, SF.AT_MAX],
		] as const) {
			ctx.globalAlpha = fades ? scaleFade(wall - angle) : 1
			if (ctx.globalAlpha === 0) continue
			const a = screenAngle(wall, offset)
			const hit = !!s && (s.flags & flag) !== 0
			ctx.strokeStyle = hit ? C.fg : C.dim
			ctx.lineWidth = hit ? 4 : 2
			ctx.beginPath()
			ctx.moveTo(cx + Math.cos(a) * (trackR - 9), cy + Math.sin(a) * (trackR - 9))
			ctx.lineTo(cx + Math.cos(a) * (trackR + 9), cy + Math.sin(a) * (trackR + 9))
			ctx.stroke()
		}
		ctx.globalAlpha = 1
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
		if (perTurn <= 300) {
			const i0 = Math.round(angle / p.period)
			const span = Math.min(Math.ceil(perTurn / 2), 120)
			for (let i = i0 - span; i <= i0 + span; i++) {
				const t = i * p.period
				if (bounded && (t < p.minAngle - 1e-6 || t > p.maxAngle + 1e-6)) continue
				const seen = fades ? scaleFade(t - angle) : 1
				if (Math.abs(t - angle) > Math.PI || seen === 0) continue
				const a = screenAngle(t, offset)
				const current = !!s && i === s.index
				ctx.strokeStyle = current ? C.fg : C.dim
				ctx.globalAlpha = (current ? 1 : 0.55) * seen
				ctx.lineWidth = current ? 4 : 1.5
				const r0 = R * 1.04
				const r1 = R * (current ? 1.12 : 1.085)
				ctx.beginPath()
				ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
				ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
				ctx.stroke()
			}
			ctx.globalAlpha = 1
		}
	}

	// Knob body
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, kr, 0, Math.PI * 2)
	ctx.fill()
	ctx.lineWidth = v.grabbed ? 2 : 1.5
	ctx.strokeStyle = pressed ? C.live : v.grabbed ? C.dim : C.knobEdge
	ctx.stroke()
	if (press > 0.02) {
		ctx.strokeStyle = C.live
		ctx.globalAlpha = Math.min(1, press)
		ctx.lineWidth = 3
		ctx.beginPath()
		ctx.arc(cx, cy, kr * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, press))
		ctx.stroke()
		ctx.globalAlpha = 1
	}

	// A side held down: its quarter of the rim.
	if (v.side) {
		const a = {right: 0, down: 0.5, left: 1, up: 1.5}[v.side] * Math.PI
		ctx.strokeStyle = C.live
		ctx.lineWidth = 6
		ctx.beginPath()
		ctx.arc(cx, cy, kr - 5, a - Math.PI / 5, a + Math.PI / 5)
		ctx.stroke()
	}

	if (v.bar !== undefined) {
		const half = R * 0.42
		const y = cy + R * 0.48
		ctx.fillStyle = C.line
		ctx.fillRect(cx - half, y, half * 2, 5)
		ctx.fillStyle = C.live
		ctx.fillRect(cx - half, y, half * 2 * Math.min(1, Math.max(0, v.bar)), 5)
	}

	// Tilt: a dot that leaves the center the way the knob is pushed over (1 = all the way)
	const tx = s?.tiltX ?? 0
	const ty = s?.tiltY ?? 0
	const tilt = Math.hypot(tx, ty)
	if (tilt > 0.005) {
		const reach = (kr * 0.62 * Math.min(1, tilt)) / tilt
		ctx.fillStyle = C.live
		ctx.beginPath()
		ctx.arc(cx + tx * reach, cy - ty * reach, 7, 0, Math.PI * 2)
		ctx.fill()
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
	ctx.strokeStyle = '#fff'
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
export function drawRecord(canvas: HTMLCanvasElement, s: State | null, finger = 0, color?: RGB | null, valueBelow = false) {
	const {ctx, w, h} = fitScene(canvas, false, valueBelow ? SCENE : 1)
	const cx = w / 2
	const cy = h / 2
	const R = Math.min(w, h) * 0.375 // leaves room for the light all around
	const a = (s?.angle ?? 0) - Math.PI / 2 // clockwise positive, marker up at 0
	ctx.fillStyle = C.knob
	ctx.strokeStyle = C.knobEdge
	ctx.lineWidth = 1.5
	ctx.beginPath()
	ctx.arc(cx, cy, R, 0, Math.PI * 2)
	lit(canvas, ctx, color, R, () => ctx.fill())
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
	// Marker on the rim, like the dial's pointer.
	ctx.fillStyle = C.live
	ctx.beginPath()
	ctx.arc(cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92, 4, 0, Math.PI * 2)
	ctx.fill()
	// Finger meter: how hard a finger brakes the record.
	const bw = 10
	const bx = Math.round(w - 1 - bw) - 0.5
	const top = Math.round(h * 0.2) + 0.5
	const bh = Math.round(h * 0.6)
	const f = Math.min(1, Math.max(0, finger))
	ctx.fillStyle = C.fg
	ctx.fillRect(bx, top + bh * (1 - f), bw, bh * f)
	ctx.strokeStyle = C.dim
	ctx.lineWidth = 1
	ctx.strokeRect(bx, top, bw, bh)
}

/** The hue around the outside, and in the square saturation to the right and value up: the ways the knob leans. */
export function drawColor(canvas: HTMLCanvasElement, hsv: Hsv) {
	const {ctx, w, h} = fitScene(canvas)
	const [cx, cy] = [w / 2, h * SCENE_CENTER]
	const R = h * 0.385 // leaves room for the light all around
	const band = R * 0.13
	const now = colorHex(hsvToRgb(hsv))
	const pure = colorHex(hsvToRgb({h: hsv.h, s: 1, v: 1}))
	const dpr = canvas.width / w
	const hues = ctx.createConicGradient(-Math.PI / 2, cx, cy)
	for (let i = 0; i <= 12; i++) hues.addColorStop(i / 12, colorHex(hsvToRgb({h: i * 30, s: 1, v: 1})))
	// The light of the LED: the color itself, so black gives none.
	ctx.save()
	ctx.shadowColor = now
	ctx.shadowBlur = R * 0.25 * dpr
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, R, 0, Math.PI * 2)
	ctx.fill()
	ctx.restore()
	ctx.strokeStyle = hues
	ctx.lineWidth = band
	ctx.beginPath()
	ctx.arc(cx, cy, R - band / 2, 0, Math.PI * 2)
	ctx.stroke()

	const side = R * 1.1
	const [x0, y0] = [cx - side / 2, cy - side / 2]
	const across = ctx.createLinearGradient(x0, 0, x0 + side, 0)
	across.addColorStop(0, '#fff')
	across.addColorStop(1, pure)
	const down = ctx.createLinearGradient(0, y0, 0, y0 + side)
	down.addColorStop(0, 'rgba(0,0,0,0)')
	down.addColorStop(1, 'rgba(0,0,0,1)')
	for (const fill of [across, down]) {
		ctx.fillStyle = fill
		ctx.beginPath()
		ctx.roundRect(x0, y0, side, side, 4)
		ctx.fill()
	}

	const spot = (x: number, y: number, r: number, fill: string) => {
		ctx.beginPath()
		ctx.arc(x, y, r, 0, Math.PI * 2)
		ctx.fillStyle = fill
		ctx.fill()
		ctx.strokeStyle = 'rgba(0,0,0,0.6)'
		ctx.lineWidth = 5
		ctx.stroke()
		ctx.strokeStyle = '#fff'
		ctx.lineWidth = 2.5
		ctx.stroke()
	}
	const a = (hsv.h * Math.PI) / 180 - Math.PI / 2
	spot(cx + Math.cos(a) * (R - band / 2), cy + Math.sin(a) * (R - band / 2), band * 0.62, pure)
	spot(x0 + side * hsv.s, y0 + side * (1 - hsv.v), 11, now)
}

/**
 * The dial of a rotary phone: the holes turn with the knob, and the digit whose
 * hole is wound up to the stop is dialed.
 */
export function drawPhone(canvas: HTMLCanvasElement, angle: number, color?: RGB | null) {
	const {ctx, w, h} = fitScene(canvas)
	const [cx, cy] = [w / 2, h * SCENE_CENTER]
	const R = h * 0.4
	const ring = R * 0.72 // the holes sit here
	const hole = R * 0.15
	const STOP = (30 * Math.PI) / 180 // canvas angle of the last place a hole gets to: four o'clock
	const at = (a: number, r: number) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const
	const disc = (r: number) => {
		ctx.beginPath()
		ctx.arc(cx, cy, r, 0, Math.PI * 2)
	}
	ctx.fillStyle = C.knob
	disc(R)
	lit(canvas, ctx, color, R * 0.8, () => ctx.fill())
	// The holes, each with its digit: they go round together, the digits upright.
	ctx.font = `600 ${Math.round(R * 0.19)}px ${uiFont()}`
	ctx.textAlign = 'center'
	ctx.textBaseline = 'middle'
	for (let n = 1; n <= 10; n++) {
		const [x, y] = at(STOP - n * DIAL_STEP + angle, ring)
		ctx.fillStyle = C.fg
		ctx.beginPath()
		ctx.arc(x, y, hole, 0, Math.PI * 2)
		ctx.fill()
		ctx.fillStyle = C.knob
		ctx.fillText(String(n % 10), x, y + R * 0.01)
	}
	ctx.textAlign = 'start'
	ctx.textBaseline = 'alphabetic'
	ctx.lineWidth = 1.5
	ctx.strokeStyle = C.knobEdge
	disc(R)
	ctx.stroke()
	disc(R * 0.36)
	ctx.stroke()

	// The finger stop does not turn: it reaches in right behind the last place of a hole.
	const end = STOP + (hole + R * 0.035) / ring
	ctx.strokeStyle = C.dim
	ctx.lineWidth = R * 0.05
	ctx.lineCap = 'round'
	ctx.beginPath()
	ctx.moveTo(...at(end, R * 1.04))
	ctx.lineTo(...at(end, ring - hole * 0.4))
	ctx.stroke()
	ctx.lineCap = 'butt'
}

const ROW = 30
/** Pixels of list travel per radian of knob travel. */
/** A camera's finder: hills that come into focus, the focus frame, and how far the button is down. */
export function drawFinder(canvas: HTMLCanvasElement, f: Finder) {
	const {ctx, w, h} = fitScene(canvas, true)
	if (!f.open) {
		ctx.save()
		ctx.filter = f.focus < 1 ? `blur(${(1 - f.focus) * 7}px)` : 'none'
		ctx.fillStyle = C.dim
		ctx.beginPath()
		ctx.arc(w * 0.63, h * 0.34, h * 0.09, 0, Math.PI * 2)
		ctx.fill()
		for (const [x, top, half, alpha] of [[0.34, 0.36, 0.34, 0.35], [0.62, 0.5, 0.3, 0.6]] as const) {
			ctx.globalAlpha = alpha
			ctx.beginPath()
			ctx.moveTo(w * (x - half), h * 0.86)
			ctx.lineTo(w * x, h * top)
			ctx.lineTo(w * (x + half), h * 0.86)
			ctx.fill()
		}
		ctx.restore()
	}
	// The focus frame: four corners, colored and thick once it is locked.
	const [cx, cy, a, b, k] = [w / 2, h / 2, w * 0.2, w * 0.15, w * 0.05]
	ctx.strokeStyle = f.locked ? C.live : C.fg
	ctx.lineWidth = f.locked ? 2.5 : 1.5
	ctx.beginPath()
	for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
		ctx.moveTo(cx + sx * a, cy + sy * (b - k))
		ctx.lineTo(cx + sx * a, cy + sy * b)
		ctx.lineTo(cx + sx * (a - k), cy + sy * b)
	}
	ctx.stroke()
	// How far the button is down, with the two steps marked.
	const [l, y, len] = [12, h - 12, w - 24]
	ctx.fillStyle = C.line
	ctx.fillRect(l, y, len, 4)
	ctx.fillStyle = f.locked || f.open ? C.live : C.dim
	ctx.fillRect(l, y, len * f.press, 4)
	ctx.fillStyle = C.fg
	for (const at of [HALF_PRESS.down / PRESS_SPAN, FULL_PRESS.down / PRESS_SPAN]) ctx.fillRect(l + len * at - 0.5, y - 4, 1, 12)
}

const uiFont = () => getComputedStyle(document.body).getPropertyValue('--tq-font-ui') || 'system-ui'
/** Where the knob of the stove stands in its square, from the top. */
export const STOVE_CENTER = 0.66
/** A gas stove: the burner above, and its knob with a grip across, turned from the marks around it. */
export function drawStove(canvas: HTMLCanvasElement, v: {angle: number; pressed: boolean; level: number; marks: {angle: number; label: string}[]; color?: RGB | null}) {
	const {ctx, w, h} = fitScene(canvas, false, 1)
	// The burner, and its flames that grow with the level.
	const level = Math.min(1, Math.max(0, v.level))
	const base = h * 0.27
	const half = w * 0.2
	if (level > 0) {
		ctx.fillStyle = '#5b9dff'
		for (let i = 0; i < 7; i++) {
			const x = w / 2 + half * (i / 3 - 1) * 0.86
			const height = h * 0.17 * (0.25 + 0.75 * level) * (0.94 + 0.06 * Math.sin(performance.now() / 70 + i * 1.7))
			const side = w * 0.022
			ctx.beginPath()
			ctx.moveTo(x - side, base - 4)
			ctx.quadraticCurveTo(x - side, base - height * 0.5, x, base - height)
			ctx.quadraticCurveTo(x + side, base - height * 0.5, x + side, base - 4)
			ctx.fill()
		}
	}
	ctx.fillStyle = C.knobEdge
	ctx.beginPath()
	ctx.roundRect(w / 2 - half * 1.1, base, half * 2.2, 5, 2.5)
	ctx.fill()

	const [cx, cy] = [w / 2, h * STOVE_CENTER]
	const R = w * 0.19
	ctx.font = `600 ${Math.round(w * 0.04)}px ${uiFont()}`
	ctx.textBaseline = 'middle'
	for (const m of v.marks) {
		const a = m.angle - Math.PI / 2
		const [c, sn] = [Math.cos(a), Math.sin(a)]
		ctx.fillStyle = Math.abs(v.angle - m.angle) < 0.12 ? C.live : C.dim
		ctx.textAlign = c < -0.5 ? 'right' : 'center'
		ctx.fillText(m.label, cx + c * w * 0.245, cy + sn * w * 0.245)
	}
	ctx.textAlign = 'start'
	ctx.textBaseline = 'alphabetic'
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, R, 0, Math.PI * 2)
	lit(canvas, ctx, v.color, R * 0.8, () => ctx.fill())
	ctx.lineWidth = 1.5
	ctx.strokeStyle = v.pressed ? C.live : C.knobEdge
	ctx.stroke()
	ctx.save()
	ctx.translate(cx, cy)
	ctx.rotate(v.angle)
	ctx.fillStyle = C.knobEdge
	ctx.beginPath()
	ctx.roundRect(-R * 0.2, -R * 0.88, R * 0.4, R * 1.76, R * 0.2)
	ctx.fill()
	ctx.strokeStyle = '#fff'
	ctx.lineWidth = 3
	ctx.lineCap = 'round'
	ctx.beginPath()
	ctx.moveTo(0, -R * 0.72)
	ctx.lineTo(0, -R * 0.42)
	ctx.stroke()
	ctx.restore()
}

const SPIN_COLORS = ['#e5484d', '#f0a020', '#f2d024', '#46a758', '#3e8ede']
/** The spinner of the Game of Life: a wheel of ten numbers, its pegs, and the pointer they push aside. */
export function drawRoulette(canvas: HTMLCanvasElement, angle: number, velocity: number, color?: RGB | null) {
	const {ctx, w, h} = fitScene(canvas)
	const [cx, cy] = [w / 2, h * SCENE_CENTER]
	const R = h * 0.4
	const step = (Math.PI * 2) / SPIN_NUMBERS
	const up = -Math.PI / 2
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, R, 0, Math.PI * 2)
	lit(canvas, ctx, color, R * 0.8, () => ctx.fill())
	ctx.font = `700 ${Math.round(R * 0.2)}px ${uiFont()}`
	ctx.textAlign = 'center'
	ctx.textBaseline = 'middle'
	for (let i = 0; i < SPIN_NUMBERS; i++) {
		const a = up + angle - i * step
		ctx.fillStyle = SPIN_COLORS[i % SPIN_COLORS.length]
		ctx.beginPath()
		ctx.moveTo(cx, cy)
		ctx.arc(cx, cy, R, a - step / 2, a + step / 2)
		ctx.fill()
		ctx.save()
		ctx.translate(cx + Math.cos(a) * R * 0.7, cy + Math.sin(a) * R * 0.7)
		ctx.rotate(a - up)
		ctx.fillStyle = '#16181c'
		ctx.fillText(String(i + 1), 0, 0)
		ctx.restore()
	}
	ctx.fillStyle = '#fff'
	for (let i = 0; i < SPIN_NUMBERS; i++) {
		const a = up + angle + (i + 0.5) * step
		ctx.beginPath()
		ctx.arc(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93, R * 0.028, 0, Math.PI * 2)
		ctx.fill()
	}
	ctx.textAlign = 'start'
	ctx.textBaseline = 'alphabetic'
	// The grip in the middle.
	ctx.fillStyle = C.knob
	ctx.beginPath()
	ctx.arc(cx, cy, R * 0.34, 0, Math.PI * 2)
	ctx.fill()
	ctx.save()
	ctx.translate(cx, cy)
	ctx.rotate(angle)
	ctx.fillStyle = C.knobEdge
	ctx.beginPath()
	ctx.roundRect(-R * 0.07, -R * 0.27, R * 0.14, R * 0.54, R * 0.07)
	ctx.fill()
	ctx.restore()
	// The pointer: a peg takes its tip along and lets it snap back.
	const past = (((angle / step + 0.5) % 1) + 1) % 1 // 0 as a peg stands at the top
	const near = velocity >= 0 ? past : 1 - past
	const bend = near < 0.22 ? (velocity >= 0 ? 1 : -1) * near * step : 0
	ctx.save()
	ctx.translate(cx, cy - R * 1.13)
	ctx.rotate(-bend * 3)
	ctx.fillStyle = C.fg
	ctx.beginPath()
	ctx.moveTo(-R * 0.075, 0)
	ctx.arc(0, 0, R * 0.075, Math.PI, 0)
	ctx.lineTo(0, R * 0.24)
	ctx.closePath()
	ctx.fill()
	ctx.restore()
}

/** The list of a menu, the chosen row standing out. */
export function drawMenu(canvas: HTMLCanvasElement, m: Menu) {
	const {ctx, w, h} = fitScene(canvas, true, 1)
	const row = h / m.items.length
	ctx.font = `15px ${uiFont()}`
	ctx.textBaseline = 'middle'
	m.items.forEach(({name, level}, i) => {
		const y = i * row
		const chosen = i === m.chosen
		if (chosen) {
			ctx.fillStyle = C.knobHi
			ctx.fillRect(0, y, w, row)
			ctx.fillStyle = C.live
			ctx.fillRect(0, y, 4, row)
		}
		ctx.fillStyle = chosen ? C.fg : C.dim
		ctx.textAlign = 'start'
		ctx.fillText(name, 24, y + row / 2)
		ctx.textAlign = 'end'
		ctx.fillText(`${Math.round(level * 100)}%`, w - 20, y + row / 2)
		const [x, len] = [w * 0.28, w * 0.72 - 76]
		ctx.fillStyle = C.line
		ctx.fillRect(x, y + row / 2 - 3, len, 6)
		ctx.fillStyle = chosen ? C.live : C.dim
		ctx.fillRect(x, y + row / 2 - 3, len * level, 6)
	})
	ctx.textAlign = 'start'
}

const GEAR_TEETH = 9
/**
 * Two gears with play: the left one is the knob, the right one is what it drives (the value
 * angle, which stays behind by up to half the play). The teeth are as much too thin as the play is wide.
 */
export function drawGears(canvas: HTMLCanvasElement, s: State | null, play: number, color?: RGB | null) {
	const {ctx, w, h} = fitScene(canvas, false, 1)
	ctx.lineJoin = 'round'
	const pitch = (2 * Math.PI) / GEAR_TEETH
	const tooth = Math.max(pitch * 0.12, (pitch - play) / 2) // width at the pitch circle, rad
	const r = w * 0.2 // pitch circle: the two touch
	const [out, root] = [r * 1.13, r * 0.83]
	// Involute flanks, pressure angle 20 degrees: half the width of a tooth at a radius. Straight below the base circle.
	const base = r * Math.cos(Math.PI / 9)
	const inv = (at: number) => Math.tan(Math.acos(base / at)) - Math.acos(base / at)
	const half = (at: number) => tooth / 2 + inv(r) - inv(Math.max(at, base))
	const flank = [0, 0.2, 0.4, 0.6, 0.8, 1].map(u => base + (out - base) * u)
	const fillet = Math.min(0.06, (pitch - 2 * half(base)) / 3)
	const [x1, x2, cy] = [w / 2 - r, w / 2 + r, h / 2]
	const raw = s?.rawAngle ?? 0
	const driven = s?.angle ?? 0
	const gear = (x: number, turn: number) => {
		ctx.beginPath()
		for (let i = 0; i < GEAR_TEETH; i++) {
			const a = turn + i * pitch
			const rim = (d: number, at: number) => [x + Math.cos(a + d) * at, cy + Math.sin(a + d) * at] as const
			const foot = half(base)
			ctx.lineTo(...rim(-foot - fillet, root))
			ctx.quadraticCurveTo(...rim(-foot, root), ...rim(-foot, root + (base - root) * 0.5))
			for (const at of flank) ctx.lineTo(...rim(-half(at), at))
			ctx.arc(x, cy, out, a - half(out), a + half(out))
			for (const at of [...flank].reverse()) ctx.lineTo(...rim(half(at), at))
			ctx.lineTo(...rim(foot, root + (base - root) * 0.5))
			ctx.quadraticCurveTo(...rim(foot, root), ...rim(foot + fillet, root))
			ctx.arc(x, cy, root, a + foot + fillet, a + pitch - foot - fillet)
		}
		ctx.closePath()
	}
	const touching = !!s && play / 2 - Math.abs(raw - driven) < 0.004
	const mark = (x: number, a: number, style: string) => {
		ctx.strokeStyle = style
		ctx.lineWidth = 4
		ctx.lineCap = 'round'
		ctx.beginPath()
		ctx.moveTo(x + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42)
		ctx.lineTo(x + Math.cos(a) * r * 0.7, cy + Math.sin(a) * r * 0.7)
		ctx.stroke()
		ctx.fillStyle = C.line
		ctx.beginPath()
		ctx.arc(x, cy, r * 0.12, 0, Math.PI * 2)
		ctx.fill()
	}
	// The other gear turns the other way. A gap of it faces the knob's tooth at 0.
	gear(x2, Math.PI + pitch / 2 - driven)
	ctx.fillStyle = C.knobHi
	ctx.fill()
	ctx.lineWidth = 1.5
	ctx.strokeStyle = C.knobEdge
	ctx.stroke()
	mark(x2, -Math.PI / 2 - driven, C.dim)
	gear(x1, raw)
	ctx.fillStyle = C.knob
	lit(canvas, ctx, color, r, () => ctx.fill())
	ctx.lineWidth = 1.5
	ctx.strokeStyle = touching ? C.live : C.dim
	ctx.stroke()
	mark(x1, raw - Math.PI / 2, C.fg)
}

/** The list: how far it runs for a radian of the knob. */
export const SCROLL_PX_PER_RAD = 150

/** A list that scrolls with the knob, to see inertial scrolling as well as feel it. */
export function drawScroll(canvas: HTMLCanvasElement, wire: WireProfile | null, s: State | null) {
	const {ctx, w, h} = fitScene(canvas, true, 1)
	if (!wire || !s) return
	const bounded = (wire.flags & PF.BOUNDED) !== 0
	const origin = bounded ? wire.minAngle : 0
	// rawAngle goes past the walls, so overscroll shows as the list pulling away.
	const px = ((s.flags & (SF.AT_MIN | SF.AT_MAX) ? s.rawAngle : s.angle) - origin) * SCROLL_PX_PER_RAD
	const rows = bounded ? Math.max(1, Math.round(((wire.maxAngle - wire.minAngle) * SCROLL_PX_PER_RAD + h) / ROW)) : Infinity
	const first = Math.floor(px / ROW)
	ctx.font = `13px ${uiFont()}`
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
		ctx.fillRect(110, y + ROW / 2 - 2, 40 + ((((i * 53) % 9) + 9) % 9) * 18, 4)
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

	// Scale: 0, half and full of ENERGY_FULL_SCALE
	for (const g of [0, 0.5, 1]) {
		const y = Math.round(h - pad - g * (h - pad * 2)) + 0.5
		hline(ctx, y, w)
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
	ctx.fillStyle = C.live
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
		hline(ctx, Math.round(Y(0)) + 0.5, w)
		if (limit < 0.95) {
			hline(ctx, Math.round(Y(limit)) + 0.5, w, [3, 3])
			hline(ctx, Math.round(Y(-limit)) + 0.5, w, [3, 3])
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
	for (const g of [0, 0.5, 1]) hline(ctx, Math.round(h - pad - g * (h - pad * 2)) + 0.5, w)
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

const CURVE_PAD = {l: 10, r: 10, t: 10, b: 10}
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

	ctx.lineWidth = 1
	for (const g of [0, 0.5, 1]) {
		const y = Math.round(P.Y(g)) + 0.5
		ctx.strokeStyle = C.line
		ctx.beginPath()
		ctx.moveTo(l, y)
		ctx.lineTo(w - r, y)
		ctx.stroke()
	}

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
	ctx.strokeStyle = C.live
	ctx.lineWidth = 1.5
	ctx.beginPath()
	ctx.moveTo(x, t)
	ctx.lineTo(x, h - b)
	ctx.stroke()
	ctx.fillStyle = C.live
	ctx.beginPath()
	ctx.arc(x, P.Y(v.gain), 4.5, 0, Math.PI * 2)
	ctx.fill()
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
	ctx.fillStyle = C.live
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
export function drawFilm(canvas: HTMLCanvasElement, frame: number, position: number, playing: boolean) {
	const {ctx, w, h} = fitScene(canvas, true)
	const pad = 8
	const stripH = Math.round(h * 0.2)
	const pw = Math.min(w - pad * 2, ((h - stripH - pad * 3) * 16) / 9)
	const ph = (pw * 9) / 16
	const px = (w - pw) / 2
	const top = (h - stripH - pad - ph) / 2
	drawFrame(ctx, px, top, pw, ph, frame, false)
	// Film strip: frames slide by as the knob turns.
	const sy = h - stripH - pad
	const th = stripH - 10
	const tw = (th * 16) / 9
	ctx.fillStyle = C.line
	ctx.fillRect(0, sy, w, stripH)
	const center = w / 2
	const span = Math.ceil(center / (tw + 4)) + 1
	const base = Math.round(position)
	const box = (x: number) => {
		ctx.strokeStyle = C.live
		ctx.lineWidth = 2
		ctx.strokeRect(x - 1, sy + 4, tw + 2, th + 2)
	}
	for (let i = base - span; i <= base + span; i++) {
		const x = center + (i - position) * (tw + 4) - tw / 2
		drawFrame(ctx, x, sy + 5, tw, th, i, true)
		if (i === frame && !playing) box(x)
	}
	// While it plays the frame stands still in the middle and the film runs through it.
	if (playing) box(center - tw / 2)
	// The playhead.
	ctx.fillStyle = C.fg
	ctx.fillRect(center - 1, sy, 2, stripH)
}
