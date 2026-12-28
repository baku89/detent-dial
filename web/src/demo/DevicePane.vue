<!-- Device info, globals, calibration and LEDs. -->
<script setup lang="ts">
import {
	IconIndicator,
	InputButton,
	InputDropdown,
	InputGroup,
	InputNumber,
	InputString,
	InputSwitch,
	Parameter,
	ParameterGrid,
	ParameterGroup,
} from 'tweeq'
import {computed, onBeforeUnmount, ref} from 'vue'

import {Calibrate, Global, SF} from '../lib'
import {
	autoConnect,
	autoState,
	calibrate,
	globals,
	hardwareName,
	info,
	liveFlags,
	power,
	setAutoConnect,
	setGlobal,
	ledsOff,
	setStream,
	shown,
	streamHz,
	testClick,
} from './store'

const PER_DEG = (100 * Math.PI) / 180
// Shown as value * scale with the unit. "%" of torque is percent of full torque.
const globalFields = [
	// view_base browns out its USB port above 50%, so the slider stops there.
	{id: Global.TORQUE_LIMIT, label: 'Torque limit', icon: 'mdi:car-speed-limiter', min: 0, max: 50, step: 1, precision: 0, scale: 100, suffix: '%', hint: 'Ceiling for every torque. The SmartKnob view_base browns out above 50%.'},
	{id: Global.MAX_SLOPE, label: 'Max stiffness', icon: 'mdi:angle-acute', min: 1, max: 70, step: 0.1, precision: 1, scale: PER_DEG, suffix: ' %/°', hint: 'Steepest spring the loop may render. Too high and the knob rings.'},
	{id: Global.DELAY_COMP, label: 'Delay comp.', icon: 'mdi:timer-outline', min: 0, max: 10, step: 0.1, precision: 1, scale: 1000, suffix: ' ms', hint: 'Loop delay compensated by automatic damping'},
	{id: Global.BRAKE_DERATE, label: 'Brake derate', icon: 'mdi:flash-alert-outline', min: 0, max: 10, step: 0.1, precision: 1, scale: 100, suffix: ' %·s/rad', hint: 'Power guard: torque that opposes the motion is cut by this much per rad/s, because braking a spinning motor spikes the supply current'},
	{id: Global.SUPPLY_RMS, label: 'Supply budget', icon: 'mdi:power-plug-outline', min: 0, max: 100, step: 1, precision: 0, scale: 100, suffix: '%', hint: 'Power guard: the motor current is held to this rms over about a second, so holding the knob against a strong torque does not brown out the USB supply. Detents and clicks are short and stay whole. 0 turns it off.'},
	{id: Global.PRESS_THRESHOLD, label: 'Press threshold', icon: 'mdi:arrow-collapse-down', min: 20, max: 300, step: 5, precision: 0, scale: 100, suffix: '%', hint: 'Press level that counts as a press. 100% = calibrated press.'},
	{id: Global.TILT_GAIN, label: 'Tilt sensitivity', icon: 'mdi:axis-arrow', min: 0.5, max: 8, step: 0.1, precision: 1, scale: 1, suffix: '×', hint: 'How lightly the knob tilts when pushed sideways. At 1 a full tilt takes as much force as a press, at 2.5 that much less'},
	{id: Global.STRAIN_TWIST, label: 'Twist reject', icon: 'mdi:rotate-3d-variant', min: 0, max: 500, step: 5, precision: 0, scale: 100, suffix: '%', hint: 'Twisting against the motor reads as a press. This much press per unit of torque is taken out (measured: 160%). 0 turns it off.'},
	{id: Global.LED_BRIGHTNESS, label: 'LED brightness', icon: 'mdi:brightness-6', min: 0, max: 100, step: 1, precision: 0, scale: 100, suffix: '%', hint: undefined},
]
// The rotor model: what the motor needs just to turn its own rotor and knob. In
// percent of full torque (after the torque limit), like the torque readouts.
const rotorFields = [
	{id: Global.ROTOR_INERTIA, label: 'Inertia', icon: 'mdi:weight', min: 0, max: 2, step: 0.001, precision: 3, scale: 100, suffix: ' %·s²/rad', hint: 'Torque to speed the rotor and knob up by 1 rad/s per second. A heavier knob cap needs more.'},
	{id: Global.ROTOR_DRAG, label: 'Drag', icon: 'mdi:hand-back-right-outline', min: 0, max: 30, step: 0.1, precision: 1, scale: 100, suffix: '%', hint: 'Torque that keeps the rotor just turning: its own friction. Free-wheel, turntable and the finger meter all cancel or subtract it.'},
	{id: Global.ROTOR_DRAG_SPEED, label: 'Drag per speed', icon: 'mdi:speedometer', min: 0, max: 3, step: 0.01, precision: 2, scale: 100, suffix: ' %·s/rad', hint: 'How much that torque grows per rad/s of speed (mostly the motor acting as a generator)'},
]
// Globals newer than the connected firmware are left out (it would refuse them).
const shownGlobals = computed(() => globalFields.filter(g => !info.value || g.id < info.value.globals.length))
const hasRotor = computed(() => (info.value?.globals.length ?? 0) > Global.ROTOR_DRAG_SPEED)
const rates = [30, 60, 100, 200, 400]
const autoText = computed(
	() =>
		({
			off: 'off',
			paused: 'off until you connect again',
			waiting: 'waiting for knob',
			connecting: 'connecting',
			connected: 'connected',
			released: 'released for flashing',
		})[autoState.value]
)

