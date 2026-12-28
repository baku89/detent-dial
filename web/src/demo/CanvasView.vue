<!-- A canvas redrawn every animation frame by the given function. -->
<script setup lang="ts">
import {onBeforeUnmount, onMounted, useTemplateRef} from 'vue'

const props = defineProps<{draw: (canvas: HTMLCanvasElement) => void}>()
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
defineExpose({canvas})

let raf = 0
onMounted(() => {
	const loop = () => {
		// Not while hidden (another tab, a folded group): it has no size then.
		if (canvas.value?.clientWidth) props.draw(canvas.value)
		raf = requestAnimationFrame(loop)
	}
	raf = requestAnimationFrame(loop)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
	<canvas ref="canvas" class="CanvasView" />
</template>

<style scoped>
.CanvasView {
	display: block;
	width: 100%;
	touch-action: none;
}
</style>
