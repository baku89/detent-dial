// Feels driven by the page: small state machines that watch the knob's state
// and answer with profile updates, angle triggers, a host force, pulses and sounds.
// Anything tied to an angle is a trigger (the knob fires it on the spot), slowly
// varying pulls are the host force, and only what is tied to time is a pulse. No DOM and no timers
// here: time comes in through `now()`, so they run in a test with the simulator.
// Copyright 2026 Baku Hashimoto. MIT.

import {SidePress} from './pressWays'
import {colorHex, makeProfile, parseColor, SF, shapeEnergy, shapes, TF, type Profile, type RGB, type State, type Trigger} from '../lib'

export type ToyId = 'phone' | 'reel' | 'windup' | 'fortune' | 'stove' | 'button' | 'menu' | 'shutter' | 'squeeze' | 'gestures' | 'color'

export type ToySound =
	| {type: 'tick'}
	/** One tooth of something that grinds. */
	| {type: 'grit'}
	| {type: 'clunk'}
	| {type: 'spark'}
	/** The flame catching (a low "bo") and going out (a soft "fuh"). */
	| {type: 'ignite'}
	| {type: 'out'}
	| {type: 'flame'; level: number}
	/** A camera: focus found, and its shutter opening or closing. */
	| {type: 'beep'}
	| {type: 'shutter'; open: boolean}

/** What a toy may do. The demo and the tests each provide one. */
export interface ToyIO {
	/** Send a profile. Calls may come faster than the knob answers: the latest wins. */
	setProfile(p: Profile): void
	pulse(amp: number, ms: number, oneSided?: boolean): void
	/** Pulses the knob fires itself on crossing an angle (frame of State.rawAngle). [] clears. */
	setTriggers(list: Trigger[]): void
	/** A torque added to the feel; it has to be renewed within `holdMs`. */
	setForce(torque: number, holdMs?: number): void
	/** The color of the LED, `#rrggbb`. It stays with the feels that come after. */
	color(): string
	setColor(hex: string): void
	sound(s: ToySound): void
	/** Milliseconds, monotonic. */
	now(): number
	/** 0..1 */
	random(): number
}

export interface Finder {
	/** 0 = out of focus, 1 = sharp. */
	focus: number
	locked: boolean
	/** The shutter is open: the finder is dark. */
	open: boolean
	/** 0..1 */
	press: number
}

export interface Toy {
	/** Sends the first profile. Called again after a reconnect. */
	start(): void
	/** Every state message from the knob. */
	state(s: State): void
	/** An angle trigger fired: its list position, and the state that reported it. */
	trigger?(index: number, s: State): void
	/** The value: the big readout on the page and the label on the knob. */
	text: string
	/** A second value under it, if there is one. Never an instruction: those are in the note of the preset. */
	detail: string
	/** Its profiles carry their own press click: the page's "Pressing" stays out of it. */
	ownPressClick?: boolean
	/** Optional picture: 0..1 and what it shows. 'bar' sits inside the knob, the others take its place. */
	level?: number
	picture?: 'stove' | 'roulette' | 'bar' | 'finder' | 'menu' | 'color' | 'phone'
	/** What the camera's finder shows, with picture 'finder'. */
	finder?: Finder
	/** What the list shows, with picture 'menu'. */
	menu?: Menu
	/** The color being set, with picture 'color'. */
	hsv?: Hsv
	/** Marks on the panel around the knob, at their angles from the top. */
	marks?: {angle: number; label: string}[]
}

const DEG = Math.PI / 180
const TURN = 2 * Math.PI
const hardEnds = {bounded: true, softEnds: false, endStiffness: 20, endDamping: 0.1, endImpact: 0.35}
/** Heavy like a greased pot (see `pot` in composer.ts). */
const grease = {viscous: 0.075, coulomb: 0.04, endDamping: 0.02}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const mod = (a: number, n: number) => ((a % n) + n) % n

// ---------------------------------------------------------------- rotary phone

/** The dial of a phone: the hole of digit n (0 is the tenth) is n steps before the finger stop. */
export const DIAL_STEP = 30 * DEG
/**
 * Wind the dial clockwise against its spring: every 30 degrees is one more
 * pulse, and the pawl grinds over its fine teeth. Let go and the motor returns it at a constant
 * speed, smoothly but for one tick per pulse (a trigger half way between the steps), and the digit
 * is added to the number.
 */
