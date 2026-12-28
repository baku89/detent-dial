<!--
	One column: what is in the default slot, and a sheet at the bottom of which only the
	head shows until it is brought up. A click behind it, or Esc, folds it away again.
-->
<script setup lang="ts">
import {useEventListener} from '@vueuse/core'
import {ref} from 'vue'

const open = ref(false)
const show = () => (open.value = true)
const toggle = () => (open.value = !open.value)

useEventListener('keydown', e => {
	// A field or an open dropdown has the first use of Esc.
	const busy = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || document.querySelector('[popover=auto]:popover-open')
	if (e.key === 'Escape' && !busy) open.value = false
}, {capture: true})
</script>

<template>
	<div class="BottomSheet" :class="{open}">
		<div class="behind" :inert="open"><slot /></div>
		<div class="scrim" @click="open = false" />
		<div class="sheet"><slot name="sheet" :open="open" :toggle="toggle" :show="show" /></div>
	</div>
</template>

<style scoped>
.BottomSheet {
	/* The head of the panel, and the line above it. */
	--head: calc(49px + env(safe-area-inset-bottom, 0px));
	--ease: 240ms cubic-bezier(0.2, 0, 0, 1);
	position: relative;
	flex: 1;
	min-height: 0;
	overflow: hidden;
}
.behind {
	position: absolute;
	inset: 0 0 var(--head);
	overflow-y: auto;
}
.scrim {
	position: absolute;
	inset: 0;
	background: var(--tq-color-background);
	opacity: 0;
	pointer-events: none;
	transition: opacity var(--ease);
}
.open .scrim {
	opacity: 0.6;
	pointer-events: auto;
}
.sheet {
	position: absolute;
	inset: 72px 0 0;
	box-sizing: border-box;
	border-top: 1px solid var(--tq-color-border);
	background: var(--tq-color-background);
	transform: translateY(calc(100% - var(--head)));
	transition:
		transform var(--ease),
		border-radius var(--ease);
}
.open .sheet {
	border-radius: var(--tq-radius-pane) var(--tq-radius-pane) 0 0;
	box-shadow: var(--tq-shadow-pane);
	transform: none;
}
@media (prefers-reduced-motion: reduce) {
	.sheet,
	.scrim {
		transition: none;
	}
}
</style>