const firmware = computed(() => {
	const i = info.value
	return i ? `${hardwareName(i)}, firmware ${i.fwMajor}.${i.fwMinor}, protocol ${i.protocolVersion}` : 'No device information yet'
})
// The live state, not Info: Info read just after the knob boots still says "not calibrated".
const calibrated = computed(() => ((liveFlags.value | (info.value?.flags ?? 0)) & SF.CALIBRATED) !== 0)
const strainOk = computed(() => ((liveFlags.value | (info.value?.flags ?? 0)) & SF.STRAIN_OK) !== 0)

// Motor calibration spins the knob: ask twice.
const armed = ref(false)
let armTimer = 0
function onCalibrateMotor() {
	clearTimeout(armTimer)
	if (!armed.value) {
		armed.value = true
		armTimer = window.setTimeout(() => (armed.value = false), 6000)
		return
	}
	armed.value = false
	calibrate(Calibrate.MOTOR)
}
// Measuring the rotor spins the knob too: ask twice.
const rotorArmed = ref(false)
let rotorTimer = 0
function onMeasureRotor() {
	clearTimeout(rotorTimer)
	if (!rotorArmed.value) {
		rotorArmed.value = true
		rotorTimer = window.setTimeout(() => (rotorArmed.value = false), 6000)
		return
	}
	rotorArmed.value = false
	calibrate(Calibrate.ROTOR_MEASURE)
}
onBeforeUnmount(() => {
	clearTimeout(armTimer)
	clearTimeout(rotorTimer)
})
</script>