function phone(io: ToyIO): Toy {
	const STEP = DIAL_STEP
	let most = 0
	let number = ''
	const toy: Toy = {
		text: '',
		detail: '',
		picture: 'phone',
		start() {
			most = 0
			io.setProfile(
				makeProfile({
					...hardEnds,
					endImpact: 0.25,
					minAngle: 0,
					maxAngle: 10.4 * STEP,
					initialAngle: 0,
					// The return spring: a weak clutch that always turns it back to the stop.
					driveSpeed: -5.2,
					driveTorque: 0.1,
					flyCoupling: 0.1,
					viscous: 0.008,
				})
			)
			// Uneven in distance and strength: even teeth are felt as a purr, not as grit.
			const grit = ([[0, 0.3], [1.9, 0.16], [4.7, 0.24]] as const).map(([at, amplitude]) => ({
				angle: at * DEG,
				period: 7.3 * DEG,
				amplitude,
				durationMs: 3,
				flags: TF.CW_ONLY | TF.AGAINST,
			}))
			io.setTriggers([{angle: 0.5 * STEP, period: STEP, amplitude: 0.3, durationMs: 4, flags: TF.CCW_ONLY}, ...grit])
			show()
		},
		state(s) {
			most = Math.max(most, clamp(Math.round(s.angle / STEP), 0, 10))
			if (most > 0 && s.angle < 0.4 * STEP) {
				number = (number + String(most % 10)).slice(-11)
				most = 0
			}
			show()
		},
		trigger(i) {
			io.sound({type: i === 0 ? 'tick' : 'grit'})
		},
	}
	function show() {
		toy.text = (number + (most > 0 ? String(most % 10) : '')).slice(-11)
	}
	return toy
}

// ---------------------------------------------------------------- fishing reel

/**
 * A fish on the line. Reel in clockwise; now and then the fish runs and pulls
 * line out (the host force) against the reel's clicks and drag.
 */
function reel(io: ToyIO): Toy {
	const PER_RAD = 0.15 // m of line per rad
	let line = 12
	let angle: number | null = null
	let pull = 0
	let until = 0
	let sentAt = 0
	let over = ''
	const toy: Toy = {
		text: '',
		detail: '',
		picture: 'bar',
		level: 0,
		start() {
			angle = null
			pull = 0
			over = ''
			until = io.now() + 1500
			io.setProfile(
				makeProfile({
					initialAngle: 0,
					period: 15 * DEG,
					strength: 0.1,
					energy: shapes.sine,
					clickAmp: 0.2,
					clickMs: 3,
					viscous: 0.03,
				})
			)
			io.setTriggers([])
		},
		state(s) {
			const t = io.now()
			if (angle === null) angle = s.rawAngle
			line -= (s.rawAngle - angle) * PER_RAD
			angle = s.rawAngle
			if (over) {
				if (t >= until) {
					over = ''
					line = 10 + 8 * io.random()
					until = t + 1500
				}
			} else if (line <= 0 || line >= 30) {
				over = line <= 0 ? 'Caught!' : 'Got away'
				line = clamp(line, 0, 30)
				pull = 0
				until = t + 2500
				if (line <= 0) io.sound({type: 'clunk'})
			} else if (t >= until) {
				const r = io.random()
				pull = pull ? 0 : 0.12 + 0.13 * io.random()
				until = t + (pull ? 800 + 1400 * r : 1500 + 2500 * r)
			}
			// The pull is a force that has to be renewed: 20 times a second while the fish runs.
			if (pull && t - sentAt >= 50) {
				sentAt = t
				io.setForce(-pull, 200)
			}
			toy.text = over || `${line.toFixed(1)} m`
			toy.level = line / 30
		},
	}
	return toy
}

// ---------------------------------------------------------------- wind-up spring

/**
 * Wind it clockwise click by click, against a spring that pulls harder the
 * fuller it is (three turns; the pull is the host force). The clicks hold it.
 * Press: they let go and the spring runs it back, fast at first and slower as
 * it empties.
 */
