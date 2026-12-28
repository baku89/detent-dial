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

import {curveGain, Global, PF, SPEED_SMOOTHING, shapeParams, shapes, type CurvePoint, type ShapeName} from '../lib'
import CanvasView from './CanvasView.vue'
import {
	DEFAULT_SPEED_CURVE,
	feelFields,
	feelGroups,
	typeFields,
	typeIcons,
	typeLabels,
	type FeelKey,
	type ParamType,
} from './composer'
import {clickStyles, type ClickStyle} from './pressClick'
import {pressWays, type PressWays} from './pressWays'
import {drawEditor, drawSpeedCurve, editorHit, speedCurveAxis, speedCurveHit} from './draw'
import {
	built,
	composer,
	dial,
	feelDefaults,
	globals,
	pressClick,
	setFeel,
	setPressClickShape,
	setPressClickStyle,
	setPressWays,
	setTurnClickOn,
	toy,
	setLedColor,
	setOpt,
	setShape,
	setShapeOpt,
	setSpeedCurvePoint,
	clearSpeedCurve,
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
	hooke: 'mdi:chart-line-variant',
	ratchet: 'mdi:sawtooth-wave',
	rough: 'mdi:grain',
}
const shapeLabel = (n: string) => n[0].toUpperCase() + n.slice(1)
const fields = computed(() => typeFields[composer.type])
// The firmware clamps the wall spring to the max-stiffness global.
const wallCap = computed(() => {
	const cap = globals[Global.MAX_SLOPE]
	return wire.value && wire.value.flags & PF.BOUNDED && composer.feel.endStiffness > cap + 1e-6
		? ((cap * 100 * Math.PI) / 180).toFixed(1)
		: ''
})
// The clicks have their own groups at the top.
const groups = feelGroups.filter(g => g.id !== 'click').map(g => ({...g, fields: feelFields.filter(f => f.group === g.id)}))

// The feels driven by the page know no sides.
const waysOptions = computed(() => (Object.keys(pressWays) as PressWays[]).filter(w => !toy.value || w === 'off' || w === 'center'))
const styleOptions = computed(() => [...Object.keys(clickStyles), ...(pressClick.style === 'custom' ? ['custom'] : [])])
const styleLabels = computed(() => styleOptions.value.map(s => clickStyles[s as ClickStyle]?.label ?? 'Custom'))
const strength = {min: 0, max: 100, step: 1, precision: 0, scale: 100, suffix: '%'}
const length = {min: 1, max: 40, step: 0.5, precision: 1, scale: 1, suffix: ' ms', hint: 'Short is a crisp tap, long a dull thud'}
const pressFields = [
	{key: 'press', label: 'Press strength', hint: 'When the knob goes down', ...strength},
	{key: 'pressMs', label: 'Press length', ...length},
	{key: 'release', label: 'Release strength', hint: 'When the knob is let go. 0 = no click there', ...strength},
	{key: 'releaseMs', label: 'Release length', ...length},
] as const
const turnFields = feelFields.filter(f => f.group === 'click')

