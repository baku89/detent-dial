import vue from '@vitejs/plugin-vue'
import {fileURLToPath} from 'node:url'
import {defineConfig} from 'vite'
import glsl from 'vite-plugin-glsl'

// Tweeq (github.com/baku89/tweeq) is not published to npm: it is vendored as
// source in dev_modules/tweeq (git clone + `yarn install --production`) and
// aliased here, the same way Koma consumes it.
const stub = fileURLToPath(new URL('./src/demo/monaco-stub.ts', import.meta.url))

export default defineConfig({
	base: './',
	plugins: [glsl(), vue()],
	resolve: {
		// Tweeq has its own node_modules; keep a single vue / pinia instance.
		dedupe: ['vue', 'pinia', '@vueuse/core'],
		alias: [
			// Tweeq's code editor is unused here; keep Monaco out of the bundle.
			{find: /^monaco-editor(-vue3)?$/, replacement: stub},
			{
				find: 'tweeq',
				replacement: fileURLToPath(new URL('./dev_modules/tweeq/src', import.meta.url)),
			},
		],
	},
	define: {
		// Needed by p-queue inside Tweeq.
		'process.env.PROMISE_QUEUE_COVERAGE': false,
		// Stamped into incident reports so a log can be matched to a page build.
		__BUILD__: JSON.stringify(new Date().toISOString()),
	},
	build: {target: 'es2022', chunkSizeWarningLimit: 1500},
	test: {environment: 'node', include: ['test/**/*.test.ts']},
} as any)