function windup(io: ToyIO): Toy {
	const FULL = 3 * TURN
	const STEP = 30 * DEG
	let running = false
	let sentAt = 0
	let presses = -1
	let first = true
	const range = {...hardEnds, endImpact: 0.2, minAngle: 0, maxAngle: FULL, period: STEP, clickAmp: 0.15, clickMs: 3}
	const set = (run: boolean) => {
		running = run
		io.setProfile(
			makeProfile(
				run
					? {...range, viscous: 0.04}
					: // Detents that hold against the spring: let go half way up one and it falls back into the last.
						{...range, initialAngle: first ? 0 : NaN, strength: 0.55, energy: shapes.sine, viscous: 0.01}
			)
		)
		first = false
	}
	const toy: Toy = {
		text: '0%',
		detail: '',
		picture: 'bar',
		level: 0,
		start() {
			set(false)
			io.setTriggers([])
		},
		state(s) {
			const t = io.now()
			const w = clamp(s.angle / FULL, 0, 1)
			if (presses < 0) presses = s.pressCount
			if (s.pressCount !== presses) {
				presses = s.pressCount
				if (!running && w > 0.01) set(true)
			}
			if (running && s.angle < 0.1) set(false)
			// The spring: held by the detents while winding, free to turn it back when running.
			if (w > 0.002 && t - sentAt >= 50) {
				sentAt = t
				io.setForce(-(running ? 0.09 + 0.25 * w : 0.05 + 0.2 * w), 200)
			}
			toy.text = `${Math.round(w * 100)}%`
			toy.level = w
		},
	}
	return toy
}

// ---------------------------------------------------------------- roulette

/** The spinner of the Game of Life: one to ten around the wheel, a peg between each two. */
export const SPIN_NUMBERS = 10
/** The angle of a number at which the pointer stands: number 1 at 0, and the next ones come by as it turns clockwise. */
export const spunNumber = (angle: number) => mod(Math.round((angle / TURN) * SPIN_NUMBERS), SPIN_NUMBERS) + 1

/**
 * Flick it: it spins on, the pegs (triggers half way between the numbers) knock
 * against the pointer, it slows down and settles between two pegs.
 */
function fortune(io: ToyIO): Toy {
	const STEP = TURN / SPIN_NUMBERS
	const toy: Toy = {
		text: '1',
		detail: '',
		picture: 'roulette',
		start() {
			io.setProfile(
				makeProfile({
					initialAngle: 0,
					period: STEP,
					strength: 0.2,
					energy: shapes.sine, // the pegs are on the crests
					flyEngage: 4,
					flyCoupling: 0.05,
					flyDecay: 0.25,
					fadeSpeed: 2,
				})
			)
			io.setTriggers([{angle: 0.5 * STEP, period: STEP, amplitude: 0.3, durationMs: 4, flags: TF.AGAINST}])
		},
		state(s) {
			toy.text = String(spunNumber(s.angle))
		},
		trigger() {
			io.sound({type: 'tick'})
		},
	}
	return toy
}

// ---------------------------------------------------------------- gas stove

/**
 * A Japanese gas stove knob. It rests at Off (pointer up), a stop that only a
 * pressed knob leaves. Pressed, it turns counter-clockwise against a light
 * spring to the stop at 120 degrees: ignition, which is also fully open. Held
 * there it sparks, and after half a second the flame catches at full power.
 * From then on no press is needed: turning back lowers the flame from high (at
 * the stop) to low, and over a hump past low it drops into Off and goes out.
 * Let go before it lights and it springs back to Off.
 */
