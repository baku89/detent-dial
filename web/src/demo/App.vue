<!-- Detent Dial demo. UI: Tweeq (github.com/baku89/tweeq). -->
<script setup lang="ts">
import {useMediaQuery} from '@vueuse/core'
import {
	App as TqApp,
	Icon,
	IconIndicator,
	initTweeq,
	InputButton,
	PaneSplit,
	Parameter,
	ParameterGrid,
	Popover,
	TitleBar,
	useTweeq,
} from 'tweeq'
import {computed, onMounted, ref, useTemplateRef, watch} from 'vue'

import {Calibrate} from '../lib'
import ComposerPane from './ComposerPane.vue'
import {presets} from './composer'
import DevicePane from './DevicePane.vue'
import GalleryPane from './GalleryPane.vue'
import IncidentsPane from './IncidentsPane.vue'
import LogPane from './LogPane.vue'
import Stage from './Stage.vue'
import TabStrip from './TabStrip.vue'
import {
	ackLamp,
	calibrate,
	autoState,
	connected,
	connecting,
	connectKnob,
	disconnectKnob,
	guardActive,
	isReal,
	lastAckMs,
	notice,
	nudge,
	recenter,
	reportProblem,
	selectPreset,
	serialSupported,
	testClick,
	transportName,
	startAutoConnect,
	useSimulator,
} from './store'

initTweeq('com.baku89.detent-dial', {colorMode: 'dark', accentColor: '#f2b84b'})
const Tq = useTweeq()

const wide = useMediaQuery('(min-width: 900px)')
const status = computed(() =>
	connecting.value
		? 'Connecting…'
		: !connected.value
			? 'Disconnected'
			: isReal.value
				? transportName.value
				: autoState.value === 'released'
					? 'Simulator (port released for flashing)'
					: autoState.value === 'waiting'
						? 'Simulator (waiting for knob)'
						: 'Simulator'
)
const noticeIcon = computed(
	() =>
		({info: 'mdi:information-outline', success: 'mdi:check-circle-outline', warning: 'mdi:alert-outline', error: 'mdi:alert-circle-outline'})[
			notice.value?.kind ?? 'info'
		]
)
const anchor = useTemplateRef<HTMLElement>('anchor')

// Right panel: a strip of tabs as on Glisp's floating panels. The Feel tab is split: feels above, their parameters below.
const tabs = [
	{id: 'feel', label: 'Feel', icon: 'mdi:tune-variant'},
	{id: 'device', label: 'Device', icon: 'mdi:chip'},
	{id: 'log', label: 'Log', icon: 'mdi:console-line'},
	{id: 'incidents', label: 'Incidents', icon: 'mdi:flag-outline'},
] as const
const TAB_KEY = 'detent-dial.tab'
const saved = localStorage.getItem(TAB_KEY)
const tab = ref<string>(tabs.some(t => t.id === saved) ? saved! : 'feel')
watch(tab, id => localStorage.setItem(TAB_KEY, id))
const helpOpen = ref(false)
// Help opens while the pointer is over its icon or over the help itself, so it
// can be read and its links clicked; it closes a moment after leaving both.
const helpButton = useTemplateRef<HTMLElement>('helpButton')
let helpTimer: ReturnType<typeof setTimeout> | undefined
function hoverHelp(inside: boolean) {
	clearTimeout(helpTimer)
	if (inside) helpOpen.value = true
	else helpTimer = setTimeout(() => (helpOpen.value = false), 200)
}

