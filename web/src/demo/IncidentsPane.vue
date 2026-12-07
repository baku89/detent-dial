<!-- Flight recorder: incidents (unexpected disconnects and reports) for the firmware developer. -->
<script setup lang="ts">
import {Icon, InputButton, InputGroup, InputString, Parameter, ParameterGrid, ParameterGroup} from 'tweeq'
import {ref} from 'vue'

import {amend, deliver, incidents, LOG_SERVER, remove, serverUp, type Stored} from './recorder'
import {notify, reportNote, reportProblem} from './store'

const open = ref<string | null>(null)
const pct = (v: number) => `${(v * 100).toFixed(0)}%`
const when = (s: Stored) => new Date(s.incident.time).toLocaleString([], {hour12: false})

function download(s: Stored) {
	const url = URL.createObjectURL(new Blob([JSON.stringify(s.incident, null, '\t')], {type: 'application/json'}))
	const a = document.createElement('a')
	a.href = url
	a.download = `incident-${s.id}.json`
	a.click()
	URL.revokeObjectURL(url)
}
async function copy(s: Stored) {
	try {
		await navigator.clipboard.writeText(JSON.stringify(s.incident))
		notify('Incident copied as JSON', 'success')
	} catch (e) {
		notify(`Copy failed: ${(e as Error).message}`, 'error')
	}
}
/** What the detail view shows: everything except the bulk sample table. */
function brief(s: Stored) {
	const {samples, timeline, ...rest} = s.incident
	return JSON.stringify(
		{...rest, timeline: timeline.slice(-40), samples: `${samples.rows.length} rows of [${samples.fields.join(', ')}] in the JSON file`},
		null,
		2
	)
}
</script>

<template>
	<ParameterGrid class="IncidentsPane">
		<ParameterGroup name="report" label="Report a problem" icon="mdi:flag-outline">
			<Parameter label="Note" hint="What happened, e.g. trembling at rest. Saved with the last 30 s of data">
				<InputString id="report-note" :model-value="reportNote" @update:model-value="reportNote = $event" />
			</Parameter>
			<Parameter label="Snapshot" hint="Also taken automatically when the device drops off unexpectedly">
				<InputButton id="report" icon="mdi:flag-plus-outline" label="Report problem" tooltip="Saves the last 30 s of knob data and what the page sent (key R)" @click="reportProblem" />
			</Parameter>
			<li class="wide server" :class="{up: serverUp, down: serverUp === false}">
				<Icon class="icon" :icon="serverUp ? 'mdi:check-circle-outline' : 'mdi:cloud-off-outline'" />
				<span id="server-status">
					{{
						serverUp
							? `Log server reachable: incidents are written to web/logs/`
							: serverUp === false
								? `Log server not reachable (${LOG_SERVER}). Incidents stay in this browser and are sent when it comes up: npm run logs`
								: 'Checking the log server…'
					}}
				</span>
				<InputButton icon="mdi:refresh" tooltip="Try to send queued incidents now" subtle narrow @click="deliver()" />
			</li>
		</ParameterGroup>

		<ParameterGroup name="incidents" :label="`Incidents (${incidents.length})`" icon="mdi:history">
			<li v-if="!incidents.length" class="wide empty">Nothing recorded yet.</li>
			<li v-for="s in incidents" :key="s.id" class="wide incident" :data-incident="s.id">
				<div class="head">
					<Icon class="icon" :icon="s.incident.kind === 'disconnect' ? 'mdi:power-plug-off-outline' : 'mdi:flag-outline'" />
					<span class="title">
						{{ when(s) }} · {{ s.incident.kind === 'disconnect' ? 'Dropped off' : 'Report' }} · {{ s.incident.feel }}{{ s.incident.simulated ? ' · simulator' : '' }}
					</span>
					<Icon
						class="icon sent"
						:class="{ok: s.delivered}"
						:icon="s.delivered ? 'mdi:cloud-check-outline' : 'mdi:cloud-upload-outline'"
						v-tooltip="s.delivered ? `Delivered: web/logs/${s.file}` : 'Not delivered yet: the log server is not reachable'"
					/>
					<InputGroup>
						<InputButton icon="mdi:eye-outline" tooltip="Show or hide the details" subtle narrow @click="open = open === s.id ? null : s.id" />
						<InputButton icon="mdi:download" tooltip="Download as JSON" subtle narrow @click="download(s)" />
						<InputButton icon="mdi:content-copy" tooltip="Copy the JSON" subtle narrow @click="copy(s)" />
						<InputButton icon="mdi:delete-outline" tooltip="Delete from this browser" subtle narrow @click="remove(s.id)" />
					</InputGroup>
				</div>
				<div class="numbers">
					peak torque {{ pct(s.incident.summary.peakTorque) }} · peak speed {{ s.incident.summary.peakVelocity.toFixed(1) }} rad/s · peak braking
					{{ s.incident.summary.peakBraking.toFixed(2) }} · mean torque {{ pct(s.incident.summary.meanTorque100ms) }} / {{ pct(s.incident.summary.meanTorque1s) }} /
					{{ pct(s.incident.summary.meanTorque5s) }} (0.1 / 1 / 5 s) · {{ s.incident.summary.seconds }} s at {{ s.incident.summary.streamHz }} Hz
				</div>
				<div v-if="s.incident.note || open === s.id" class="note">
					<InputString
						v-if="open === s.id"
						:model-value="s.incident.note"
						placeholder="Note"
						@update:model-value="amend(s.id, i => (i.note = $event))"
					/>
					<template v-else>{{ s.incident.note }}</template>
				</div>
				<pre v-if="open === s.id" class="detail">{{ brief(s) }}</pre>
			</li>
		</ParameterGroup>
	</ParameterGrid>
</template>

<style scoped>
.IncidentsPane {
	padding: var(--tq-pane-padding);
}
.wide {
	grid-column: 1 / -1;
}
.icon {
	flex: none;
	width: var(--tq-icon-size);
	height: var(--tq-icon-size);
}
.server {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-related);
	color: var(--tq-color-text-mute);
	line-height: 1.4;
}
.server span {
	flex: 1;
}
.server.down {
	color: var(--tq-color-warning);
}
.empty {
	color: var(--tq-color-text-mute);
}
.incident {
	display: flex;
	flex-direction: column;
	gap: var(--tq-gap-related);
	padding: var(--tq-gap-control);
	background: var(--tq-color-input);
	border-radius: var(--tq-radius-input);
}
.head {
	display: flex;
	align-items: center;
	gap: var(--tq-gap-related);
}
.title {
	flex: 1;
	min-width: 0;
}
.sent {
	color: var(--tq-color-text-mute);
}
.sent.ok {
	color: var(--tq-color-text);
}
.numbers,
.note {
	color: var(--tq-color-text-mute);
	line-height: 1.5;
}
.detail {
	max-height: 360px;
	overflow: auto;
	margin: 0;
	font-family: var(--tq-font-code);
	font-size: 11px;
	line-height: 1.45;
	color: var(--tq-color-text-mute);
	white-space: pre-wrap;
	user-select: text;
}
</style>