<template>
	<ParameterGrid class="DevicePane">
		<ParameterGroup name="device" label="Device" icon="mdi:chip">
			<Parameter label="Hardware" icon="mdi:information-outline">
				<InputString id="info" :model-value="firmware" disabled />
			</Parameter>
			<Parameter label="Status">
				<div class="lamps">
					<IconIndicator icon="mdi:engine-outline" inline :active="calibrated" />
					<span id="motor-status">{{ calibrated ? 'Motor calibrated' : 'Motor not calibrated' }}</span>
					<IconIndicator icon="mdi:scale-balance" inline :active="strainOk" />
					<span>{{ strainOk ? 'Strain gauge ok' : 'No strain gauge' }}</span>
				</div>
			</Parameter>
			<Parameter label="Auto-connect" icon="mdi:usb" hint="Connect by itself to a knob that was chosen before, and again after it drops. Disconnect stops it until you connect again.">
				<div class="lamps">
					<InputSwitch id="auto-connect" :model-value="autoConnect" @update:model-value="setAutoConnect($event)" />
					<span id="auto-state">{{ autoText }}</span>
				</div>
			</Parameter>
			<Parameter v-if="power" label="Supply" icon="mdi:power-plug-outline" hint="What the USB host says it can supply, read from the CC pin. It is a claim: the voltage may still sag">
				<InputString id="supply" :model-value="`${power.supply ? `${power.supply} A` : 'not told'} (CC ${power.cc.toFixed(2)} V)`" disabled />
			</Parameter>
			<Parameter v-if="power" label="Motor current" icon="mdi:current-dc" hint="What the motor draws from the 5 V, averaged over a quarter second">
				<InputNumber id="motor-current" :model-value="power.motor" :precision="2" suffix=" A" :min="0" :max="1" disabled />
			</Parameter>
			<Parameter label="Control loop" icon="mdi:sync">
				<InputNumber :model-value="info?.loopHz ?? 0" :precision="0" suffix=" Hz" :bar="false" disabled />
			</Parameter>
			<Parameter label="State stream" icon="mdi:waveform" hint="How often the knob reports its state (max 400 Hz)">
				<InputDropdown
					id="stream"
					:model-value="streamHz"
					:options="rates"
					suffix=" Hz"
					align="left"
					@update:model-value="setStream($event)"
				/>
			</Parameter>
		</ParameterGroup>

		<ParameterGroup name="globals" label="Limits and tuning" icon="mdi:tune">
			<Parameter v-for="g in shownGlobals" :key="g.id" :label="g.label" :icon="g.icon" :hint="g.hint">
				<InputNumber
					:data-global="g.id"
					:model-value="shown(globals[g.id], g.scale, g.step)"
					:min="g.min"
					:max="g.max"
					:step="g.step"
					:precision="g.precision"
					:suffix="g.suffix"
					clamp-min
					clamp-max
					@update:model-value="setGlobal(g.id, $event, g.scale, g.step)"
				/>
			</Parameter>
			<Parameter label="Idle correction" icon="mdi:sleep" hint="At rest, slide the landscape under the knob so the motor does not push against friction">
				<InputSwitch
					:data-global="Global.IDLE_CORRECTION"
					:model-value="globals[Global.IDLE_CORRECTION] > 0"
					@update:model-value="setGlobal(Global.IDLE_CORRECTION, $event ? 1 : 0, 1, 1)"
				/>
			</Parameter>
		</ParameterGroup>

		<ParameterGroup name="rotor" label="Rotor" icon="mdi:rotate-3d-variant">
			<Parameter v-for="g in rotorFields" :key="g.id" :label="g.label" :icon="g.icon" :hint="g.hint">
				<InputNumber
					:data-global="g.id"
					:model-value="shown(globals[g.id], g.scale, g.step)"
					:min="g.min"
					:max="g.max"
					:step="g.step"
					:precision="g.precision"
					:suffix="g.suffix"
					:bar="false"
					:disabled="!hasRotor"
					clamp-min
					clamp-max
					@update:model-value="setGlobal(g.id, $event, g.scale, g.step)"
				/>
			</Parameter>
			<Parameter label="Measure" hint="For a knob with another motor or cap. The knob spins by itself for about 10 seconds: take your hand off. The result is stored on the knob.">
				<InputGroup>
					<InputButton
						id="rotor-measure"
						icon="mdi:rotate-right"
						:label="rotorArmed ? 'Click again: the knob will spin' : 'Measure rotor'"
						:subtle="!rotorArmed"
						:blink="rotorArmed"
						:disabled="!hasRotor"
						@click="onMeasureRotor"
					/>
					<InputButton
						id="rotor-store"
						icon="mdi:content-save-outline"
						label="Store"
						subtle
						:disabled="!hasRotor"
						v-tooltip="'Keep the three values above on the knob, so they survive a power cycle'"
						@click="calibrate(Calibrate.ROTOR_STORE)"
					/>
				</InputGroup>
			</Parameter>
			<li v-if="!hasRotor && info" class="wide note">This firmware has no rotor model (protocol 6 and later).</li>
		</ParameterGroup>

		<ParameterGroup name="leds" label="LEDs and haptics" icon="mdi:led-on">
			<Parameter label="LEDs" icon="mdi:palette-outline" hint="The LEDs take the color of the feel (Look)">
				<InputButton icon="mdi:led-off" label="Off" tooltip="LEDs off until the next profile" subtle @click="ledsOff" />
			</Parameter>
			<Parameter label="Pulse" icon="mdi:cursor-default-click-outline">
				<InputButton id="click" icon="mdi:vibrate" label="Test click" tooltip="A 60%, 6 ms pulse (key T)" subtle @click="testClick" />
			</Parameter>
		</ParameterGroup>

		<ParameterGroup name="calibration" label="Calibration" icon="mdi:wrench-outline">
			<Parameter label="Motor" hint="Spins the knob for about 30 seconds. Do not touch it.">
				<InputButton
					id="cal-motor"
					icon="mdi:rotate-3d-variant"
					:label="armed ? 'Click again to start' : 'Calibrate motor'"
					:subtle="!armed"
					:blink="armed"
					@click="onCalibrateMotor"
				/>
				<InputButton
					id="diagnose"
					icon="mdi:stethoscope"
					label="Diagnose motor"
					subtle
					v-tooltip="'Runs a motor check; the knob moves by itself and the results appear in the Log tab'"
					@click="calibrate(Calibrate.MOTOR_DIAGNOSE)"
				/>
			</Parameter>
			<Parameter label="Strain" hint="Tare with hands off, then set the pressed level while holding the knob down">
				<InputGroup>
					<InputButton id="cal-tare" icon="mdi:scale-balance" label="Tare" subtle @click="calibrate(Calibrate.STRAIN_TARE)" />
					<InputButton id="cal-pressed" icon="mdi:gesture-tap-hold" label="Set pressed" subtle @click="calibrate(Calibrate.STRAIN_PRESSED)" />
				</InputGroup>
			</Parameter>
		</ParameterGroup>
	</ParameterGrid>
</template>

<style scoped>
.DevicePane {
	padding: var(--tq-pane-padding);
}
.lamps {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--tq-gap-related);
	min-height: var(--tq-input-height);
	color: var(--tq-color-text-mute);
}
.wide {
	grid-column: 1 / -1;
}
.note {
	color: var(--tq-color-text-mute);
	line-height: 1.4;
}
.lamps span {
	margin-right: var(--tq-gap-control);
}
</style>
