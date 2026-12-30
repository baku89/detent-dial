// Demo state: the device connection, the composer and what is on the knob now.
// Copyright 2026 Baku Hashimoto. MIT.

import {computed, reactive, ref, shallowRef, watch} from 'vue'

import {
	AutoConnect,
	Calibrate,
	DetentDial,
	Engine,
	Global,
	PROTOCOL_VERSION,
	colorHex,
	parseColor,
	PF,
	SF,
	SIMULATOR_HARDWARE,
	SimulatorTransport,
	hidPorts,
	KNOB_SERIAL_FILTER,
	pickPort,
	WebHidTransport,
	usbPorts,
	type UsbPort,
	WebUsbTransport,
	type HidPort,
	type SerialLike,
	WebSerialTransport,
	normalizeSpeedBezier,
	shapeValues,
	toWire,
	type AutoConnectState,
	type CurvePoint,
	type Info,
	type PortId,
	type Profile,
	type RGB,
	type ShapeName,
	type Power,
	type State,
	type WireProfile,
} from '../lib'
import {
	autoOffsetDeg,
	build,
	copyCurve,
	DEFAULT_SPEED_CURVE,
	feelOf,
	fromPreset,
	colorFromKnob,
	DEFAULT_COLOR,
	ledOf,
	visibleColor,
	presets,
	type HostPattern,
	shapeSamples,
	spanCurves,
	typeDefaults,
	typeLabels,
	typePress,
	type Built,
	type Composer,
	type FeelKey,
	type ParamType,
	type Preset,
} from './composer'
import {Trace} from './draw'
import {clickStyles, parsePressClick, pressClickFields, type ClickShape, type ClickStyle} from './pressClick'
import {Playback} from './playback'
import {centerActs, pressTarget, restAngles, SidePress, type PressWays, type Side} from './pressWays'
import {isToy, toys, type Toy, type ToyIO} from './toys'
import {HapticSound} from './hapticSound'
import {pickLink} from './link'
import {ToyAudio} from './toySound'
import {amend, freeze, initRecorder, LOG_SERVER, recordEvent, recordState, resetSamples, serverUp, type Context} from './recorder'
import {mark} from './watchdog'

export const dial = new DetentDial({streamHz: 200})
export const sim = shallowRef<SimulatorTransport | null>(null)
export const connected = ref(false)
export const connecting = ref(false)
export const transportName = ref('')
export const isReal = computed(() => connected.value && !sim.value)

export const composer = reactive<Composer>(fromPreset(presets[0]))
export const activePreset = ref<string | null>(presets[0].name)
export const built = shallowRef<Built>(build(composer, true, true))
export const wire = shallowRef<WireProfile | null>(null)
export const limitNote = ref('')

export const info = shallowRef<Info | null>(null)
/** Flags of the latest state. Info is only read now and then, so it can be stale. */
export const liveFlags = ref(0)
/** What the knob measures of its supply, null where it does not. */
export const power = shallowRef<Power | null>(null)
export const globals = reactive<number[]>(new Array(Global.COUNT).fill(0))
export const streamHz = ref(200)
/** The LED color is the body color of the feel (see setLedColor). */
export const ledColor = computed(() => composer.color)
const COLOR_KEY = 'detent-dial.color'
{
	const saved = parseColor(localStorage.getItem(COLOR_KEY))
	// Left dark by the Color feel, the LED would seem broken from then on.
	if (saved) composer.color = visibleColor(colorHex(saved), composer.color)
}
watch(ledColor, c => localStorage.setItem(COLOR_KEY, c))
export const leds = shallowRef<RGB[]>([])
export const logLines = ref<string[]>([])

/** Local copy of the profile, for drawing only. */
export const plot = new Engine()
export const trace = new Trace()

export type NoticeKind = 'info' | 'success' | 'warning' | 'error'
/** Short message shown in a balloon under the title bar. */
export const notice = shallowRef<{text: string; kind: NoticeKind; id: number} | null>(null)
let noticeTimer = 0
let noticeId = 0
export function notify(text: string, kind: NoticeKind = 'info') {
	notice.value = {text, kind, id: ++noticeId}
	clearTimeout(noticeTimer)
	noticeTimer = window.setTimeout(() => (notice.value = null), kind === 'error' ? 7000 : 3500)
	log(text)
}

/** Round trip of the last acknowledged profile, and a lamp that blinks on each ack. */
export const lastAckMs = ref<number | null>(null)
export const ackLamp = ref(false)
let ackTimer = 0
/** SF_RUNAWAY from the device: the oscillation guard is cutting the gains. */
export const guardActive = ref(false)