export const STOVE = {full: 120 * DEG, low: 35 * DEG, sparkMs: 125, lightMs: 500, afterMs: 1000}
function stove(io: ToyIO): Toy {
	const FULL = STOVE.full
	const LOW = STOVE.low
	const AT_STOP = 5 * DEG // this close to the ignition stop it sparks
	const OUT = 8 * DEG // lit and turned back this close to Off: out
	type Mode = 'lock' | 'open' | 'return' | 'lit'
	let mode: Mode | null = null
	let lit = false
	let held = 0 // ms pressed at the ignition stop
	let sparkUntil = 0
	let lastSpark = 0
	let lastT = 0
	let first = true
	const bump = (u: number) => (Math.abs(u) < 1 ? Math.cos((u * Math.PI) / 2) ** 2 : 0)
	const smooth = (u: number) => {
		const c = clamp(u, 0, 1)
		return c * c * (3 - 2 * c)
	}
	// Landscapes over degrees from Off (0) towards ignition (120).
	const landscape: Record<Mode, (x: number) => number> = {
		lock: () => 0,
		// The valve spring: a constant slope back to Off through the first 40 degrees, rounding off into a level.
		open: x => {
			const u = clamp((x - 28) / 12, 0, 1)
			return Math.min(x, 28) + 12 * (u - u ** 3 + u ** 4 / 2)
		},
		// Not lit and let go: the spring returns it from anywhere.
		return: x => x,
		// Lit: level from high to low, a light notch at low, then a hump, and the deep notch of Off behind it.
		lit: x => smooth(x / 14) * (1 + 0.5 * bump((x - 17) / 11)) - 0.25 * bump((x - LOW / DEG) / 8),
	}
	const set = (m: Mode) => {
		if (m === mode) return
		mode = m
		io.setProfile(
			makeProfile({
				...hardEnds,
				...grease,
				endImpact: 0.2,
				tableSpan: true,
				tableLength: 255,
				// Locked: nowhere to go. A firm stop on both sides.
				minAngle: m === 'lock' ? -0.02 : -FULL,
				maxAngle: 0,
				initialAngle: first ? 0 : NaN,
				strength: m === 'lock' ? 0 : m === 'open' ? 0.2 : m === 'lit' ? 0.4 : 0.3,
				// The table runs from ignition (phase 0) to Off (phase 1).
				energy: p => landscape[m]((1 - p) * (FULL / DEG)),
			})
		)
		first = false
	}
	const toy: Toy = {
		text: 'OFF',
		detail: '',
		picture: 'stove',
		level: 0,
		marks: [
			{angle: 0, label: '止'},
			{angle: -LOW, label: '弱'},
			{angle: -FULL, label: '点火 強'},
		],
		start() {
			mode = null
			lit = false
			held = 0
			sparkUntil = 0
			set('lock')
			io.setTriggers([])
		},
		state(s) {
			const t = io.now()
			const dt = Math.min(100, t - lastT)
			lastT = t
			const pressed = (s.flags & SF.PRESSED) !== 0
			// The unlatched angle (the reported one keeps reading a stop for a moment
			// after leaving it), as the distance from Off.
			const x = clamp(-s.rawAngle, 0, FULL)
			const off = x < 0.05
			if (lit && x < OUT) {
				// Over the hump and into Off: the flame goes out.
				lit = false
				sparkUntil = 0
				io.pulse(0.3, 6)
				io.sound({type: 'out'})
			}
			if (!lit && pressed && mode !== 'lock' && x > FULL - AT_STOP) {
				// Held in at the stop: sparks, and after half a second it catches.
				held += dt
				sparkUntil = t + 1
				if (held >= STOVE.lightMs) {
					lit = true
					sparkUntil = t + STOVE.afterMs // the igniter runs on for a moment
					io.pulse(0.4, 7)
					io.sound({type: 'ignite'})
				}
			} else if (!lit) held = 0
			if (t < sparkUntil && t - lastSpark >= STOVE.sparkMs) {
				lastSpark = t
				io.pulse(0.25, 4)
				io.sound({type: 'spark'})
			}
			// Locked stays locked until it is pressed, also when a strong hand forces it past the stop.
			set(lit ? 'lit' : pressed ? 'open' : x < 0.02 || mode === 'lock' ? 'lock' : 'return')
			// High at the stop, low at the notch, and no lower on the way over the hump.
			const flame = lit ? 0.15 + 0.85 * clamp((x - LOW) / (FULL - LOW), 0, 1) : 0
			const locked = off || mode === 'lock'
			toy.level = flame
			toy.text = lit ? (flame > 0.7 ? 'HIGH' : flame > 0.3 ? 'MEDIUM' : 'LOW') : locked ? 'OFF' : 'IGNITE'
			io.sound({type: 'flame', level: flame})
		},
	}
	return toy
}

// ---------------------------------------------------------------- pressing

/** Calls back once for every press the knob counts, also when two fall between two states. */
function pressCounter() {
	let seen = -1
	return (s: State) => {
		const n = seen < 0 ? 0 : (s.pressCount - seen) & 0xff
		seen = s.pressCount
		return n
	}
}
/**
 * The press click of these feels: played by the knob itself, so it is on time.
 * Keep clicks short and two-sided: how far one turns the knob grows with the square of
 * its length. Measured on a free knob: 0.5 for 6 ms turns it 0.3 degrees, 0.6 for 30 ms up
 * to 5, and one push of 12 ms 4, which is felt as turning and not as a click.
 */
const click = {pressClickAmp: 0.4, pressClickMs: 5, releaseClickAmp: 0.18, releaseClickMs: 5}

/** A latching push button: every press switches it over. */
function button(io: ToyIO): Toy {
	const presses = pressCounter()
	let on = false
	const toy: Toy = {
		text: 'OFF',
		detail: '',
		ownPressClick: true,
		picture: 'bar',
		level: 0,
		start() {
			io.setTriggers([])
			io.setProfile(makeProfile({...click, viscous: 0.03, coulomb: 0.03}))
		},
		state(s) {
			const n = presses(s)
			if (n) io.sound({type: 'tick'})
			if (n % 2) on = !on
			toy.text = on ? 'ON' : 'OFF'
			toy.level = on ? 1 : 0
		},
	}
	return toy
}

