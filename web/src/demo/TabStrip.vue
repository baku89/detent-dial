<script setup lang="ts">
// A row of tabs styled like the strip on a floating panel in Glisp's canvas
// (site/canvas/src/FloatPanel.vue): icon and label, muted until hovered, the
// active one underlined and bold. It only uses Tweeq's Icon and CSS variables,
// so it can move into Tweeq as is and the panel's strip can use it too.
import {Icon} from 'tweeq'

export interface StripTab {
	id: string
	label: string
	icon: string
	/** Shown as a dot on the tab, and read out as its label. */
	alert?: string
}

defineProps<{tabs: readonly StripTab[]}>()
const active = defineModel<string>({required: true})
</script>

<template>
	<div class="TabStrip" role="tablist">
		<button
			v-for="tab in tabs"
			:id="'tab-' + tab.id"
			:key="tab.id"
			class="strip-tab"
			:class="{active: tab.id === active}"
			type="button"
			role="tab"
			:aria-selected="tab.id === active"
			@click="active = tab.id"
		>
			<Icon class="icon" :icon="tab.icon" />
			<span class="strip-label" :data-label="tab.label">{{ tab.label }}</span>
			<span v-if="tab.alert" class="alert" :aria-label="tab.alert" />
		</button>
	</div>
</template>

<style scoped>
.TabStrip {
	display: flex;
	gap: 2px;
	min-width: 0;
	overflow-x: auto;
	scrollbar-width: none;
}
.strip-tab {
	display: flex;
	flex: none;
	gap: var(--tq-gap-related);
	align-items: center;
	height: 24px;
	padding-inline: 6px;
	border: none;
	background: none;
	color: var(--tq-color-text-mute);
	white-space: nowrap;
	cursor: pointer;
}
.strip-tab:hover {
	color: var(--tq-color-text);
}
.strip-tab:focus-visible {
	box-shadow: inset 0 0 0 1px var(--tq-color-accent);
}
.strip-tab.active {
	box-shadow: inset 0 -2px 0 currentColor;
	color: var(--tq-color-text);
}
.strip-tab.active .strip-label {
	font-weight: 600;
}
.icon {
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
/* As wide as when bold, so the tabs do not shift when the active one changes. */
.strip-label {
	display: inline-grid;
}
.strip-label::after {
	content: attr(data-label);
	visibility: hidden;
	overflow: hidden;
	height: 0;
	font-weight: 600;
}
.alert {
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: var(--tq-color-error);
}
</style>