export function log(msg: string) {
	const t = new Date().toLocaleTimeString([], {hour12: false})
	const lines = logLines.value.concat(`${t}  ${msg}`)
	logLines.value = lines.slice(-200)
}

// ---------------------------------------------------------------- press click

const PRESS_KEY = 'detent-dial.pressClick'
/** How a press clicks: it stays when another feel is chosen, and across reloads. */
export const pressClick = reactive(parsePressClick(localStorage.getItem(PRESS_KEY)))

function pressClickChanged() {
	localStorage.setItem(PRESS_KEY, JSON.stringify(pressClick))
	if (!toy.value) return apply(false)
	if (toy.value.ownPressClick) return
	// A toy plays its own profile: send that one again with the new click.
	toyChain = toyChain.then(async () => {
		const w = wire.value
		if (!w) return
		const {pressOneSided, ...click} = centerClick()
		const flags = pressOneSided ? w.flags | PF.PRESS_ONE_SIDED : w.flags & ~PF.PRESS_ONE_SIDED
		const next = {...w, ...click, flags, initialAngle: NaN}
		if (dial.connected) await dial.setProfile(next).catch(() => {})
		wire.value = next
	})
}
export function setPressClickStyle(style: ClickStyle) {
	if (style === pressClick.style || !clickStyles[style]) return
	Object.assign(pressClick, clickStyles[style].shape, {style})
	pressClickChanged()
}
export function setPressClickShape(change: Partial<ClickShape>) {
	const now = pressClick as unknown as Record<string, unknown>
	const same = (v: unknown, w: unknown) => (typeof v === 'number' ? Math.abs(v - (w as number)) < 1e-9 : v === w)
	if (Object.entries(change).every(([k, v]) => same(v, now[k]))) return
	Object.assign(pressClick, change, {style: 'custom'})
	pressClickChanged()
}

const restsOf = (p: Profile) => (toy.value ? [] : restAngles(p, composer.type === 'span' ? spanCurves[String(composer.opts.curve)]?.wells : []))
/** The click the knob plays by itself, on time, for a press in the middle: only where that press does something. */
const centerClick = (p?: Profile) => pressClickFields(pressClick, centerActs(p ? restsOf(p) : [], composer.press))
/** Where this feel can be pressed. */
export function setPressWays(w: PressWays) {
	if (w === composer.press) return
	composer.press = w
	activePreset.value = null
	if (toy.value) pressClickChanged()
	else apply(false)
}
/** The side that is held down now. */
export const side = ref<Side | null>(null)
const sidePress = new SidePress()
let lastPresses: number | null = null
/** The timecode feel plays and pauses by a press. */
export const playback = new Playback()
let sideClicked = false
/** A step on its way to the knob: until its profile is the one in the states, the angle there is the old one. */
let stepping: {id: number; angle: number; until: number} | null = null

/** Steps the value through the options of the feel. The knob does not turn: its angle is given a new number. */
function step(way: Side | 'center', s: State): boolean {
	const b = built.value
	if (!b || applying || !wire.value) return false
	const angle = pressTarget(restsOf(b.binding.profile), stepping?.angle ?? s.angle, way, composer.press)
	if (angle === null) return false
	const w = {...wire.value, initialAngle: angle, profileId: (profileId = (profileId + 1) & 0xff)}
	stepping = {id: w.profileId, angle, until: performance.now() + 500}
	recordEvent('step', {way, angle})
	dial.setProfile(w).then(
		() => (wire.value = w),
		() => (stepping = null)
	)
	return true
}

/** Presses of the feel. The knob clicks by itself for the middle; for the sides the page asks for the same click. */
function watchPresses(s: State) {
	const now = performance.now()
	if (stepping && (s.profileId === stepping.id || now > stepping.until)) stepping = null
	const pressed = lastPresses !== null && s.pressCount !== lastPresses
	lastPresses = s.pressCount
	// A feel of the page does what it does with presses itself, and does not know the sides.
	if (pressed && !toy.value) step('center', s)
	playback.watch(s.velocity, now)
	if (pressed && composer.view === 'film') playback.press(now)
	if (!sidePress.update(s, toy.value ? 'off' : composer.press, now)) return
	side.value = sidePress.side
	recordEvent('side', {side: sidePress.side})
	const down = sidePress.side
	// No click at the end of the options: nothing happened. A feel without options only clicks.
	const rests = built.value ? restsOf(built.value.binding.profile) : []
	if (down) sideClicked = step(down, s) || rests.length < 2
	if (!sideClicked) return
	const [amp, ms] = down ? [pressClick.press, pressClick.pressMs] : [pressClick.release, pressClick.releaseMs]
	if (amp > 0) dial.pulse(amp, ms, pressClick.oneSided).catch(() => {})
}