/** A list of values and the row chosen. Levels are 0..1. */
export interface Menu {
	items: {name: string; level: number}[]
	chosen: number
}
export const MENU = ['Volume', 'Bass', 'Treble', 'Balance']
/** One knob for several values: pushing it up and down goes from one to the next, turning sets the one it is on. */
function menu(io: ToyIO): Toy {
	const STEP = 9 * DEG
	const MAX = 20
	const side = new SidePress()
	const values = MENU.map(() => MAX / 2)
	let item = 0
	let settleUntil = 0
	const send = () => {
		// The states still in flight speak of the profile before this one.
		settleUntil = io.now() + 80
		io.setProfile(
			makeProfile({
				...hardEnds,
				minAngle: 0,
				maxAngle: MAX * STEP,
				initialAngle: values[item] * STEP,
				period: STEP,
				strength: 0.3,
				energy: shapes.sine,
				clickAmp: 0.1,
				clickMs: 3,
				viscous: 0.01,
			})
		)
	}
	// While it is pushed: no detents, and friction that holds it. A push always twists the knob a
	// little, and detents answering to that felt like turning it instead of pressing it.
	let held = false
	let clicked = false // no click on the way up if there was none on the way down, at the ends of the list
	const hold = () => {
		held = true
		clicked = false
		io.setProfile(makeProfile({initialAngle: 0, viscous: 0.03, coulomb: 0.1}))
	}
	const list: Menu = {items: MENU.map((name, i) => ({name, level: values[i] / MAX})), chosen: 0}
	const show = () => {
		toy.text = `${MENU[item]} ${Math.round((values[item] / MAX) * 100)}%`
		list.items[item].level = values[item] / MAX
		list.chosen = item
	}
	const toy: Toy = {
		text: '',
		detail: '',
		ownPressClick: true,
		picture: 'menu',
		menu: list,
		start() {
			io.setTriggers([])
			held = false
			send()
		},
		state(s) {
			// Pushed over or down it does not turn the value: that always twists the knob a little.
			if (io.now() >= settleUntil && !held && !side.side && !(s.flags & SF.PRESSED)) values[item] = clamp(Math.round(s.angle / STEP), 0, MAX)
			const changed = side.update(s, 'updown', io.now())
			if (held && !side.side) {
				held = false
				send()
				if (clicked) io.pulse(0.35, 3)
			}
			if (changed && side.side) {
				hold()
				const to = clamp(item + (side.side === 'up' ? -1 : 1), 0, MENU.length - 1)
				if (to !== item) {
					item = to
					clicked = true
					// Strong and short: on the knob it turns it about as little as 0.35 for 5 ms (0.2 degrees).
					io.pulse(0.8, 3)
					io.sound({type: 'tick'})
				}
			}
			show()
		},
	}
	show()
	return toy
}

/**
 * Press levels of the two steps (1 = a calibrated press; most ordinary pushes go to 1.3 to 4).
 * The full press is well above the knob's own threshold, so a finger can rest at half way.
 */
export const HALF_PRESS = {down: 0.7, up: 0.4}
export const FULL_PRESS = {down: 2, up: 1.3}
/** The press that fills the bar in the finder. */
export const PRESS_SPAN = 2.6
/** Shutter speeds by name, and how long each keeps the shutter open (ms). */
export const SPEEDS: [string, number][] = [['1/500', 2], ['1/250', 4], ['1/125', 8], ['1/60', 17], ['1/30', 33], ['1/15', 67], ['1/8', 125], ['1/4', 250], ['1/2', 500], ['1"', 1000]]
export const FOCUS_MS = 220
/**
 * Clicks closer together than about 100 ms blur into a crunch, so a press straight through leaves one.
 * The step of the half press waits STEP_WAIT for the finger to stay there, and the closing is
 * felt only when it comes FELT_APART or more after the opening (both ms).
 */
const STEP_WAIT = 45
const FELT_APART = 125
/**
 * A camera's release button. Half way down there is a soft step: the lens focuses, beeps and stays
 * locked while the button is held there. Pressed through, the shutter opens with a hard click and
 * closes with a softer one after the exposure, felt apart from it at the slow speeds. Easing back to half
 * keeps the focus for the next picture. Turning sets the shutter speed.
 */
