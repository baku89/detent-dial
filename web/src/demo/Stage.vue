<!-- The knob itself: dial, readout, energy landscape and torque trace. -->
<script setup lang="ts">
import {InputNumber, InputSwitch, Parameter, ParameterGrid, ParameterHeading} from 'tweeq'
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue'

import {brakingForce, Global, parseColor, SF, type State} from '../lib'
import CanvasView from './CanvasView.vue'
import {timecode} from './composer'
import {drawColor, drawDial, drawFilm, drawFinder, drawGears, drawLandscape, drawMenu, drawPhone, drawRecord, drawRoulette, drawScroll, drawStove, refreshColors, ROUND_CENTER, SCROLL_PX_PER_RAD, setLive, STOVE_CENTER} from './draw'
import {Scratch} from './scratch'
import {built, composer, dial, globals, isReal, limitNote, playback, plot, side, sim, toy, trace, wire} from './store'

const DEG = 180 / Math.PI
const value = ref('0')
const detail = ref('')
const grabbing = ref(false)
/** Hand torque (output units) that reads as 100% on the finger meter. */
const FINGER_FULL = 0.1
let finger = 0
const fingerShown = ref<number | null>(null)

/** What stands in the square of the knob: the knob, or the picture of the feel with the value under it. */
const scene = computed(() => {
	const p = toy.value?.picture
	return p && p !== 'bar' ? p : toy.value ? 'dial' : (composer.view ?? 'dial')
})
/** The angle says nothing next to a list, a record or gears: no readout there, except what a finger's pressure sets. */
const readout = computed(() => !['scroll', 'record', 'gears', 'menu', 'stove'].includes(scene.value) || !!composer.finger)
const sceneHints: Record<string, string> = {
	film: 'The film the timecode scrubs: turn slowly to step frame by frame, spin to run through it, click to play or pause',
	scroll: 'This list scrolls with the knob: flick it and watch it coast',
	record: 'Turns with the knob. Hold the knob to stop the record, move it to scratch',
	color: 'Turn for the hue, lean right and left for the saturation, up and down for the value. On the simulator J, L, I and K lean',
	stove: 'Press the knob, turn it left to the stop and hold it there until it lights',
	roulette: 'Flick it and let it run down',
	phone: 'Wind a digit clockwise to the stop and let go',
	menu: 'Push the knob up and down to go from one value to the next, turn it to set. On the simulator I and K push',
	gears: 'The left gear is the knob. It only takes the other along where the teeth touch',
}

let colorTick = 0
function paintDial(canvas: HTMLCanvasElement) {
	if (colorTick++ % 30 === 0) refreshColors()
	const s = dial.state
	const w = wire.value
	const color = parseColor(composer.color)
	setLive(color)
	const t = toy.value
	if (scene.value === 'film') paintFilm(canvas)
	else if (scene.value === 'scroll') drawScroll(canvas, w, s)
	else if (scene.value === 'record') paintRecord(canvas, color)
	else if (scene.value === 'gears') drawGears(canvas, s, w?.backlash ?? 0, color)
	else if (scene.value === 'finder' && t?.finder) drawFinder(canvas, t.finder)
	else if (scene.value === 'stove') drawStove(canvas, {angle: s?.rawAngle ?? 0, pressed: !!s && (s.flags & SF.PRESSED) !== 0, level: t?.level ?? 0, marks: t?.marks ?? [], color})
	else if (scene.value === 'roulette') drawRoulette(canvas, s?.angle ?? 0, s?.velocity ?? 0, color)
	else if (scene.value === 'phone') drawPhone(canvas, s?.angle ?? 0, color)
	else if (scene.value === 'color' && t?.hsv) drawColor(canvas, t.hsv)
	else if (scene.value === 'menu' && t?.menu) drawMenu(canvas, t.menu)
	else
		drawDial(canvas, {
			state: s,
			wire: w,
			grabbed: !!sim.value?.isGrabbed,
			side: side.value,
			markOffset: (composer.markOffset * Math.PI) / 180,
			color,
			bar: t?.picture === 'bar' ? (t.level ?? 0) : undefined,
		})
	// Motor driven feels: how hard a finger brakes the knob, from the hand estimate
	// (smoothed over about 0.15 s; the raw estimate carries the sensor noise).
	const driven = !!w && w.driveSpeed !== 0
	const force = s && driven ? brakingForce(s, FINGER_FULL, w.driveSpeed) : 0
	finger += (force - finger) * 0.12
	if (colorTick % 4 === 0) fingerShown.value = driven ? finger * 100 : null
	if (toy.value) {
		// A feel driven by the page says itself what it shows.
		value.value = toy.value.text
		detail.value = toy.value.detail
	} else if (s && w && s.profileId === w.profileId) {
		value.value = composer.finger ? `${Math.round(finger * 100)}%` : shownFrame(s) !== null ? timecode(shownFrame(s)!) : built.value.format(s)
		const bits: string[] = []
		if (scene.value === 'dial') {
			// Where the value is counted from the middle, the angle is too.
			const zero = composer.type === 'span' && composer.opts.readout === 'bipolar' ? (w.minAngle + w.maxAngle) / 2 : 0
			bits.push(`${((s.angle - zero) * DEG).toFixed(1).replace(/^-0\.0$/, '0.0')}°`)
			if (w.period > 0) bits.push(`#${s.index}`)
		}
		if (s.flags & SF.AT_MIN) bits.push('min')
		if (s.flags & SF.AT_MAX) bits.push('max')
		if (s.flags & SF.PRESSED) bits.push('pressed')
		if (side.value) bits.push(side.value)
		detail.value = bits.join(' · ')
	}
}
const paintLandscape = (c: HTMLCanvasElement) => drawLandscape(c, plot, wire.value, dial.state)
const paintTrace = (c: HTMLCanvasElement) => trace.draw(c, globals[Global.TORQUE_LIMIT])
// Timecode: the film it scrubs, a frame per detent. The strip follows the frame,
// not the knob's angle, so it does not shake while the knob settles in a detent;
// it eases (40 ms, no overshoot) to the frame so a step still slides.
/** The frame of the timecode: where the knob was turned to, and what was played since. */
function shownFrame(s: State): number | null {
	const b = built.value
	return b?.frame ? b.frame(s) + playback.frames(performance.now()) : null
}
const togglePlay = () => playback.toggle(performance.now())
let filmPos = 0
let filmPaint = 0
function paintFilm(c: HTMLCanvasElement) {
	const s = dial.state
	const frame = (s && shownFrame(s)) ?? 0
	const now = performance.now()
	const dt = Math.min(0.1, (now - filmPaint) / 1000)
	filmPaint = now
	// Playing, the film runs evenly: the current frame is on average in the middle.
	if (playback.playing) filmPos = frame + playback.phase(now) - 0.5
	else if (Math.abs(frame - filmPos) > 48) filmPos = frame
	else filmPos += (frame - filmPos) * (1 - Math.exp(-dt / 0.04))
	drawFilm(c, frame, filmPos, playback.playing)
}