/** The click on turning belongs to the feel. Switched off and on again, it takes the strength it had. */
let turnClick = 0.25
export function setTurnClickOn(on: boolean) {
	if (on === composer.feel.clickAmp > 0) return
	if (!on) turnClick = composer.feel.clickAmp
	setFeel('clickAmp', on ? turnClick : 0)
}

// ---------------------------------------------------------------- profile

let profileId = 0
let applyTimer = 0
let applying = false
let applyAgain: boolean | null = null

/** Rebuild the binding and send the profile. `initial` also sets the value. */
export function apply(initial: boolean) {
	clearTimeout(applyTimer)
	if (initial) return void send(true)
	applyTimer = window.setTimeout(() => send(false), 50)
}

async function send(initial: boolean) {
	if (applying) {
		applyAgain = applyAgain || initial
		return
	}
	applying = true
	try {
		const b = build(composer, true, initial)
		const p = {...b.binding.profile, ...centerClick(b.binding.profile), profileId: (profileId = (profileId + 1) & 0xff)}
		if (!initial) p.initialAngle = NaN // keep the knob where it is while tweaking
		const w = toWire(p)
		if (dial.connected) {
			const t0 = performance.now()
			await dial.setProfile(w)
			lastAckMs.value = performance.now() - t0
			recordEvent('profile', {feel: feelName.value, ackMs: Math.round(lastAckMs.value), profile: wireJson(w)})
			ackLamp.value = true
			clearTimeout(ackTimer)
			ackTimer = window.setTimeout(() => (ackLamp.value = false), 250)
		}
		built.value = b
		wire.value = w
		showColor(p.color)
		plot.setProfile({...w, initialAngle: 0}, 0)
		updateLimitNote()
		if (initial) {
			playback.reset()
			startToy()
		}
		if (dial.connected) persistSoon()
	} catch (e) {
		recordEvent('profile-error', {feel: feelName.value, error: (e as Error).message})
		notify(`Profile not applied: ${(e as Error).message}`, 'error')
	} finally {
		applying = false
		if (applyAgain !== null) {
			const again = applyAgain
			applyAgain = null
			void send(again)
		}
	}
}

// Feels driven by the page (toys.ts): the page watches the state and answers with
// profiles, pulses and sounds. The composer's profile is only what the toy starts from.
export const toy = shallowRef<Toy | null>(null)
export const toyAudio = new ToyAudio()
// On the simulator the motor's torque is played as sound (hapticSound.ts), so the
// feel can be heard on a screen; a real knob is felt and stays silent.
export const hapticSound = new HapticSound()
const MUTE_KEY = 'detent-dial.mute'
/** The page's sounds off (the simulated motor and the page-driven feels; kept across reloads). */
export const toyMuted = ref(localStorage.getItem(MUTE_KEY) === '1')
toyAudio.setMuted(toyMuted.value)
hapticSound.setEnabled(!toyMuted.value)
export function setToyMuted(on: boolean) {
	toyMuted.value = on
	localStorage.setItem(MUTE_KEY, on ? '1' : '0')
	toyAudio.setMuted(on)
	hapticSound.setEnabled(!on)
	if (!on) {
		// From the click: browsers need a gesture.
		toyAudio.start()
		void hapticSound.start()
	}
}
// Audio may only start from a gesture: the first press or key on the page starts it. A touch
// counts as one when it ends, a mouse button when it goes down.
for (const type of ['pointerdown', 'pointerup', 'keydown'] as const)
	window.addEventListener(
		type,
		() => {
			if (toyMuted.value) return
			toyAudio.start()
			void hapticSound.start()
		},
		{capture: true}
	)