// App menu (click the title bar icon), command palette (Cmd/Ctrl+P) and keys.
Tq.actions.register([
	{
		id: 'device',
		icon: 'mdi:chip',
		order: 10,
		children: [
			{id: 'connect', label: 'Connect the knob (last used port)', icon: 'mdi:usb', bind: 'c', perform: () => connectKnob()},
			{id: 'disconnect', label: 'Disconnect and free the serial port', icon: 'mdi:link-off', bind: 'd', perform: disconnectKnob},
			{id: 'choose_port', label: 'Connect: choose another port…', icon: 'mdi:usb-port', bind: 'shift+c', perform: () => connectKnob(true)},
			{id: 'test_click', label: 'Test click', icon: 'mdi:vibrate', bind: 't', perform: testClick},
			{id: 'report_problem', label: 'Report problem (save the last 30 s)', icon: 'mdi:flag-plus-outline', bind: 'r', perform: reportProblem},
			{id: 'strain_tare', label: 'Strain: tare', icon: 'mdi:scale-balance', perform: () => calibrate(Calibrate.STRAIN_TARE)},
			{
				id: 'strain_pressed',
				label: 'Strain: set pressed level',
				icon: 'mdi:gesture-tap-hold',
				perform: () => calibrate(Calibrate.STRAIN_PRESSED),
			},
		],
	},
	{
		id: 'knob',
		icon: 'mdi:rotate-right',
		order: 20,
		children: [
			{id: 'reset_value', label: 'Reset value', icon: 'mdi:backup-restore', bind: '0', perform: recenter},
			{id: 'nudge_cw', label: 'Nudge clockwise (simulator)', icon: 'mdi:rotate-right', bind: 'right?repeat', perform: () => nudge(0.12)},
			{id: 'nudge_ccw', label: 'Nudge counterclockwise (simulator)', icon: 'mdi:rotate-left', bind: 'left?repeat', perform: () => nudge(-0.12)},
		],
	},
	{
		id: 'feels',
		icon: 'mdi:star-four-points-outline',
		order: 30,
		children: presets.map((p, i) => ({
			id: 'feel_' + p.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
			label: p.name,
			icon: p.icon,
			bind: i < 9 ? String(i + 1) : undefined,
			perform: () => selectPreset(p),
		})),
	},
	{
		id: 'help',
		icon: 'mdi:help-circle-outline',
		order: 40,
		children: [{id: 'show_help', label: 'Controls and shortcuts', icon: 'mdi:keyboard-outline', bind: 'shift+/', perform: () => (helpOpen.value = !helpOpen.value)}],
	},
])

onMounted(() => void useSimulator().then(startAutoConnect))
</script>

