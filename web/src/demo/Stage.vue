<!-- The knob itself: dial, readout, energy landscape and torque trace. -->
<script setup lang="ts">
import {InputButton, InputNumber, InputSwitch, Parameter, ParameterGrid, ParameterHeading} from 'tweeq'
import {onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'

import {brakingForce, Global, parseColor, SF} from '../lib'
import CanvasView from './CanvasView.vue'
import {drawDial, drawFilm, drawLandscape, drawRecord, drawScroll, drawToy, refreshColors} from './draw'
import {Scratch} from './scratch'
import {built, composer, dial, globals, isReal, leds, limitNote, plot, recenter, setToyMuted, sim, toy, toyMuted, trace, wire} from './store'

const DEG = 180 / Math.PI
const value = ref('0')
const detail = ref('')
const live = ref({angle: 0, velocity: 0, torque: 0, press: 0})
const pressing = ref(false)
const grabbing = ref(false)
/** Hand torque (output units) that reads as 100% on the finger meter. */
const FINGER_FULL = 0.1
let finger = 0
const fingerShown = ref<number | null>(null)
const dialView = useTemplateRef<InstanceType<typeof CanvasView>>('dialView')

let colorTick = 0
function paintDial(canvas: HTMLCanvasElement) {
	if (colorTick++ % 30 === 0) refreshColors()
	const s = dial.state
	const w = wire.value
	drawDial(canvas, {
		state: s,
		wire: w,
		leds: sim.value ? sim.value.leds : leds.value,
		grabbed: !!sim.value?.isGrabbed,
		marks: toy.value?.marks,
		markOffset: (composer.markOffset * Math.PI) / 180,
		color: parseColor(composer.color),
	})
	if (s && colorTick % 4 === 0)
		live.value = {angle: s.angle * DEG, velocity: s.velocity, torque: s.torque * 100, press: s.press * 100}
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
		value.value = composer.finger ? `${Math.round(finger * 100)}%` : built.value.format(s)
		const bits = [`${(s.angle * DEG).toFixed(1)}°`]
		if (w.period > 0) bits.push(`#${s.index}`)
		if (s.flags & SF.AT_MIN) bits.push('min')
		if (s.flags & SF.AT_MAX) bits.push('max')
		if (s.flags & SF.PRESSED) bits.push('pressed')
		detail.value = bits.join(' · ')
	}
}
const paintLandscape = (c: HTMLCanvasElement) => drawLandscape(c, plot, wire.value, dial.state)
const paintTrace = (c: HTMLCanvasElement) => trace.draw(c, globals[Global.TORQUE_LIMIT])
const paintToy = (c: HTMLCanvasElement) => drawToy(c, toy.value?.picture, toy.value?.level ?? 0)
const paintScroll = (c: HTMLCanvasElement) => drawScroll(c, wire.value, dial.state)
// Timecode: the film it scrubs, a frame per detent. The strip follows the frame,
// not the knob's angle, so it does not shake while the knob settles in a detent;
// it eases (40 ms, no overshoot) to the frame so a step still slides.
let filmPos = 0
let filmPaint = 0
function paintFilm(c: HTMLCanvasElement) {
	const s = dial.state
	const b = built.value
	const frame = s && b.frame ? b.frame(s) : 0
	const now = performance.now()
	const dt = Math.min(0.1, (now - filmPaint) / 1000)
	filmPaint = now
	if (Math.abs(frame - filmPos) > 48) filmPos = frame
	else filmPos += (frame - filmPos) * (1 - Math.exp(-dt / 0.04))
	drawFilm(c, frame, filmPos, s ? b.format(s) : '00:00:00:00')
}

