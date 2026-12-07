<!-- Presets, parameter type, detent shape and feel. -->
<script setup lang="ts">
import {
	Icon,
	InputButton,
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

import {Global, PF, shapes, type ShapeName} from '../lib'
import CanvasView from './CanvasView.vue'
import {
	categories,
	EDITOR_SAMPLES,
	feelFields,
	feelGroups,
	presets,
	typeFields,
	typeIcons,
	typeLabels,
	type FeelKey,
	type ParamType,
} from './composer'
import {drawEditor, editorHit} from './draw'
import {
	activePreset,
	built,
	composer,
	feelDefaults,
	globals,
	selectPreset,
	setFeel,
	setOpt,
	setShape,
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
	ratchet: 'mdi:sawtooth-wave',
	twoScale: 'mdi:ruler',
	cam: 'mdi:chart-bell-curve-cumulative',
	gravel: 'mdi:dots-grid',
	sandpaper: 'mdi:grain',
}
const shapeLabels: Record<string, string> = {twoScale: 'Coarse and fine'}
const shapeLabel = (n: string) => shapeLabels[n] ?? n[0].toUpperCase() + n.slice(1)
const gallery = categories.map(c => ({...c, items: presets.filter(p => p.category === c.id)}))
const keyOf = (name: string) => {
	const i = presets.findIndex(p => p.name === name)
	return i < 9 ? ` (key ${i + 1})` : ''
}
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
</script>

<template>
	<ParameterGrid class="ComposerPane">
		<ParameterGroup name="presets" label="Feels" icon="mdi:star-four-points-outline">
			<li id="presets" class="wide">
				<template v-for="c in gallery" :key="c.id">
					<h3 class="category"><Icon class="icon" :icon="c.icon" />{{ c.label }}</h3>
					<div class="presets">
						<InputButton
							v-for="p in c.items"
							:key="p.name"
							:icon="p.icon"
							:label="p.name"
							:tooltip="p.note + keyOf(p.name)"
							:subtle="activePreset !== p.name"
							:class="{active: activePreset === p.name}"
							@click="selectPreset(p)"
						/>
					</div>
				</template>
			</li>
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
.presets {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
	gap: var(--tq-gap-related);
}
.category {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-related);
	margin: 0.9em 0 0.4em;
	font-size: inherit;
	font-weight: normal;
	color: var(--tq-color-text-mute);
}
.category:first-child {
	margin-top: 0;
}
.category .icon {
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
.presets :deep(button) {
	justify-content: flex-start;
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
