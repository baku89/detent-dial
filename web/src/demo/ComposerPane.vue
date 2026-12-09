<!-- Parameter type, detent shape and feel of the current feel. -->
<script setup lang="ts">
import {
	Icon,
	InputColor,
	InputDropdown,
	InputNumber,
	InputRadio,
	InputString,
	InputSwitch,
	Parameter,
	ParameterGrid,
	ParameterGroup,
} from 'tweeq'
import {computed, ref} from 'vue'

import {curveGain, Global, PF, SPEED_SMOOTHING, shapeParams, shapes, type ShapeName} from '../lib'
import CanvasView from './CanvasView.vue'
import {
	EDITOR_SAMPLES,
	SPEED_CURVE_POINTS,
	feelFields,
	feelGroups,
	typeFields,
	typeIcons,
	typeLabels,
	type FeelKey,
	type ParamType,
} from './composer'
import {drawEditor, drawSpeedCurve, editorHit, speedCurveHit} from './draw'
import {
	built,
	composer,
	dial,
	feelDefaults,
	globals,
	setFeel,
	setLedColor,
	setMarkOffset,
	setOpt,
	setShape,
	setShapeOpt,
	setSpeedCurvePoint,
	setType,
	shapeEdited,
	shown,
	wire,
} from './store'

const types = Object.keys(typeLabels) as ParamType[]
const typeNames = types.map(t => typeLabels[t])
const typeIconList = types.map(t => typeIcons[t])
const shapeNames = (Object.keys(shapes) as ShapeName[]).filter(n => n !== 'flat')
const shapeIcons: Record<string, string> = {
	sine: 'mdi:sine-wave',
	notch: 'mdi:square-wave',
	plateau: 'mdi:stairs',
	crest: 'mdi:triangle-wave',
	hooke: 'mdi:chart-line-variant',
	ratchet: 'mdi:sawtooth-wave',
	twoScale: 'mdi:ruler',
	cam: 'mdi:chart-bell-curve-cumulative',
	rough: 'mdi:grain',
}
const shapeLabels: Record<string, string> = {twoScale: 'Coarse and fine'}
const shapeLabel = (n: string) => shapeLabels[n] ?? n[0].toUpperCase() + n.slice(1)
const fields = computed(() => typeFields[composer.type])
// The firmware clamps the wall spring to the max-stiffness global.
const wallCap = computed(() => {
	const cap = globals[Global.MAX_SLOPE]
	return wire.value && wire.value.flags & PF.BOUNDED && composer.feel.endStiffness > cap + 1e-6
		? ((cap * 100 * Math.PI) / 180).toFixed(1)
		: ''
})
const groups = feelGroups.map(g => ({...g, fields: feelFields.filter(f => f.group === g.id)}))

// Freehand editor: one period of energy, detent in the middle.
const paintEditor = (c: HTMLCanvasElement) => drawEditor(c, composer.samples)
const drawing = ref(false)
let last: {column: number; value: number} | null = null
function editAt(e: PointerEvent) {
	const hit = editorHit(e.currentTarget as HTMLCanvasElement, e.clientX, e.clientY, EDITOR_SAMPLES)
	const from = last ?? hit
	const steps = Math.max(1, Math.abs(hit.column - from.column))
	for (let s = 0; s <= steps; s++) {
		const col = Math.round(from.column + ((hit.column - from.column) * s) / steps)
		composer.samples[(col + EDITOR_SAMPLES / 2) % EDITOR_SAMPLES] =
			from.value + ((hit.value - from.value) * s) / steps
	}
	last = hit
	shapeEdited()
}
function onDown(e: PointerEvent) {
	;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	drawing.value = true
	last = null
	editAt(e)
}
function onMove(e: PointerEvent) {
	if (drawing.value) editAt(e)
}
function onUp() {
	drawing.value = false
	last = null
}

