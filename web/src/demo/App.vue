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
import {computed, onMounted, ref, useTemplateRef} from 'vue'

import {Calibrate} from '../lib'
import BottomSheet from './BottomSheet.vue'
import {presets} from './composer'
import SidePanel from './SidePanel.vue'
import Stage from './Stage.vue'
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
	knobSupported,
	setToyMuted,
	testClick,
	toyMuted,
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
				? ''
				: autoState.value === 'released'
					? 'Simulator (released for flashing)'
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
			{id: 'connect', label: 'Connect the knob', icon: 'mdi:usb', bind: 'c', perform: () => connectKnob()},
			{id: 'disconnect', label: 'Disconnect the knob', icon: 'mdi:link-off', bind: 'd', perform: disconnectKnob},
			{id: 'choose_port', label: 'Connect another knob…', icon: 'mdi:usb-port', bind: 'shift+c', perform: () => connectKnob(true)},
			{id: 'test_click', label: 'Test click', icon: 'mdi:vibrate', bind: 't', perform: testClick},
			{id: 'report_problem', label: 'Report problem', icon: 'mdi:flag-plus-outline', bind: 'r', perform: reportProblem},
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
			{id: 'reset_value', label: 'Reset value', icon: 'mdi:backup-restore', perform: recenter},
			{id: 'nudge_cw', label: 'Nudge clockwise', icon: 'mdi:rotate-right', bind: 'right?repeat', perform: () => nudge(0.12)},
			{id: 'nudge_ccw', label: 'Nudge counterclockwise', icon: 'mdi:rotate-left', bind: 'left?repeat', perform: () => nudge(-0.12)},
		],
	},
	{
		id: 'feels',
		icon: 'mdi:star-four-points-outline',
		order: 30,
		children: presets.map(p => ({
			id: 'feel_' + p.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
			label: p.name,
			icon: p.icon,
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
							v-tooltip="isReal ? 'Real knob over USB' : 'Simulated knob: same engine as the firmware'"
							:icon="isReal ? 'mdi:usb' : 'mdi:monitor'"
							:active="isReal"
							glow
						/>
						<span v-if="status" id="status" class="status">{{ status }}</span>
					</span>
					<InputButton
						v-if="isReal"
						id="disconnect"
						icon="mdi:link-off"
						label="Disconnect"
						tooltip="Lets go of the knob and stops auto-connect until you connect again (key D)"
						@click="disconnectKnob"
					/>
					<InputButton
						v-else
						id="connect"
						icon="mdi:usb"
						label="Connect knob"
						:disabled="connecting"
						:blink="connecting"
						:tooltip="knobSupported ? 'Choose a knob. One chosen before connects by itself when plugged in (key C connects the last one again)' : 'Needs Chrome or Edge'"
						@click="connectKnob(true)"
					/>
					<button
						id="mute"
						v-tooltip="toyMuted ? 'Turn sound on' : 'Turn sound off'"
						class="help-button"
						type="button"
						aria-label="Sound"
						:aria-pressed="!toyMuted"
						@click="setToyMuted(!toyMuted)"
					>
						<Icon class="icon" :icon="toyMuted ? 'mdi:volume-off' : 'mdi:volume-high'" />
					</button>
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
								<Parameter label="Press" icon="mdi:gesture-tap-hold">Hold Space. Shift+Space: half way. J, L, I, K: a side</Parameter>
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
			<PaneSplit v-if="wide" class="split" name="main" direction="horizontal" :size="42" :scroll="[true, false]">
				<template #first><Stage /></template>
				<template #second><SidePanel /></template>
			</PaneSplit>
			<BottomSheet v-else>
				<Stage />
				<template #sheet="{open, toggle, show}">
					<SidePanel sheet :folded="!open" @pick="show">
						<button
							id="sheet-toggle"
							class="help-button"
							type="button"
							:aria-label="open ? 'Fold the panel away' : 'Bring the panel up'"
							:aria-expanded="open"
							@click="toggle"
						>
							<Icon class="icon" :icon="open ? 'ph:caret-down' : 'ph:caret-up'" />
						</button>
					</SidePanel>
				</template>
			</BottomSheet>
		</div>
	</TqApp>
</template>

<style scoped>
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
/* On a phone the icon beside it says enough, and there is no room for the lamp. */
@media (max-width: 560px) {
	#ack,
	.status {
		display: none;
	}
}
:deep(.app-name) {
	white-space: nowrap;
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
