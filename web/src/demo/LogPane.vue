<!-- Device and demo log. -->
<script setup lang="ts">
import {InputButton, ParameterGrid, ParameterHeading} from 'tweeq'
import {nextTick, useTemplateRef, watch} from 'vue'

import {logLines} from './store'

const logEl = useTemplateRef<HTMLPreElement>('logEl')
watch(logLines, async () => {
	await nextTick()
	if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight
})
</script>

<template>
	<div class="LogPane">
		<ParameterGrid>
			<ParameterHeading>
				Log
				<template #right>
					<InputButton icon="mdi:delete-outline" tooltip="Clear the log" subtle narrow @click="logLines = []" />
				</template>
			</ParameterHeading>
		</ParameterGrid>
		<pre id="log" ref="logEl" class="log">{{ logLines.join('\n') }}</pre>
	</div>
</template>

<style scoped>
.LogPane {
	display: flex;
	flex-direction: column;
	gap: var(--tq-gap-related);
	height: 100%;
	padding: var(--tq-pane-padding);
}
.log {
	flex: 1;
	min-height: 120px;
	overflow: auto;
	background: var(--tq-color-input);
	border-radius: var(--tq-radius-input);
	padding: var(--tq-gap-related) var(--tq-gap-control);
	font-family: var(--tq-font-code);
	font-size: 11px;
	line-height: 1.45;
	color: var(--tq-color-text-mute);
	white-space: pre-wrap;
	user-select: text;
}
</style>