// Speed curve: the knob's speed smoothed like the firmware does (about 80 ms), and
// the gain it gets there.
let speed = 0
let lastPaint = 0
function paintCurve(c: HTMLCanvasElement) {
	const now = performance.now()
	const dt = Math.min(0.1, (now - lastPaint) / 1000)
	lastPaint = now
	speed += (Math.abs(dial.state?.velocity ?? 0) - speed) * (dt / (SPEED_SMOOTHING + dt))
	const w = wire.value
	const on = composer.feel.fadeCurveSpeed > 0
	let gain = 1
	if (w && on) gain = curveGain(w, speed)
	else if (composer.feel.fadeSpeed > 0) gain = 1 / (1 + (speed / composer.feel.fadeSpeed) ** 2)
	drawSpeedCurve(c, {points: composer.speedCurve, range: composer.feel.fadeCurveSpeed, fadeSpeed: composer.feel.fadeSpeed, speed, gain})
}
const curving = ref(false)
let lastPoint: {index: number; value: number} | null = null
function curveAt(e: PointerEvent) {
	const hit = speedCurveHit(e.currentTarget as HTMLCanvasElement, e.clientX, e.clientY, SPEED_CURVE_POINTS)
	// A sweep across the plot sets every point it passes.
	const from = lastPoint ?? hit
	const steps = Math.max(1, Math.abs(hit.index - from.index))
	for (let k = 0; k <= steps; k++) {
		const i = Math.round(from.index + ((hit.index - from.index) * k) / steps)
		setSpeedCurvePoint(i, from.value + ((hit.value - from.value) * k) / steps)
	}
	lastPoint = hit
}
function onCurveDown(e: PointerEvent) {
	;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	curving.value = true
	lastPoint = null
	curveAt(e)
}
function onCurveMove(e: PointerEvent) {
	if (curving.value) curveAt(e)
}
function onCurveUp() {
	curving.value = false
	lastPoint = null
}
</script>