function shutter(io: ToyIO): Toy {
	const STEP = 24 * DEG
	let full = false
	let speed = 3
	let half = false
	let stepAt: number | null = null // when the step of the half press is due
	let focusAt = 0 // when the lens gets there
	let locked = false
	let closeAt: number | null = null
	let shots = 0
	let first = true
	const finder: Finder = {focus: 0, locked: false, open: false, press: 0}
	const toy: Toy = {
		text: SPEEDS[speed][0],
		detail: '',
		ownPressClick: true,
		picture: 'finder',
		finder,
		start() {
			io.setTriggers([])
			io.setProfile(
				makeProfile({
					...hardEnds,
					minAngle: 0,
					maxAngle: (SPEEDS.length - 1) * STEP,
					initialAngle: first ? speed * STEP : NaN,
					period: STEP,
					strength: 0.5,
					energy: shapes.sine,
					viscous: 0.01,
				})
			)
			first = false
		},
		state(s) {
			const t = io.now()
			const was = full
			full = s.press > (full ? FULL_PRESS.up : FULL_PRESS.down)
			const shot = full && !was && closeAt === null
			if (!half && (shot || s.press > HALF_PRESS.down)) {
				half = true
				locked = false
				focusAt = t + FOCUS_MS
				stepAt = shot ? null : t + STEP_WAIT
			} else if (half && s.press < HALF_PRESS.up) half = locked = false
			if (!half || shot) stepAt = null
			if (stepAt !== null && t >= stepAt) {
				stepAt = null
				io.pulse(0.25, 3)
			}
			if (half && !locked && t >= focusAt) {
				locked = true
				if (closeAt === null) io.sound({type: 'beep'})
			}
			if (shot) {
				shots++
				io.pulse(0.9, 3.5)
				closeAt = t + SPEEDS[speed][1]
				io.sound({type: 'shutter', open: true})
			} else if (closeAt !== null && t >= closeAt) {
				closeAt = null
				if (SPEEDS[speed][1] >= FELT_APART) io.pulse(0.4, 3.5)
				io.sound({type: 'shutter', open: false})
			}
			// The speed holds while a finger is on the button: pressing always twists the knob a little.
			if (!half && closeAt === null) speed = clamp(Math.round(s.angle / STEP), 0, SPEEDS.length - 1)
			finder.focus = !half ? 0 : clamp(1 - (focusAt - t) / FOCUS_MS, 0, 1)
			finder.locked = locked
			finder.open = closeAt !== null
			finder.press = clamp(s.press / PRESS_SPAN, 0, 1)
			toy.text = SPEEDS[speed][0]
		},
	}
	return toy
}

/** How hard it is pushed is the value: a tick every tenth, stronger the harder. */
export const SQUEEZE = {from: 0.15, full: 2}
function squeeze(io: ToyIO): Toy {
	let step = 0
	const toy: Toy = {
		text: '0%',
		detail: '',
		ownPressClick: true,
		picture: 'bar',
		level: 0,
		start() {
			step = 0
			io.setTriggers([])
			io.setProfile(makeProfile({viscous: 0.04, coulomb: 0.03}))
		},
		state(s) {
			const v = clamp((s.press - SQUEEZE.from) / (SQUEEZE.full - SQUEEZE.from), 0, 1)
			// Half a step of play, so a level held on the edge does not rattle.
			if (Math.abs(v * 10 - step) > 0.75) {
				step = Math.round(v * 10)
				io.pulse(0.1 + 0.03 * step, 3)
				io.sound({type: 'tick'})
			}
			toy.text = `${Math.round(v * 100)}%`
			toy.level = v
		},
	}
	return toy
}

export const GESTURE = {holdMs: 500, doubleMs: 300}
/** One press, two quick ones or a long one: each is told apart and answered with its own feel. */
function gestures(io: ToyIO): Toy {
	const presses = pressCounter()
	let taps = 0
	let downAt: number | null = null
	let upAt = 0
	const answer = (name: string) => {
		toy.text = name
		taps = 0
	}
	const toy: Toy = {
		text: '-',
		detail: '',
		ownPressClick: true,
		start() {
			taps = 0
			downAt = null
			io.setTriggers([])
			io.setProfile(makeProfile({pressClickAmp: 0.28, pressClickMs: 4, viscous: 0.04, coulomb: 0.03}))
		},
		state(s) {
			const t = io.now()
			const down = (s.flags & SF.PRESSED) !== 0
			const n = presses(s)
			if (n) {
				taps += n
				downAt = t
				io.sound({type: 'tick'})
				if (taps >= 2) {
					answer('DOUBLE')
					downAt = null
					io.pulse(0.35, 5)
				}
			}
			if (downAt !== null && down && t - downAt >= GESTURE.holdMs) {
				answer('HOLD')
				downAt = null
				io.pulse(0.4, 6)
				io.sound({type: 'clunk'})
			}
			if (down) upAt = t
			else if (taps === 1 && t - upAt >= GESTURE.doubleMs) {
				answer('SINGLE')
				downAt = null
			}
		},
	}
	return toy
}

