<!--
	One column: what is in the default slot, and a sheet at the bottom of which only the
	head shows until it is brought up. It comes up to right under the knob, which stays in view and
	in use. A click beside the knob, or Esc, folds the sheet away again.
-->
<script setup lang="ts">
import {useEventListener} from '@vueuse/core'
import {ref, useTemplateRef, watch} from 'vue'

const open = ref(false)
const show = () => (open.value = true)
const toggle = () => (open.value = !open.value)

// The sheet ends where the knob does when nothing is scrolled.
const behind = useTemplateRef<HTMLElement>('behind')
watch(open, on => on && behind.value?.scrollTo({top: 0, behavior: 'smooth'}))
function onBehind(e: MouseEvent) {
	if (!(e.target as HTMLElement).closest('.dial')) open.value = false
}

useEventListener('keydown', e => {
	// A field or an open dropdown has the first use of Esc.
	const busy = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || document.querySelector('[popover=auto]:popover-open')
	if (e.key === 'Escape' && !busy) open.value = false
}, {capture: true})
</script>

<template>
	<div class="BottomSheet" :class="{open}">
		<div ref="behind" class="behind" @click="onBehind"><slot /></div>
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
	container-type: size;
}
/* The side of the knob's square (Stage.vue). On a short window it is smaller, so the sheet has room. */
.behind,
.sheet {
	--dial-size: min(420px, 100cqw - 2 * var(--tq-pane-padding), max(180px, 100cqh - 280px));
}
.behind {
	position: absolute;
	inset: 0 0 var(--head);
	overflow-y: auto;
	scrollbar-width: none; /* it would come and go with the sheet, and move the knob */
}
.open .behind {
	overflow: hidden;
}
.sheet {
	position: absolute;
	inset: calc(var(--dial-size) + 2 * var(--tq-pane-padding) + 4px) 0 0;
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
	.sheet {
		transition: none;
	}
}
</style>