<template>
	<TqApp>
		<template #title>
			<TitleBar name="Detent Dial" icon="./icon.svg">
				<template #right>
					<IconIndicator
						v-if="guardActive"
						id="guard"
						v-tooltip="{title: 'Oscillation guard active', description: 'The knob was ringing, so detent and wall gains are reduced. They recover by themselves; lower Max stiffness if it keeps happening.'}"
						icon="mdi:alert-outline"
						active
						glow
					/>
					<IconIndicator
						id="ack"
						v-tooltip="lastAckMs === null ? 'No profile sent yet' : `Last profile acknowledged in ${lastAckMs.toFixed(0)} ms`"
						icon="mdi:check-circle-outline"
						:active="ackLamp"
					/>
					<span ref="anchor" class="link">
						<IconIndicator
							v-tooltip="isReal ? 'Real knob over Web Serial' : 'Simulated knob: same engine as the firmware'"
							:icon="isReal ? 'mdi:usb' : 'mdi:monitor'"
							:active="isReal"
							glow
						/>
						<span id="status" class="status" :class="{live: isReal}">{{ status }}</span>
					</span>
					<InputButton
						v-if="isReal"
						id="disconnect"
						icon="mdi:link-off"
						label="Disconnect"
						tooltip="Frees the serial port and stops auto-connect until you connect again (key D, then C)"
						@click="disconnectKnob"
					/>
					<InputButton
						v-else
						id="connect"
						icon="mdi:usb"
						label="Connect knob"
						:disabled="connecting"
						:blink="connecting"
						:tooltip="serialSupported ? 'Web Serial, 230400 baud. Reuses the port you chose last time (key C, or Shift+C to choose another).' : 'Needs Web Serial: Chrome or Edge on a desktop'"
						@click="connectKnob()"
					/>
					<button
						id="help"
						ref="helpButton"
						class="help-button"
						:class="{open: helpOpen}"
						type="button"
						aria-label="Controls and shortcuts"
						@pointerenter="hoverHelp(true)"
						@pointerleave="hoverHelp(false)"
						@click="helpOpen = true"
					>
						<Icon class="icon" icon="mdi:help-circle-outline" />
					</button>
					<Popover :reference="helpButton" :open="helpOpen" placement="bottom-end" arrow exit-transition @update:open="helpOpen = $event">
						<div @pointerenter="hoverHelp(true)" @pointerleave="hoverHelp(false)">
							<ParameterGrid class="help">
								<Parameter label="Turn" icon="mdi:rotate-right">Drag the dial, scroll over it, or use the arrow keys</Parameter>
								<Parameter label="Press" icon="mdi:gesture-tap-hold">Hold Space or the Press button</Parameter>
								<Parameter label="Feels" icon="mdi:star-four-points-outline">Keys 1 to 9</Parameter>
								<Parameter label="Knob" icon="mdi:usb">C: connect (last port), D: disconnect and free the port, Shift+C: choose a port</Parameter>
								<Parameter label="Problem" icon="mdi:flag-outline">R: save the last 30 s as an incident (Incidents tab)</Parameter>
								<Parameter label="Numbers" icon="mdi:numeric">Drag to scrub. Shift: faster, Alt: finer. Right-click to reset.</Parameter>
								<Parameter label="Commands" icon="mdi:keyboard-outline">Cmd/Ctrl+P, or click the icon at the top left</Parameter>
								<Parameter label="Based on" icon="mdi:source-fork">
									<a href="https://github.com/scottbez1/smartknob" target="_blank" rel="noopener">SmartKnob</a>
									by Scott Bezek (Apache 2.0 / CC BY 4.0), modified
								</Parameter>
								<Parameter label="License" icon="mdi:scale-balance">
									Detent Dial by baku89, MIT. UI:
									<a href="https://github.com/baku89/tweeq" target="_blank" rel="noopener">Tweeq</a>
								</Parameter>
							</ParameterGrid>
						</div>
					</Popover>
				</template>
			</TitleBar>
			<Popover :reference="anchor" :open="!!notice" placement="bottom-end" :offset="6" :light-dismiss="false" arrow passive exit-transition :flash="notice?.kind === 'warning' || notice?.kind === 'error'">
				<div v-if="notice" id="notice" class="notice" :class="notice.kind">
					<Icon class="icon" :icon="noticeIcon" />
					<span>{{ notice.text }}</span>
				</div>
			</Popover>
		</template>

		<div class="layout">
			<PaneSplit class="split" name="main" :direction="wide ? 'horizontal' : 'vertical'" :size="wide ? 42 : 55" :scroll="[true, false]">
				<template #first><Stage /></template>
				<template #second>
					<div class="side">
						<TabStrip v-model="tab" class="tabs" :tabs="tabs" />
						<div v-show="tab === 'feel'" class="panel">
							<PaneSplit name="feel" direction="vertical" :size="50">
								<template #first><GalleryPane /></template>
								<template #second><ComposerPane /></template>
							</PaneSplit>
						</div>
						<div v-show="tab === 'device'" class="panel scroll"><DevicePane /></div>
						<div v-show="tab === 'log'" class="panel scroll"><LogPane /></div>
						<div v-show="tab === 'incidents'" class="panel scroll"><IncidentsPane /></div>
					</div>
				</template>
			</PaneSplit>
		</div>
	</TqApp>
</template>

<style scoped>
.side {
	display: flex;
	flex-direction: column;
	width: 100%;
	height: 100%;
}
/* Below it, as far from what is in the tab as on a Glisp panel, whose first row is taller. */
.tabs {
	flex: none;
	padding: 6px 6px 4px;
}
.panel {
	position: relative;
	flex: 1;
	min-height: 0;
}
.panel.scroll {
	overflow-y: auto;
}
.layout {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
}
.split {
	position: relative;
	flex: 1;
	min-height: 0;
}
.link {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-group);
}
.status {
	color: var(--tq-color-text-mute);
	white-space: nowrap;
	line-height: var(--tq-input-height);
}
.status.live {
	color: var(--tq-color-accent);
}
.notice {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-related);
	max-width: 340px;
	line-height: 1.4;
}
.notice .icon {
	flex: none;
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
.notice.success .icon {
	color: var(--tq-color-success);
}
.notice.warning {
	color: var(--tq-color-warning);
}
.notice.error {
	color: var(--tq-color-error);
}
.help {
	grid-template-columns: max-content minmax(var(--tq-input-comfortable-width), 1fr);
	max-width: 420px;
	line-height: 1.4;
}
.help a {
	color: var(--tq-color-text-mute);
	text-decoration: underline;
}
.help-button {
	display: grid;
	place-items: center;
	width: var(--tq-input-height);
	height: var(--tq-input-height);
	color: var(--tq-color-text-mute);
	cursor: pointer;
}
.help-button:hover,
.help-button.open {
	color: var(--tq-color-text);
}
.help-button .icon {
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
</style>
