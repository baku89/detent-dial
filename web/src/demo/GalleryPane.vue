<!-- The gallery of feels, grouped by category. -->
<!-- Copyright 2026 Baku Hashimoto. GPL-3.0-or-later. -->
<script setup lang="ts">
import {Icon, InputButton} from 'tweeq'

import {categories, presets} from './composer'
import {activePreset, selectPreset} from './store'

const gallery = categories.map(c => ({...c, items: presets.filter(p => p.category === c.id)}))
const keyOf = (name: string) => {
	const i = presets.findIndex(p => p.name === name)
	return i < 9 ? ` (key ${i + 1})` : ''
}
</script>

<template>
	<div id="presets" class="GalleryPane">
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
	</div>
</template>

<style scoped>
.GalleryPane {
	padding: var(--tq-pane-padding);
}
.presets {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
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
</style>
