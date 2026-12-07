// The demo does not use Tweeq's code editor (InputCode / MonacoEditor). Monaco
// is several megabytes, so it is replaced with this stub at build time (see
// vite.config.ts). Remove the alias if a code input is ever needed.
import {defineComponent, h} from 'vue'

export const CodeEditor = defineComponent({
	name: 'CodeEditorStub',
	setup: () => () => h('pre', 'Code editor is not bundled in this demo.'),
})
export const editor = {
	defineTheme() {},
	setTheme() {},
}
export const languages = {}
export default {}