/** Hue in degrees, saturation and value 0..1. */
export interface Hsv {
	h: number
	s: number
	v: number
}
export function hsvToRgb({h, s, v}: Hsv): RGB {
	const f = (n: number) => {
		const k = mod(n + h / 60, 6)
		return Math.round(255 * v * (1 - s * clamp(Math.min(k, 4 - k), 0, 1)))
	}
	return [f(5), f(3), f(1)]
}
export function rgbToHsv(c: RGB): Hsv {
	const [r, g, b] = c.map(v => v / 255)
	const v = Math.max(r, g, b)
	const d = v - Math.min(r, g, b)
	if (d === 0) return {h: 0, s: 0, v}
	const h = v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4
	return {h: mod(h * 60, 360), s: d / v, v}
}
/** An LED's light goes with its number, a screen's does not: without this a color on the LED looks pale. */
export const ledRgb = (c: RGB) => c.map(v => Math.round(255 * (v / 255) ** 2.2)) as RGB
/** And back: the color of the page for one on the LED. */
export const pageRgb = (c: RGB) => c.map(v => Math.round(255 * (v / 255) ** (1 / 2.2))) as RGB

/**
 * Leaning on the knob (State.tilt, -1..1), against wherever it rests. After a hard push the gauges
 * take half a minute to come all the way back, and on this knob up to a quarter of the way over is
 * left at first. So the zero follows the reading while nobody leans, and is set anew on letting go.
 */
export class Lean {
	x = 0
	y = 0
	on = false
	private rest = [0, 0]
	private peak = 0
	private since = -1
	private from = [0, 0]
	private stillFor = 0
	private freshFor = 0
	private low = 0

	/** `free`: the hand does something else (turns or presses), no lean then. dt in s. */
	update(tiltX: number, tiltY: number, free: boolean, dt: number) {
		const now = [tiltX, tiltY]
		this.x = tiltX - this.rest[0]
		this.y = tiltY - this.rest[1]
		const far = Math.hypot(this.x, this.y)
		// A hand is never quite still, what is left over is. Right over at the stop the reading does not move either.
		const moved = Math.hypot(tiltX - this.from[0], tiltY - this.from[1]) > 0.02
		if (moved || Math.hypot(tiltX, tiltY) > 0.95) {
			this.from = now
			this.stillFor = 0
		} else this.stillFor += dt
		if (this.on) {
			this.peak = Math.max(far, this.peak)
			if (!free && far > Math.max(0.2, 0.55 * this.peak) && this.stillFor < 1) return
			this.on = false
			this.since = -1
			this.freshFor = 0.4 // the reading is still falling
			this.low = Infinity
		}
		if (this.freshFor > 0) {
			this.freshFor -= dt
			const tilt = Math.hypot(tiltX, tiltY)
			if (tilt <= this.low) {
				this.low = tilt
				this.rest = now
			}
			if (tilt < this.low + 0.2) {
				this.x = this.y = 0
				return
			}
			this.freshFor = 0 // pushed again already
		}
		if (free || far < 0.3) {
			this.since = -1
			if (!free) this.rest = this.rest.map((v, i) => v + ((now[i] - v) * dt) / (dt + 0.7))
			this.x = this.y = 0
			return
		}
		if (this.stillFor > 1) this.rest = now
		this.since = this.since < 0 ? 0 : this.since + dt
		if (this.since >= 0.05) {
			this.on = true
			this.peak = far
		}
	}
}
/**
 * Of the full range a second, by how far it leans and for how long (s): it starts slowly, so a short
 * push is a step of about one percent, and gathers speed while it is held.
 */