watch(sim, s => hapticSound.follow(s), {immediate: true})
watch(
	wire,
	w => {
		const texture = !!w && (w.flags & PF.TEXTURE) !== 0
		hapticSound.setFeel(w && w.period > 0 && !texture ? w.strength : 0, texture)
	},
	{immediate: true}
)
// Profiles and triggers go out in the order the toy gave them: the triggers are
// placed in the frame of the profile before them. Force and pulses go at once.
let toyChain: Promise<unknown> = Promise.resolve()
const toyIO: ToyIO = {
	setProfile(p: Profile) {
		toyChain = toyChain.then(async () => {
			try {
				// A toy keeps the body color of the feel unless it says its own.
				const w = toWire({...p, ...(toy.value?.ownPressClick ? {} : centerClick()), color: p.color ?? ledOf(composer.color), profileId: (profileId = (profileId + 1) & 0xff)})
				if (dial.connected) await dial.setProfile(w)
				recordEvent('profile', {feel: feelName.value, by: 'page', profile: wireJson(w)})
				wire.value = w
				plot.setProfile({...w, initialAngle: 0}, 0)
				updateLimitNote()
			} catch (e) {
				recordEvent('profile-error', {feel: feelName.value, error: (e as Error).message})
			}
		})
	},
	setTriggers(list) {
		toyChain = toyChain.then(() => (connected.value ? dial.setTriggers(list).catch(() => {}) : undefined))
	},
	pulse(amp, ms, oneSided) {
		if (connected.value) dial.pulse(amp, ms, oneSided).catch(() => {})
	},
	setForce(torque, holdMs) {
		if (connected.value) dial.setForce(torque, holdMs).catch(() => {})
	},
	color: () => composer.color,
	setColor(hex) {
		composer.color = hex
		// After the profile on its way: that one brings the color it was made with.
		toyChain = toyChain.then(() => {
			leds.value = new Array(dial.info?.numLeds || 8).fill(ledOf(hex))
			return connected.value ? dial.setLeds(leds.value).catch(() => {}) : undefined
		})
	},
	sound: s => toyAudio.play(s),
	now: () => performance.now(),
	random: Math.random,
}
function startToy() {
	toyAudio.quiet()
	const id = composer.host
	// Triggers and the force outlive a profile: take them off the knob for an ordinary feel.
	if (toy.value && !isToy(id)) {
		toyIO.setTriggers([])
		toyIO.setForce(0)
	}
	toy.value = isToy(id) ? toys[id](toyIO) : null
	toy.value?.start()
}

function updateLimitNote() {
	const w = wire.value
	if (!w || !(w.strength > 0) || w.table.length < 2) return void (limitNote.value = '')
	const ratio = plot.effectiveGain((w.minAngle + w.maxAngle) / 2) / w.strength
	limitNote.value =
		ratio < 0.98
			? `Stiffness cap: detents at ${(ratio * 100).toFixed(0)}% of the set strength. Raise "Max stiffness".`
			: ''
}

// ---------------------------------------------------------------- composer edits

/** Feel of the current parameter type before any tweak: the right-click "Reset to Default" value. */
export const feelDefaults = computed(() => feelOf(build({...composer, feel: {} as Composer['feel']}, false, true).binding.profile))

/** Give the angle back its starting value (the knob itself does not move). */
export function recenter() {
	apply(true)
}

export function nudge(delta: number) {
	sim.value?.nudge(delta)
}

export function selectPreset(p: Preset) {
	// The color is the user's, not the feel's: it stays.
	Object.assign(composer, fromPreset(p), {color: p.color ?? (p.host === 'color' ? composer.color : visibleColor(composer.color, DEFAULT_COLOR))})
	activePreset.value = p.name
	if (isToy(p.host)) toyAudio.start() // from the click or key: browsers need a gesture
	apply(true)
}

// Inputs may emit a value equal to the current one (on mount, after rounding to
// their step); those are not edits and must not deselect the preset.
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

/** Value shown by a number input: scaled to display units and rounded to its step. */
export function shown(value: number, scale: number, step: number) {
	return Math.round((value * scale) / step) * step
}

export function setType(type: ParamType) {
	if (type === composer.type) return
	composer.type = type
	composer.view = null
	composer.host = null
	composer.finger = null
	composer.press = typePress[type] ?? 'off'
	const follow = composer.markOffset === autoOffsetDeg(composer)
	composer.opts = {...typeDefaults[type]}
	composer.feel = feelOf(build(composer, false, true).binding.profile)
	if (follow) composer.markOffset = autoOffsetDeg(composer)
	activePreset.value = null
	apply(true)
}

export function setOpt(key: string, value: number | string | boolean) {
	const cur = composer.opts[key]
	if (cur === value || (typeof cur === 'number' && typeof value === 'number' && same(cur, value))) return
	// The scale keeps following the range (a wider sweep stays centered), unless it was turned by hand.
	const follow = composer.markOffset === autoOffsetDeg(composer)
	composer.opts[key] = value
	if (follow) composer.markOffset = autoOffsetDeg(composer)
	activePreset.value = null
	apply(false)
}

/** `display` is in the slider's units (value * scale, on the step grid). */
export function setFeel(key: FeelKey, display: number, scale = 1, step = 1e-9) {
	if (same(display, shown(composer.feel[key], scale, step))) return
	const value = display / scale
	composer.feel[key] = value
	activePreset.value = null
	apply(false)
}

/**
 * Move a point of the speed curve (0, 3: anchors, which carry their handle along;
 * 1, 2: handles) to [rad/s, gain]. The first edit turns the curve on.
 */