<template>
	<ParameterGrid class="ComposerPane">
		<ParameterGroup name="parameter" label="Parameter" icon="mdi:tune-variant">
			<Parameter label="Type" icon="mdi:shape-outline" hint="What the knob edits: sets range, walls and value mapping">
				<InputDropdown
					id="type"
					:model-value="composer.type"
					:options="types"
					:labels="typeNames"
					:icons="typeIconList"
					align="left"
					@update:model-value="setType($event)"
				/>
			</Parameter>
			<Parameter v-for="f in fields" :key="composer.type + f.key" :label="f.label" :hint="f.hint">
				<InputNumber
					v-if="f.kind === 'num'"
					:data-opt="f.key"
					:model-value="Number(composer.opts[f.key])"
					:min="f.min"
					:max="f.max"
					:step="f.step"
					:precision="f.precision"
					:prefix="f.prefix"
					:suffix="f.suffix"
					:clamp-min="f.min !== undefined"
					:clamp-max="f.max !== undefined"
					:bar="false"
					@update:model-value="setOpt(f.key, $event)"
				/>
				<InputString
					v-else-if="f.kind === 'text'"
					:data-opt="f.key"
					:model-value="String(composer.opts[f.key])"
					@update:model-value="setOpt(f.key, $event)"
				/>
				<InputSwitch
					v-else-if="f.kind === 'check'"
					:data-opt="f.key"
					:model-value="!!composer.opts[f.key]"
					@update:model-value="setOpt(f.key, $event)"
				/>
				<InputDropdown
					v-else-if="f.kind === 'dropdown'"
					:data-opt="f.key"
					:model-value="String(composer.opts[f.key])"
					:options="f.options!"
					:labels="f.labels"
					align="left"
					@update:model-value="setOpt(f.key, $event)"
				/>
				<InputRadio
					v-else
					:data-opt="f.key"
					:model-value="String(composer.opts[f.key])"
					:options="f.options!"
					:icons="f.icons"
					:labelizer="shapeLabel"
					@update:model-value="setOpt(f.key, $event)"
				/>
			</Parameter>
		</ParameterGroup>

		<ParameterGroup name="shape" label="Detent shape" icon="mdi:chart-bell-curve">
			<Parameter label="Shape" hint="One period of the energy landscape E(θ). Minima are detents.">
				<InputDropdown
					id="shapes"
					:model-value="composer.shape"
					:options="shapeNames"
					:labels="shapeNames.map(shapeLabel)"
					:icons="shapeNames.map(n => shapeIcons[n])"
					align="left"
					@update:model-value="setShape($event as ShapeName)"
				/>
			</Parameter>
			<Parameter
				v-for="sp in composer.shape === 'custom' ? [] : (shapeParams[composer.shape] ?? [])"
				:key="composer.shape + sp.key"
				:label="sp.label"
				:hint="sp.hint"
			>
				<InputSwitch
					v-if="sp.kind === 'switch'"
					:data-shape-opt="sp.key"
					:model-value="(composer.shapeOpts[sp.key] ?? sp.default) > 0"
					@update:model-value="setShapeOpt(sp.key, $event ? 1 : 0)"
				/>
				<InputNumber
					v-else
					:data-shape-opt="sp.key"
					:model-value="composer.shapeOpts[sp.key] ?? sp.default"
					:min="sp.min"
					:max="sp.max"
					:step="sp.step"
					:precision="sp.step >= 1 ? 0 : sp.step >= 0.1 ? 1 : 3"
					clamp-min
					clamp-max
					@update:model-value="setShapeOpt(sp.key, $event)"
				/>
			</Parameter>
			<li class="wide">
				<CanvasView
					id="editor"
					class="editor"
					:class="{off: !built.usesShape}"
					:draw="paintEditor"
					v-tooltip="built.usesShape ? 'Draw on the curve to shape the detent' : 'This parameter type has no repeating detent'"
					aria-label="Draw one period of the energy landscape"
					@pointerdown="onDown"
					@pointermove="onMove"
					@pointerup="onUp"
					@pointercancel="onUp"
				/>
			</li>
		</ParameterGroup>

		<ParameterGroup name="look" label="Look" icon="mdi:palette-outline">
			<Parameter label="Color" icon="mdi:circle-half-full" hint="One color for the knob: its LEDs, its round display and the knob on the page. It goes with the profile, so the knob keeps it after power off">
				<InputColor id="body-color" :model-value="composer.color" @update:model-value="setLedColor($event)" />
			</Parameter>
			<Parameter label="Scale rotation" icon="mdi:rotate-right" hint="Where the scale sits: the angle 0 of the profile is drawn this far clockwise from the top. It follows the range (centered at the top) until you turn it">
				<InputNumber
					id="mark-offset"
					:model-value="composer.markOffset"
					:min="-180"
					:max="180"
					:step="1"
					:precision="0"
					suffix="°"
					:bar="false"
					@update:model-value="setMarkOffset($event)"
				/>
			</Parameter>
		</ParameterGroup>

		<ParameterGroup v-for="g in groups" :key="g.id" :name="'feel-' + g.id" :label="g.label" :icon="g.icon">
			<Parameter v-for="f in g.fields" :key="f.key" :label="f.label" :hint="f.hint">
				<InputSwitch
					v-if="'toggle' in f"
					:data-feel="f.key"
					:model-value="composer.feel[f.key as FeelKey] > 0"
					@update:model-value="setFeel(f.key as FeelKey, $event ? 1 : 0, 1, 1)"
				/>
				<InputNumber
					v-else
					:data-feel="f.key"
					:model-value="shown(composer.feel[f.key as FeelKey], f.scale, f.step)"
					:min="f.min"
					:max="f.max"
					:step="f.step"
					:precision="f.precision"
					:prefix="'prefix' in f ? f.prefix : undefined"
					:suffix="f.suffix"
					:default="shown(feelDefaults[f.key as FeelKey], f.scale, f.step)"
					clamp-min
					clamp-max
					@update:model-value="setFeel(f.key as FeelKey, $event, f.scale, f.step)"
				/>
			</Parameter>
			<li v-if="g.id === 'detent'" class="wide">
				<CanvasView
					id="speed-curve"
					class="editor"
					:draw="paintCurve"
					v-tooltip="'Strength of the detents and clicks against the knob\'s speed (smoothed over 80 ms). Drag the points; the orange line is the knob now'"
					aria-label="Speed curve: strength of the detents against speed"
					@pointerdown="onCurveDown"
					@pointermove="onCurveMove"
					@pointerup="onCurveUp"
					@pointercancel="onCurveUp"
				/>
			</li>
			<li v-if="g.id === 'ends' && wallCap" id="wall-cap" class="wide cap">
				<Icon class="icon" icon="mdi:alert-outline" />
				Wall stiffness is limited to {{ wallCap }} %/° by "Max stiffness" (Device tab).
			</li>
		</ParameterGroup>
	</ParameterGrid>
</template>

<style scoped>
.ComposerPane {
	padding: var(--tq-pane-padding);
}
.wide {
	grid-column: 1 / -1;
}
.editor {
	background: var(--tq-color-input);
	border-radius: var(--tq-radius-input);
	cursor: crosshair;
}
.cap {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-related);
	color: var(--tq-color-warning);
	line-height: 1.4;
}
.cap .icon {
	flex: none;
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
.editor.off {
	opacity: 0.35;
	pointer-events: none;
}
</style>