// Turntable feels: a record that turns with the knob and an optional scratch sound.
const scratch = new Scratch()
const sound = ref(false)
function setSound(on: boolean) {
	sound.value = on
	if (on) scratch.start() // from the click: browsers need a gesture
	else scratch.stop()
}
function paintRecord(c: HTMLCanvasElement, color: ReturnType<typeof parseColor>) {
	const s = dial.state
	drawRecord(c, s, finger, color, readout.value)
	if (sound.value && s) {
		scratch.setRate(s.velocity / (Math.abs(wire.value?.driveSpeed ?? 0) || 3.49))
		scratch.setMuffle(composer.finger === 'muffle' ? finger : 0)
	}
}
watch(
	() => composer.view,
	v => {
		if (v !== 'record' && sound.value) setSound(false)
	}
)
onBeforeUnmount(() => scratch.stop())

// Dragging the on-screen knob drives the simulator's hand.
let lastPointer = 0
let target = 0
function pointerAngle(e: PointerEvent) {
	const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
	const middle = {color: ROUND_CENTER, phone: ROUND_CENTER, stove: STOVE_CENTER, roulette: ROUND_CENTER}[scene.value as string] ?? 0.5
	return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height * middle)))
}
/** The knob is turned around its middle, a list is pushed up and down. */
const pointerAt = (e: PointerEvent) => (scene.value === 'scroll' ? -e.clientY / SCROLL_PX_PER_RAD : pointerAngle(e))
/** The last press of the pointer turned the knob: then it was no click. */
let dragged = false
function onClick() {
	if (scene.value === 'film' && !dragged) togglePlay()
}
function onDown(e: PointerEvent) {
	dragged = false
	const s = sim.value
	if (!s) return
	;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	grabbing.value = true
	lastPointer = pointerAt(e)
	target = s.rotorAngle
	s.grab(target)
}
function onMove(e: PointerEvent) {
	const s = sim.value
	if (!s || !grabbing.value) return
	const a = pointerAt(e)
	let d = a - lastPointer
	if (scene.value !== 'scroll') {
		if (d > Math.PI) d -= Math.PI * 2
		if (d < -Math.PI) d += Math.PI * 2
	}
	dragged ||= Math.abs(d) > 0.01
	lastPointer = a
	target += d
	s.drag(target)
}
function onUp() {
	grabbing.value = false
	sim.value?.release()
}
function onWheel(e: WheelEvent) {
	if (!sim.value) return
	e.preventDefault()
	sim.value.nudge(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.003)))
}