// Freehand editor: one period of energy, detent in the middle.
const paintEditor = (c: HTMLCanvasElement) => drawEditor(c, composer.samples)
const drawing = ref(false)
let last: {column: number; value: number} | null = null
function editAt(e: PointerEvent) {
	const n = composer.samples.length // 64, or the whole table for rough
	const hit = editorHit(e.currentTarget as HTMLCanvasElement, e.clientX, e.clientY, n)
	const from = last ?? hit
	const steps = Math.max(1, Math.abs(hit.column - from.column))
	for (let s = 0; s <= steps; s++) {
		const col = Math.round(from.column + ((hit.column - from.column) * s) / steps)
		composer.samples[(col + n / 2) % n] =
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
const curveActive = ref<number | null>(null)
// The axis holds still while a point is dragged.
let heldAxis: number | null = null
const curveShown = () => composer.speedCurve ?? DEFAULT_SPEED_CURVE
const curveAxis = () => heldAxis ?? speedCurveAxis(curveShown())
function paintCurve(c: HTMLCanvasElement) {
	const now = performance.now()
	const dt = Math.min(0.1, (now - lastPaint) / 1000)
	lastPaint = now
	speed += (Math.abs(dial.state?.velocity ?? 0) - speed) * (dt / (SPEED_SMOOTHING + dt))
	const w = wire.value
	let gain = 1
	if (w && w.fadeCurveSpeed > 0) gain = curveGain(w, speed)
	else if (composer.feel.fadeSpeed > 0) gain = 1 / (1 + (speed / composer.feel.fadeSpeed) ** 2)
	drawSpeedCurve(c, {
		bezier: curveShown(),
		on: !!composer.speedCurve,
		fadeSpeed: composer.feel.fadeSpeed,
		xMax: curveAxis(),
		speed,
		gain,
		active: curveActive.value,
	})
}
let dragging: number | null = null
function curveHit(e: PointerEvent) {
	return speedCurveHit(e.currentTarget as HTMLCanvasElement, e.clientX, e.clientY, curveShown(), curveAxis())
}
function onCurveDown(e: PointerEvent) {
	const {index} = curveHit(e)
	if (index === null) return
	;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
	heldAxis = curveAxis()
	dragging = index
	curveActive.value = index
	setSpeedCurvePoint(index, curveHit(e).at)
}
function onCurveMove(e: PointerEvent) {
	const hit = curveHit(e)
	if (dragging === null) curveActive.value = hit.index
	else setSpeedCurvePoint(dragging, hit.at)
}
function onCurveUp() {
	dragging = null
	heldAxis = null
}
function setSpeedCurveOn(on: boolean) {
	if (on) setSpeedCurvePoint(0, [...(composer.speedCurve ?? DEFAULT_SPEED_CURVE)[0]] as CurvePoint)
	else clearSpeedCurve()
}
</script>

<template>
	<ParameterGrid class="ComposerPane">
		<ParameterGroup v-if="!toy?.ownPressClick" name="press-click" label="Pressing" icon="mdi:gesture-tap">
			<Parameter label="Press" hint="Where the knob can be pressed. A switch or a selector steps through its options: up and right one on, down and left one back">
				<InputDropdown
					id="press-ways"
					:model-value="composer.press"
					:options="waysOptions"
					:labels="waysOptions.map(w => pressWays[w].label)"
					:icons="waysOptions.map(w => pressWays[w].icon)"
					align="left"
					@update:model-value="setPressWays($event as PressWays)"
				/>
			</Parameter>
			<template v-if="composer.press !== 'off'">
				<Parameter label="Click" hint="Sets everything below. Changing any of it makes this Custom">
					<InputDropdown
						id="press-style"
						:model-value="pressClick.style"
						:options="styleOptions"
						:labels="styleLabels"
						align="left"
						@update:model-value="setPressClickStyle($event as ClickStyle)"
					/>
				</Parameter>
				<Parameter v-for="f in pressFields" :key="f.key" :label="f.label" :hint="f.hint">
					<InputNumber
						:data-press="f.key"
						:model-value="shown(pressClick[f.key], f.scale, f.step)"
						:min="f.min"
						:max="f.max"
						:step="f.step"
						:precision="f.precision"
						:suffix="f.suffix"
						clamp-min
						clamp-max
						@update:model-value="setPressClickShape({[f.key]: $event / f.scale})"
					/>
				</Parameter>
				<Parameter label="One push" hint="The motor pushes one way only, instead of a push and a pull: duller, and the knob moves a little">
					<InputSwitch id="press-one-sided" :model-value="pressClick.oneSided" @update:model-value="setPressClickShape({oneSided: $event})" />
				</Parameter>
			</template>
		</ParameterGroup>

		<ParameterGroup name="turn-click" label="Click on turning" icon="mdi:rotate-right">
			<Parameter label="Click" hint="A click each time the knob passes from one detent to the next. Belongs to the feel, and needs detents">
				<InputSwitch id="turn-click" :model-value="composer.feel.clickAmp > 0" @update:model-value="setTurnClickOn($event)" />
			</Parameter>
			<template v-if="composer.feel.clickAmp > 0">
				<Parameter v-for="f in turnFields" :key="f.key" :label="f.label" :hint="f.hint">
					<InputNumber
						:data-feel="f.key"
						:model-value="shown(composer.feel[f.key], f.scale, f.step)"
						:min="f.min"
						:max="f.max"
						:step="f.step"
						:precision="f.precision"
						:suffix="f.suffix"
						clamp-min
						clamp-max
						@update:model-value="setFeel(f.key, $event, f.scale, f.step)"
					/>
				</Parameter>
			</template>
		</ParameterGroup>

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

		<!-- The color feel sets the LED itself. -->
		<ParameterGroup v-if="composer.host !== 'color'" name="look" label="Look" icon="mdi:palette-outline">
			<Parameter label="Color" icon="mdi:circle-half-full" hint="The color of the knob's LED, and of the shadow under the knob on the page. It goes with the profile, so the knob keeps it after power off">
				<InputColor id="body-color" :model-value="composer.color" @update:model-value="setLedColor($event)" />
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
			<Parameter
				v-if="g.id === 'detent'"
				label="Speed curve"
				icon="mdi:chart-bell-curve-cumulative"
				hint="Strength of the detents and clicks against the knob's speed, drawn as a Bezier with straight lines past its ends. Replaces Fade speed while on"
			>
				<InputSwitch id="speed-curve-on" :model-value="!!composer.speedCurve" @update:model-value="setSpeedCurveOn($event)" />
			</Parameter>
			<li v-if="g.id === 'detent'" class="wide">
				<CanvasView
					id="speed-curve"
					class="editor"
					:draw="paintCurve"
					v-tooltip="`Strength (0 to 100%) against speed (0 to ${curveAxis()} rad/s)`"
					aria-label="Speed curve: strength of the detents against speed"
					@pointerdown="onCurveDown"
					@pointermove="onCurveMove"
					@pointerup="onCurveUp"
					@pointercancel="onCurveUp"
					@pointerleave="curveActive = dragging === null ? null : curveActive"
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