export function setSpeedCurvePoint(i: number, to: CurvePoint) {
	const b = copyCurve(composer.speedCurve ?? DEFAULT_SPEED_CURVE)
	if (i === 0 || i === 3) {
		const h = i === 0 ? 1 : 2
		b[h] = [b[h][0] + to[0] - b[i][0], b[h][1] + to[1] - b[i][1]]
	}
	b[i] = to
	composer.speedCurve = normalizeSpeedBezier(b)
	activePreset.value = null
	apply(false)
}

/** Speed curve off: Fade speed applies again. */
export function clearSpeedCurve() {
	composer.speedCurve = null
	activePreset.value = null
	apply(false)
}

// Feels driven by the page: pulses sent on a timer with dial.pulse().
// [time ms, amplitude, length ms] within a repeating period.
type Beat = [number, number, number]
const MORSE_UNIT = 120
function morse(code: string): {period: number; beats: Beat[]} {
	const beats: Beat[] = []
	let t = 0
	for (const ch of code) {
		if (ch === ' ') t += 2 * MORSE_UNIT
		else {
			beats.push([t, 0.35, ch === '-' ? 60 : 8])
			t += (ch === '-' ? 4 : 2) * MORSE_UNIT
		}
	}
	return {period: t + 6 * MORSE_UNIT, beats}
}
const hostPatterns: Partial<Record<HostPattern, {period: number; beats: Beat[]}>> = {
	metronome: {period: 2000, beats: [[0, 0.7, 25], [500, 0.45, 20], [1000, 0.45, 20], [1500, 0.45, 20]]},
	heartbeat: {period: 1000, beats: [[0, 0.45, 40], [190, 0.3, 30]]},
	morse: morse('... --- ...'),
}
let hostTimer = 0
watch(
	() => composer.host,
	host => {
		clearInterval(hostTimer)
		if (!host || isToy(host)) return
		const {period, beats} = hostPatterns[host]!
		const start = performance.now()
		let last = -1
		hostTimer = window.setInterval(() => {
			const t = (performance.now() - start) % period
			for (const [at, amp, ms] of beats) {
				// Fire the beats whose time was passed since the last tick (also across the wrap).
				const passed = last <= t ? at > last && at <= t : at > last || at <= t
				if (passed && connected.value) {
					recordEvent('pulse', {amp, ms, by: host})
					dial.pulse(amp, ms).catch(() => {})
				}
			}
			last = t
		}, 10)
	},
	{immediate: true}
)

export function setShape(name: ShapeName) {
	if (name === composer.shape) return
	composer.shape = name
	composer.shapeOpts = shapeValues(name)
	composer.samples = shapeSamples(name)
	activePreset.value = null
	apply(false)
}

/** A coefficient of the current shape (e.g. the grain of `rough`). */
export function setShapeOpt(key: string, value: number) {
	if (composer.shape === 'custom' || composer.shapeOpts[key] === value) return
	composer.shapeOpts = shapeValues(composer.shape, {...composer.shapeOpts, [key]: value})
	composer.samples = shapeSamples(composer.shape, composer.shapeOpts)
	activePreset.value = null
	apply(false)
}

/** Called by the freehand editor after it changed composer.samples in place. */
export function shapeEdited() {
	composer.shape = 'custom'
	activePreset.value = null
	apply(false)
}

// ---------------------------------------------------------------- device

const globalTimers = new Map<number, number>()

// The feel is kept on the knob (dial.persist) once the composer has been left alone
// for a while: not every step of a drag, and never a profile a toy plays.
const PERSIST_DELAY_MS = 3000
let persistTimer = 0
function persistSoon() {
	clearTimeout(persistTimer)
	persistTimer = window.setTimeout(() => {
		if (!dial.connected || toy.value || (dial.info?.protocolVersion ?? 0) < 8) return
		dial.persist().then(
			() => recordEvent('persist', {feel: feelName.value}),
			e => recordEvent('persist-error', {error: (e as Error).message})
		)
	}, PERSIST_DELAY_MS)
}

export function setGlobal(id: number, value: number, scale = 1, step = 1e-9) {
	if (same(value, shown(globals[id], scale, step))) return
	value /= scale
	globals[id] = value
	plot.setGlobal(id, value)
	updateLimitNote()
	clearTimeout(globalTimers.get(id))
	globalTimers.set(
		id,
		window.setTimeout(() => {
			recordEvent('global', {id, value})
			dial.setGlobal(id, value).then(persistSoon, e => {
				recordEvent('global-error', {id, error: (e as Error).message})
				notify(`Global not set: ${(e as Error).message}`, 'error')
			})
		}, 60)
	)
}