// Turntable feels: a record that turns with the knob and an optional scratch sound.
const scratch = new Scratch()
const sound = ref(false)
function setSound(on: boolean) {
	sound.value = on
	if (on) scratch.start() // from the click: browsers need a gesture
	else scratch.stop()
}
function paintRecord(c: HTMLCanvasElement) {
	const s = dial.state
	drawRecord(c, s, finger)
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
	return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2)))
}
function onDown(e: PointerEvent) {
	const s = sim.value
	if (!s) return
	;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	grabbing.value = true
	lastPointer = pointerAngle(e)
	target = s.rotorAngle
	s.grab(target)
}
function onMove(e: PointerEvent) {
	const s = sim.value
	if (!s || !grabbing.value) return
	const a = pointerAngle(e)
	let d = a - lastPointer
	if (d > Math.PI) d -= Math.PI * 2
	if (d < -Math.PI) d += Math.PI * 2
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

function setPress(on: boolean) {
	pressing.value = on
	sim.value?.setPress(on ? 1.3 : 0)
}
const typing = (t: EventTarget | null) =>
	t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement
function onKeyDown(e: KeyboardEvent) {
	if (e.code === 'Space' && !e.repeat && !typing(e.target)) {
		e.preventDefault()
		setPress(true)
	}
}
function onKeyUp(e: KeyboardEvent) {
	if (e.code === 'Space') setPress(false)
}
onMounted(() => {
	window.addEventListener('keydown', onKeyDown)
	window.addEventListener('keyup', onKeyUp)
	dialView.value?.canvas?.addEventListener('wheel', onWheel, {passive: false})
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
				ref="dialView"
				id="dial"
				:class="{grabbing, locked: isReal}"
				:draw="paintDial"
				aria-label="Knob. Drag to turn."
				@pointerdown="onDown"
				@pointermove="onMove"
				@pointerup="onUp"
				@pointercancel="onUp"
			/>
			<div class="readout">
				<div id="value" class="value">{{ value }}</div>
				<div id="detail" class="detail">{{ detail }}</div>
			</div>
		</div>
		<div class="controls">
			<template v-if="!isReal">
				<InputButton
					id="press"
					icon="mdi:gesture-tap-hold"
					label="Press"
					:subtle="!pressing"
					tooltip="Hold this button or the Space key"
					@pointerdown="setPress(true)"
					@pointerup="setPress(false)"
					@pointerleave="setPress(false)"
				/>
				<InputButton
					id="recenter"
					icon="mdi:backup-restore"
					label="Reset value"
					subtle
					tooltip="Give the parameter its starting value again"
					@click="recenter"
				/>
			</template>
		</div>
		<CanvasView v-if="composer.view === 'film'" id="film" class="plot" :draw="paintFilm" v-tooltip="'The film the timecode scrubs: turn slowly to step frame by frame, spin to run through it'" />
		<CanvasView v-if="composer.view === 'scroll'" id="scroll" class="plot" :draw="paintScroll" v-tooltip="'This list scrolls with the knob: flick it and watch it coast'" />
		<CanvasView v-if="toy?.picture" id="toy" class="plot" :draw="paintToy" />
		<ParameterGrid v-if="toy">
			<Parameter label="Sound" icon="mdi:volume-high" hint="Ticks, notes and noises that go with this feel">
				<InputSwitch id="toy-sound" :model-value="!toyMuted" @update:model-value="setToyMuted(!$event)" />
			</Parameter>
		</ParameterGrid>
		<template v-if="composer.view === 'record'">
			<CanvasView id="record" class="plot" :draw="paintRecord" v-tooltip="'Turns with the knob. Hold the knob to stop the record, move it to scratch'" />
			<ParameterGrid>
				<Parameter label="Scratch sound" icon="mdi:volume-high" hint="A synthesized loop whose speed and direction follow the knob">
					<InputSwitch id="sound" :model-value="sound" @update:model-value="setSound($event)" />
				</Parameter>
			</ParameterGrid>
		</template>
		<ParameterGrid v-if="fingerShown !== null">
			<Parameter label="Finger" icon="mdi:gesture-tap" hint="How hard a finger is braking the turning knob, estimated without a sensor. 100% = 10% of the motor's torque">
				<InputNumber id="finger" :model-value="fingerShown" :precision="0" suffix="%" :min="0" :max="100" disabled />
			</Parameter>
		</ParameterGrid>
		<ParameterGrid class="live">
			<Parameter label="Angle" icon="mdi:angle-acute" hint="Value angle, clockwise positive">
				<InputNumber :model-value="live.angle" :precision="1" suffix="°" :bar="false" disabled />
			</Parameter>
			<Parameter label="Velocity" icon="mdi:speedometer">
				<InputNumber :model-value="live.velocity" :precision="2" suffix=" rad/s" :min="-30" :max="30" :bar="0" disabled />
			</Parameter>
			<Parameter label="Torque" icon="mdi:rotate-right" hint="Motor command, percent of full torque">
				<InputNumber :model-value="live.torque" :precision="0" suffix="%" :min="-100" :max="100" :bar="0" disabled />
			</Parameter>
			<Parameter label="Press" icon="mdi:arrow-collapse-down" hint="100% = calibrated press">
				<InputNumber :model-value="live.press" :precision="0" suffix="%" :min="0" :max="200" disabled />
			</Parameter>
			<ParameterHeading>Energy landscape</ParameterHeading>
		</ParameterGrid>
		<p v-if="limitNote" id="limit" class="limit">{{ limitNote }}</p>
		<CanvasView id="landscape" class="plot" :draw="paintLandscape" />
		<ParameterGrid>
			<ParameterHeading>Torque: motor and hand</ParameterHeading>
		</ParameterGrid>
		<CanvasView id="trace" class="plot" :draw="paintTrace" />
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
	max-width: 420px;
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
.detail {
	margin-top: 6px;
	color: var(--tq-color-text-mute);
	font-family: var(--tq-font-numeric);
	font-variant-numeric: tabular-nums;
}
.controls {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: var(--tq-gap-control);
	margin: 4px 0 var(--tq-gap-control);
	min-height: var(--tq-input-height);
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