function setPress(on: boolean, half = false) {
	sim.value?.setPress(on ? (half ? 1 : 2.4) : 0)
}
/** Keys that push the simulated knob over to a side. */
const SIDE_KEYS: Record<string, [number, number]> = {KeyJ: [-1, 0], KeyL: [1, 0], KeyI: [0, 1], KeyK: [0, -1]}
const typing = (t: EventTarget | null) =>
	t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement
function onKeyDown(e: KeyboardEvent) {
	if (e.code === 'Space' && !e.repeat && !typing(e.target)) {
		e.preventDefault()
		setPress(true, e.shiftKey)
	}
	const to = SIDE_KEYS[e.code]
	if (to && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) sim.value?.setTilt(...to)
}
function onKeyUp(e: KeyboardEvent) {
	if (e.code === 'Space') setPress(false)
	if (SIDE_KEYS[e.code]) sim.value?.setTilt(0, 0)
}
onMounted(() => {
	window.addEventListener('keydown', onKeyDown)
	window.addEventListener('keyup', onKeyUp)
})
onBeforeUnmount(() => {
	window.removeEventListener('keydown', onKeyDown)
	window.removeEventListener('keyup', onKeyUp)
})
</script>

<template>
	<div class="Stage">
		<div class="dial">
			<CanvasView
				id="dial"
				:key="scene"
				:class="{grabbing, locked: isReal}"
				:draw="paintDial"
				aria-label="Knob. Drag to turn."
				v-tooltip="sceneHints[scene]"
				@pointerdown="onDown"
				@pointermove="onMove"
				@pointerup="onUp"
				@pointercancel="onUp"
				@click="onClick"
				@wheel="onWheel"
			/>
			<div v-if="readout" class="readout" :class="{below: scene !== 'dial'}">
				<div id="value" class="value">{{ value }}</div>
				<div id="detail" class="detail">{{ detail }}</div>
			</div>
		</div>
		<ParameterGrid>
			<ParameterHeading>Energy landscape</ParameterHeading>
		</ParameterGrid>
		<CanvasView id="landscape" class="plot" :draw="paintLandscape" />
		<ParameterGrid>
			<ParameterHeading>Torque</ParameterHeading>
		</ParameterGrid>
		<CanvasView id="trace" class="plot" :draw="paintTrace" v-tooltip="'Solid: motor. Dashed: hand, estimated'" />
		<!-- What only some feels have comes last, so the rest stays where it is. -->
		<p v-if="limitNote" id="limit" class="limit">{{ limitNote }}</p>
		<ParameterGrid v-if="scene === 'record' || fingerShown !== null">
			<Parameter v-if="scene === 'record'" label="Scratch sound" icon="mdi:volume-high" hint="A synthesized loop whose speed and direction follow the knob">
				<InputSwitch id="sound" :model-value="sound" @update:model-value="setSound($event)" />
			</Parameter>
			<Parameter v-if="fingerShown !== null" label="Finger" icon="mdi:gesture-tap" hint="How hard a finger is braking the turning knob, estimated without a sensor. 100% = 10% of the motor's torque">
				<InputNumber id="finger" :model-value="fingerShown" :precision="0" suffix="%" :min="0" :max="100" disabled />
			</Parameter>
		</ParameterGrid>
	</div>
</template>

<style scoped>
.Stage {
	display: flex;
	flex-direction: column;
	gap: var(--tq-gap-related);
	padding: var(--tq-pane-padding);
	padding-top: calc(var(--tq-pane-padding) + 4px);
}
.dial {
	position: relative;
	width: 100%;
	max-width: var(--dial-size, 420px); /* set where there is one column: BottomSheet.vue */
	aspect-ratio: 1;
	margin: 0 auto;
}
#dial {
	cursor: grab;
}
#dial.grabbing {
	cursor: grabbing;
}
#dial.locked {
	cursor: default;
}
.readout {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	pointer-events: none;
	text-align: center;
}
.value {
	font-family: var(--tq-font-numeric);
	font-size: 40px;
	font-weight: 300;
	font-variant-numeric: tabular-nums;
	line-height: 1.1;
}
.readout.below {
	inset: 82% 0 0;
}
.below .value {
	font-size: 24px;
}
.below .detail {
	margin-top: 2px;
}
.detail {
	margin-top: 6px;
	color: var(--tq-color-text-mute);
	font-family: var(--tq-font-numeric);
	font-variant-numeric: tabular-nums;
}
.hint {
	color: var(--tq-color-text-mute);
	line-height: 1.4;
}
.limit {
	color: var(--tq-color-warning);
	line-height: 1.4;
	margin-bottom: var(--tq-gap-related);
}
.plot {
	background: var(--tq-color-input);
	border-radius: var(--tq-radius-input);
}
</style>