export function setStream(hz: number) {
	streamHz.value = hz
	dial.setStream(hz).catch(() => {})
}

/**
 * Body color of the feel: the knob on the page and the LEDs. It travels in the
 * profile (protocol 8), so the knob keeps it after power off; older firmware gets
 * it as a plain LED command.
 */
export function setLedColor(hex: string) {
	if (!parseColor(hex)) return
	composer.color = hex
	showColor(ledOf(hex))
	apply(false)
}

/** The LEDs on the page, and on firmware that does not take the color from the profile. */
function showColor(color: RGB | string | null) {
	const c = parseColor(color)
	if (!c) return
	leds.value = new Array(dial.info?.numLeds || 8).fill(c)
	if ((dial.info?.protocolVersion ?? PROTOCOL_VERSION) < 8) dial.setLeds(leds.value).catch(() => {})
}

/** LEDs off until the next profile brings the body color back. */
export function ledsOff() {
	leds.value = new Array(dial.info?.numLeds || 8).fill([0, 0, 0])
	dial.setLeds(leds.value).catch(() => {})
}

export function calibrate(what: number) {
	notify(
		what === Calibrate.MOTOR
			? 'Motor calibration started. Do not touch the knob.'
			: what === Calibrate.MOTOR_DIAGNOSE
				? 'Motor diagnosis started. Do not touch the knob. Results appear in the Log tab.'
				: what === Calibrate.ROTOR_MEASURE
					? 'Measuring the rotor: the knob spins by itself for about 10 s. Do not touch it. The values are stored on the knob.'
					: what === Calibrate.ROTOR_STORE
						? 'Rotor values stored on the knob'
						: what === Calibrate.STRAIN_TARE
							? 'Strain tare: keep hands off'
							: 'Strain pressed level: hold the knob down'
	)
	recordEvent('calibrate', {what})
	dial.calibrate(what).catch(e => notify((e as Error).message, 'error'))
	// The measurement changes the rotor globals on the device: read them back.
	if (what === Calibrate.ROTOR_MEASURE)
		for (const ms of [1500, 12000, 16000]) window.setTimeout(() => dial.getInfo().catch(() => {}), ms)
}

export function testClick() {
	recordEvent('pulse', {amp: 0.6, ms: 6, by: 'test click'})
	dial.pulse(0.6, 6).catch(() => {})
}

export function hardwareName(i: Info) {
	if (i.hardware === SIMULATOR_HARDWARE) return 'Simulator'
	return i.hardware === 0 ? 'SmartKnob view_base' : i.hardware === 1 ? 'Detent Dial' : `Hardware ${i.hardware}`
}

function takeInfo(i: Info | null) {
	info.value = i
	if (!i) return
	i.globals.forEach((v, k) => {
		if (k < Global.COUNT) {
			globals[k] = v
			plot.setGlobal(k, v)
		}
	})
	updateLimitNote()
}

// ---------------------------------------------------------------- connection

let switching = false

async function afterConnect() {
	connected.value = dial.connected
	transportName.value = dial.transport?.name ?? ''
	takeInfo(dial.info)
	recordEvent('connect', {transport: transportName.value, simulated: !!sim.value, info: dial.info})
	finishBootLog()
	const v = dial.info?.protocolVersion ?? PROTOCOL_VERSION
	if (v < PROTOCOL_VERSION)
		notify(`The firmware is older than this page (protocol ${v}, page ${PROTOCOL_VERSION}). Reflash it: some feels (free-wheel scrolling, and before protocol 3 speed fade and buzz) are missing.`, 'error')
	else if (v > PROTOCOL_VERSION)
		notify(`The firmware is newer than this page (protocol ${v}, page ${PROTOCOL_VERSION}). Reload or rebuild the page; profiles may be rejected.`, 'error')
	// The knob keeps its color: the page takes it over, whatever this browser had last.
	if (dial.color) composer.color = colorFromKnob(dial.color, composer.color)
	showColor(ledOf(composer.color))
	await send(true)
}

export async function useSimulator() {
	const s = new SimulatorTransport()
	sim.value = s
	await dial.connect(s)
	await afterConnect()
}

const link = pickLink(
	{hid: WebHidTransport.supported, usb: WebUsbTransport.supported, serial: WebSerialTransport.supported},
	/Android/.test(navigator.userAgent),
	new URLSearchParams(location.search).get('link')
)
export const knobSupported = link !== null

