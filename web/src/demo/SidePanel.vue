<!-- The tabs beside the knob, or in the sheet below it where there is one column. -->
<script setup lang="ts">
import {ref, watch} from 'vue'

import ComposerPane from './ComposerPane.vue'
import DevicePane from './DevicePane.vue'
import GalleryPane from './GalleryPane.vue'
import IncidentsPane from './IncidentsPane.vue'
import LogPane from './LogPane.vue'
import TabStrip from './TabStrip.vue'

/** `sheet`: at the bottom of the window, with room for its round corners. `folded`: only the strip of tabs is in view. */
defineProps<{sheet?: boolean; folded?: boolean}>()
/** A tab was clicked, the active one too. */
const emit = defineEmits<{pick: []}>()

// A strip of tabs as on Glisp's floating panels, with icons of the same set (Phosphor).
const tabs = [
	{id: 'feel', label: 'Feel', icon: 'ph:hand-tap'},
	{id: 'parameters', label: 'Parameters', icon: 'ph:sliders-horizontal'},
	{id: 'device', label: 'Device', icon: 'ph:cpu'},
	{id: 'log', label: 'Log', icon: 'ph:terminal-window'},
	{id: 'incidents', label: 'Incidents', icon: 'ph:flag'},
] as const
const TAB_KEY = 'detent-dial.tab'
const saved = localStorage.getItem(TAB_KEY)
const tab = ref<string>(tabs.some(t => t.id === saved) ? saved! : 'feel')
watch(tab, id => localStorage.setItem(TAB_KEY, id))

function onStrip(e: MouseEvent) {
	if ((e.target as Element).closest('[role=tab]')) emit('pick')
}
</script>

<template>
	<div class="side" :class="{sheet, folded}">
		<div class="head">
			<TabStrip v-model="tab" class="tabs" :tabs="tabs" @click="onStrip" />
			<slot />
		</div>
		<div class="panels" :inert="folded">
			<div v-show="tab === 'feel'" class="panel scroll"><GalleryPane /></div>
			<div v-show="tab === 'parameters'" class="panel scroll"><ComposerPane /></div>
			<div v-show="tab === 'device'" class="panel scroll"><DevicePane /></div>
			<div v-show="tab === 'log'" class="panel scroll"><LogPane /></div>
			<div v-show="tab === 'incidents'" class="panel scroll"><IncidentsPane /></div>
		</div>
	</div>
</template>

<style scoped>
.side {
	display: flex;
	flex-direction: column;
	width: 100%;
	height: 100%;
}
/* Below it, as far from what is in the tab as on a Glisp panel, whose first row is taller. */
.head {
	display: flex;
	flex: none;
	gap: var(--tq-gap-related);
	align-items: center;
	padding: 7px 6px 4px;
}
.sheet .head {
	box-sizing: border-box;
	height: 48px;
	padding: 0 var(--tq-pane-padding);
}
.tabs {
	flex: 1;
}
/* Not under the strip either, where a phone keeps room for its home bar. */
.sheet .panels {
	transition: opacity 240ms;
}
.folded .panels {
	opacity: 0;
}
/* Nothing of any tab is in view. */
.folded .tabs :deep(.strip-tab.active) {
	box-shadow: none;
	color: var(--tq-color-text-mute);
}
.panels {
	display: flex;
	flex: 1;
	flex-direction: column;
	min-height: 0;
}
.panel {
	position: relative;
	flex: 1;
	min-height: 0;
}
/* The bar has the pane's padding on its side to itself, as in Glisp's panels. */
.panel.scroll {
	overflow-y: auto;
	scrollbar-gutter: stable;
}
.panel.scroll > * {
	padding-right: 2px;
}
.panel.scroll::-webkit-scrollbar {
	width: calc(var(--tq-pane-padding) - 2px);
}
.panel.scroll::-webkit-scrollbar-thumb {
	border: 2px solid transparent;
	border-radius: 9999px;
	background: var(--tq-color-border) padding-box;
}
.folded .tabs :deep(.strip-label) {
	font-weight: inherit;
}
</style>