const leanSpeed = (far: number, held: number) => (0.25 + 1.95 * clamp((far - 0.25) / 0.45, 0, 1) ** 1.5) * (0.1 + 0.9 * clamp(held / 0.9, 0, 1) ** 2)
/** rad/s. A hand that turns the knob leans on it too: no lean starts above the first, and one ends above the second. */
const LEAN_TURNING = [0.3, 1.5]
/**
 * A color: turning is the hue, once round. Leaning right and left raises and lowers the saturation,
 * up and down the value, faster the further it leans. A click says that one has reached its end.
 */
/** What was set last: a gray does not say its hue. */
let lastHsv: Hsv = {h: 210, s: 0.8, v: 0.85}
function color(io: ToyIO): Toy {
	const start = parseColor(io.color()) ?? hsvToRgb(lastHsv)
	const hsv: Hsv = String(start) === String(hsvToRgb(lastHsv)) ? {...lastHsv} : rgbToHsv(start)
	const LIGHT_MS = 100
	const lean = new Lean()
	/** Which way it leans (a unit vector), and for how long (s). Another way starts slowly again. */
	let way = [0, 0]
	let held = 0
	let last = io.now()
	/** The hue is the angle plus this. It takes up what the knob turned under a leaning hand, and melts away as the knob is turned. */
	let offset = 0
	let angle: number | null = null
	/** The ends that have clicked: again only after leaving them, or with a new lean. */
	const atEnd = {s: false, v: false}
	let sent = ''
	let sentAt = -Infinity
	const push = (key: 's' | 'v', by: number) => {
		if (by === 0) return
		const to = hsv[key] + by
		hsv[key] = clamp(to, 0, 1)
		if (to > 0 && to < 1) atEnd[key] = false
		else if (!atEnd[key]) {
			atEnd[key] = true
			io.pulse(0.4, 4)
			io.sound({type: 'tick'})
		}
	}
	const show = () => {
		const [h, s, v] = [Math.round(hsv.h) % 360, Math.round(hsv.s * 100), Math.round(hsv.v * 100)]
		toy.text = colorHex(hsvToRgb(hsv)).toUpperCase()
		toy.detail = `H ${h}° · S ${s}% · V ${v}%`
	}
	const toy: Toy = {
		text: '',
		detail: '',
		ownPressClick: true,
		picture: 'color',
		hsv,
		start() {
			angle = null
			offset = 0
			sent = io.color().toLowerCase()
			io.setTriggers([])
			io.setProfile(
				makeProfile({
					initialAngle: hsv.h * DEG,
					// A light catch on red, yellow, green, cyan, blue and magenta.
					period: 60 * DEG,
					strength: 0.12,
					energy: shapeEnergy('sine', {top: 0.8}),
					viscous: 0.012,
				})
			)
		},
		state(s) {
			const t = io.now()
			const dt = clamp((t - last) / 1000, 0, 0.05)
			last = t
			const was = lean.on
			lean.update(s.tiltX ?? 0, s.tiltY ?? 0, Math.abs(s.velocity) > LEAN_TURNING[was ? 1 : 0] || (s.flags & SF.PRESSED) !== 0, dt)
			if (lean.on && !was) atEnd.s = atEnd.v = false
			// The first state after a new profile sets the angle, it is not a turn.
			const turned = angle === null || Math.abs(s.angle - angle) > 1 ? 0 : s.angle - angle
			angle = s.angle
			if (lean.on) {
				offset -= turned
				// Leaning one way always leans a little the other way too.
				const {x, y} = lean
				const far = Math.max(Math.abs(x), Math.abs(y))
				const len = Math.hypot(x, y)
				if (!was || (x * way[0] + y * way[1]) / len < 0.5) {
					way = [x / len, y / len]
					held = 0
				}
				held += dt
				const by = (leanSpeed(far, held) * dt) / far
				if (Math.abs(x) > 0.45 * far) push('s', x * by)
				if (Math.abs(y) > 0.45 * far) push('v', y * by)
			} else offset -= clamp(offset, -0.3 * Math.abs(turned), 0.3 * Math.abs(turned))
			hsv.h = mod((s.angle + offset) / DEG, 360)
			show()
			lastHsv = {...hsv}
			const hex = colorHex(hsvToRgb(hsv))
			if (hex !== sent && t - sentAt >= LIGHT_MS) {
				sent = hex
				sentAt = t
				io.setColor(hex)
			}
		},
	}
	show()
	return toy
}

export const toys: Record<ToyId, (io: ToyIO) => Toy> = {phone, reel, windup, fortune, stove, button, menu, shutter, squeeze, gestures, color}
export const isToy = (id: unknown): id is ToyId => typeof id === 'string' && id in toys