type KnobPort = HidPort | UsbPort | SerialPort
type KnobTransport = WebHidTransport | WebUsbTransport | WebSerialTransport
const serialPorts: SerialLike<SerialPort> = {
	getPorts: async () => (await navigator.serial.getPorts()).filter(p => p.getInfo().usbVendorId === KNOB_SERIAL_FILTER.usbVendorId),
	addEventListener: (type, listener) => navigator.serial.addEventListener(type, listener),
	removeEventListener: (type, listener) => navigator.serial.removeEventListener(type, listener),
}
const knobPorts: SerialLike<KnobPort> = {hid: hidPorts, usb: usbPorts, serial: serialPorts}[link ?? 'hid']
/** A link over a granted port, or one that shows the chooser when it opens. */
function linkTo(port?: KnobPort | null): KnobTransport {
	if (port && 'usb' in port) return new WebUsbTransport({device: port.usb})
	if (port && 'device' in port) return new WebHidTransport({device: port.device})
	if (link === 'usb') return new WebUsbTransport()
	if (link === 'serial') return new WebSerialTransport({port: port ?? undefined, filters: [KNOB_SERIAL_FILTER]})
	return new WebHidTransport()
}

const PORT_KEY = 'detent-dial.hid'
const AUTO_KEY = 'detent-dial.autoconnect'
/** USB ids of the knob used last time: auto-connect prefers that port. */
function lastPort(): PortId | null {
	try {
		return JSON.parse(localStorage.getItem(PORT_KEY) ?? 'null')
	} catch {
		return null
	}
}

/**
 * Open a real knob on `t`. Quiet (auto-connect): the port is opened before the
 * simulator is given up, so a port that is busy or gone changes nothing on screen.
 */
async function connectReal(t: KnobTransport, quiet: boolean): Promise<boolean> {
	if (connecting.value) return false
	connecting.value = true
	try {
		if (quiet) await t.open()
		switching = true
		// connect() closes the simulator, opens the port (chooser if needed), then waits
		// for the ESP32 to boot (the motor needs about 2.5 s).
		sim.value = null
		if (!quiet) notify('Connecting. The knob may need a few seconds.')
		await dial.connect(t)
		const id = t.portInfo
		if (id?.usbVendorId !== undefined)
			localStorage.setItem(PORT_KEY, JSON.stringify({usbVendorId: id.usbVendorId, usbProductId: id.usbProductId}))
		notify(`Connected: ${t.name}`, 'success')
		await afterConnect()
		return true
	} catch (e) {
		if (!quiet) notify(`Connection failed: ${(e as Error).message}`, 'error')
		await t.close().catch(() => {})
		if (switching) {
			if (dial.connected) await dial.disconnect().catch(() => {})
			await useSimulator()
		}
		return false
	} finally {
		switching = false
		connecting.value = false
	}
}

/** Auto-connect toggle (Device tab), kept across reloads. Default on. */
export const autoConnect = ref(localStorage.getItem(AUTO_KEY) !== '0')
export const autoState = ref<AutoConnectState>('off')
/** Until when the log server asked to keep the port free (ms), 0 = not. */
export const releasedUntil = ref(0)

const auto = knobSupported
	? new AutoConnect<KnobPort>({
			serial: knobPorts,
			enabled: autoConnect.value,
			preferred: lastPort,
			open: async port => {
				if (!(await connectReal(linkTo(port), true))) throw new Error('failed')
			},
			close: async () => {
				if (isReal.value) await dial.disconnect()
			},
			onState: s => (autoState.value = s),
		})
	: null

export function setAutoConnect(on: boolean) {
	autoConnect.value = on
	localStorage.setItem(AUTO_KEY, on ? '1' : '0')
	auto?.setEnabled(on)
}

/** Call once the simulator is up: connects to a knob that was granted before. */
export function startAutoConnect() {
	auto?.start()
	window.setInterval(() => void pollPort(), 1000)
}

// Flashing restarts the knob. The log server says
// when to let go (POST /port/release) and when to come back (POST /port/resume).
let polling = false
async function pollPort() {
	if (polling) return
	// Not reachable: no polling beyond the recorder's own check every 10 s.
	if (serverUp.value) {
		polling = true
		try {
			const r = await (await fetch(`${LOG_SERVER}/port`)).json()
			releasedUntil.value = r.release ? Date.parse(r.until) || Date.now() + 2000 : 0
		} catch {
			serverUp.value = false // an asked-for release still runs until its time
		} finally {
			polling = false
		}
	}
	const release = Date.now() < releasedUntil.value
	if (release !== (autoState.value === 'released')) {
		if (release) notify('Knob released for flashing.', 'warning')
		await auto?.setReleased(release)
	}
}

/** Disconnect by hand: lets go of the knob and stops auto-connect until the next Connect. */
export async function disconnectKnob() {
	if (!isReal.value) return
	auto?.pause()
	await dial.disconnect() // the simulator takes over
}

/**
 * Connect the real knob, or disconnect it when it is connected. A knob granted
 * earlier is reused without the chooser; `choose` forces the chooser.
 * (Must be called from a click or a key: it may open the port chooser.)
 */
export async function connectKnob(choose = false) {
	if (isReal.value) return disconnectKnob()
	if (connecting.value) return
	if (!knobSupported) {
		notify('This browser cannot talk to the knob. Use Chrome or Edge.', 'error')
		return
	}
	if (Date.now() < releasedUntil.value) {
		notify('The knob is released for flashing. Resume it first: curl -X POST localhost:4180/port/resume', 'warning')
		return
	}
	const granted = choose ? null : pickPort(await knobPorts.getPorts(), lastPort())
	const t = linkTo(granted)
	if (await connectReal(t, false)) auto?.adopt()
}

dial.on('disconnect', d => {
	const lost = d.reason === 'lost'
	recordEvent('disconnect', {reason: lost ? 'lost' : 'user', error: d.error, transport: transportName.value})
	if (lost) {
		// Nobody asked for this: the device reset, browned out or was unplugged.
		const simulated = !!sim.value
		const s = freeze('disconnect', context(), {disconnect: {reason: 'port lost', error: d.error}})
		awaitingBootLog = {id: s.id, simulated}
	}
	connected.value = false
	if (switching) return // closing one transport on the way to another
	if (lost) {
		const real = !sim.value
		void sim.value?.close().catch(() => {})
		notify(`The device dropped off${d.error ? ` (${d.error})` : ''}. An incident was saved (Incidents tab). Back on the simulator.`, 'error')
		if (real) auto?.lost()
	} else notify('Disconnected. Back on the simulator.', 'warning')
	void useSimulator()
})
dial.on('connect', () => {
	resetSamples()
	bootLog = []
})
dial.on('log', msg => {
	const text = msg.trimEnd()
	recordEvent('log', {text})
	bootLog?.push(text)
	log(text)
})

// ---------------------------------------------------------------- flight recorder

/** Text typed in the Incidents tab, attached to the next "Report problem". */
export const reportNote = ref('')

function wireJson(w: WireProfile | null) {
	return w ? {...w, table: Array.from(w.table)} : null
}
function context(): Context {
	return {
		feel: feelName.value,
		simulated: !!sim.value,
		transport: transportName.value,
		info: info.value,
		globals: [...globals],
		profile: wireJson(wire.value),
	}
}

/** Freeze the recording on demand, e.g. when the knob trembles. */
export function reportProblem() {
	const s = freeze('report', context(), {note: reportNote.value})
	recordEvent('report', {id: s.id, note: reportNote.value})
	reportNote.value = ''
	notify('Problem reported: the last 30 s are saved (Incidents tab).', 'success')
}

// After an unexpected disconnect, the log lines of the next connection of the
// same kind (real knob or simulator) are added to the incident: the firmware
// prints its reset reason at boot.
let awaitingBootLog: {id: string; simulated: boolean} | null = null
let bootLog: string[] | null = null
function finishBootLog() {
	const wait = awaitingBootLog
	if (!wait || wait.simulated !== !!sim.value) {
		bootLog = null
		return
	}
	awaitingBootLog = null
	window.setTimeout(() => {
		const lines = bootLog ?? []
		bootLog = null
		amend(wait.id, i => (i.logAfterReconnect = lines))
	}, 3000)
}
void initRecorder()
dial.on('trigger', t => toy.value?.trigger?.(t.index, t.state))
dial.on('info', takeInfo)
dial.on('power', p => (power.value = p))
dial.on('disconnect', () => (power.value = null))
const feelName = computed(() => activePreset.value ?? typeLabels[composer.type])
dial.on('state', s => {
	mark('state')
	if (s.flags !== liveFlags.value) liveFlags.value = s.flags
	trace.push(s.torque, s.hand)
	recordState(s)
	toy.value?.state(s)
	watchPresses(s)
	const g = (s.flags & SF.RUNAWAY) !== 0
	if (g !== guardActive.value) {
		guardActive.value = g
		if (g) notify('Oscillation guard active: detent and wall gains are reduced.', 'warning')
		else notify('Oscillation guard released.', 'success')
	}
})

// Handy in the console: __dd.dial.setProfile(...), __dd.dial.state
Object.assign(window, {
	__dd: {
		dial,
		info,
		reportProblem,
		get sim() {
			return sim.value
		},
		get wire() {
			return wire.value
		},
	},
})
