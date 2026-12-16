// Feels driven by the page: small state machines that watch the knob's state
// and answer with profile updates, angle triggers, a host force, pulses and sounds.
// Anything tied to an angle is a trigger (the knob fires it on the spot), slowly
// varying pulls are the host force, and only what is tied to time is a pulse. No DOM and no timers
// here: time comes in through `now()`, so they run in a test with the simulator.
// Copyright 2026 Baku Hashimoto. MIT.

import {makeProfile, SF, shapeEnergy, shapes, TF, well, type Profile, type State, type Trigger} from '../lib'

export type ToyId = 'phone' | 'safe' | 'musicbox' | 'reel' | 'windup' | 'fortune' | 'radio' | 'clock' | 'stove'

export type ToySound =
	| {type: 'tick'}
	| {type: 'clunk'}
	| {type: 'spark'}
	/** The flame catching (a low "bo") and going out (a soft "fuh"). */
	| {type: 'ignite'}
	| {type: 'out'}
	| {type: 'note'; hz: number}
	/** Radio: how clearly which station comes in (0 = only static). */
	| {type: 'radio'; clarity: number; station: number}
	| {type: 'flame'; level: number}

/** What a toy may do. The demo and the tests each provide one. */
export interface ToyIO {
	/** Send a profile. Calls may come faster than the knob answers: the latest wins. */
	setProfile(p: Profile): void
	pulse(amp: number, ms: number, oneSided?: boolean): void
	/** Pulses the knob fires itself on crossing an angle (frame of State.rawAngle). [] clears. */
	setTriggers(list: Trigger[]): void
	/** A torque added to the feel; it has to be renewed within `holdMs`. */
	setForce(torque: number, holdMs?: number): void
	sound(s: ToySound): void
	/** Milliseconds, monotonic. */
	now(): number
	/** 0..1 */
	random(): number
	/** Seconds since midnight, local time (the clock starts from it). */
	timeOfDay(): number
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
	/** One line under it. */
	detail: string
	/** Optional picture: 0..1 and what it shows. */
	level?: number
	picture?: 'flame' | 'bar'
	/** Marks around the dial on the page, at their angles (0 is then drawn at the top). */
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

/**
 * Wind the dial clockwise against its spring: every 30 degrees is one more
 * pulse. Let go and the motor returns it at a constant speed, ticking once per
 * pulse (a trigger half way between the steps), and the digit is added to the number.
 */
function phone(io: ToyIO): Toy {
	const STEP = 30 * DEG
	let most = 0
	let number = ''
	const toy: Toy = {
		text: '',
		detail: '',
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
			io.setTriggers([{angle: 0.5 * STEP, period: STEP, amplitude: 0.3, durationMs: 4, flags: TF.CCW_ONLY}])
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
		trigger() {
			io.sound({type: 'tick'})
		},
	}
	function show() {
		toy.text = number || '-'
		toy.detail = most > 0 ? `dialing ${most % 10}` : 'wind clockwise, let go'
	}
	return toy
}

// ---------------------------------------------------------------- safe lock

export const SAFE_COMBINATION = [10, 30, 20]

/**
 * 40 numbers per turn with fine clicks. Right to the first number, left to the
 * second, right to the third: the number it is waiting for is a trigger, a
 * heavier click, followed by a short pull. Then it opens with a thunk and spins
 * free. Press to lock it again.
 */
function safe(io: ToyIO): Toy {
	const N = 40
	const STEP = TURN / N
	const DIRS = [1, -1, 1]
	let stage = 0
	let wrong = 0
	let last: number | null = null
	let open = false
	let presses = -1
	let first = true
	const arm = () => {
		// Only the number that is due, and only in its direction.
		const flags = DIRS[stage] > 0 ? TF.CW_ONLY : TF.CCW_ONLY
		io.setTriggers(open ? [] : [{angle: SAFE_COMBINATION[stage] * STEP, period: TURN, amplitude: 0.5, durationMs: 12, flags}])
	}
	const toy: Toy = {
		text: '0',
		detail: '',
		start() {
			stage = wrong = 0
			open = false
			last = null
			io.setProfile(
				makeProfile({
					initialAngle: first ? 0 : NaN,
					period: STEP,
					strength: 0.25,
					energy: shapes.sine,
					clickAmp: 0.12,
					clickMs: 3,
					viscous: 0.01,
					coulomb: 0.02,
				})
			)
			first = false
			arm()
			show(0)
		},
		state(s) {
			if (presses < 0) presses = s.pressCount
			if (s.pressCount !== presses) {
				presses = s.pressCount
				if (open) return toy.start()
			}
			const i = Math.round(s.angle / STEP)
			if (last === null) last = i
			if (!open && i !== last) {
				// Turned on past a number, or back too far: start over.
				const dir = i > last ? 1 : -1
				if (dir === DIRS[stage]) wrong = 0
				else if (stage > 0 && (wrong += Math.abs(i - last)) > 2) {
					stage = wrong = 0
					arm()
				}
			}
			last = i
			show(i)
		},
		trigger() {
			if (open) return
			wrong = 0
			stage++
			if (stage === SAFE_COMBINATION.length) {
				open = true
				io.pulse(0.6, 40)
				io.sound({type: 'clunk'})
				io.setProfile(makeProfile({flyEngage: 2, flyCoupling: 0.05, flyDecay: 0.1}))
			} else {
				io.pulse(0.25 * DIRS[stage - 1], 25, true) // a short pull the way it was turned
				io.sound({type: 'tick'})
			}
			arm()
		},
	}
	function show(i: number) {
		toy.text = open ? 'OPEN' : String(mod(i, N))
		const steps = SAFE_COMBINATION.map((n, k) => `${k < stage ? '*' : ''}${DIRS[k] > 0 ? 'R' : 'L'}${n}`).join('  ')
		toy.detail = open ? 'press to lock it again' : steps
	}
	return toy
}

// ---------------------------------------------------------------- music box

const NOTE: Record<string, number> = {C: 523.25, D: 587.33, E: 659.25, F: 698.46, G: 783.99, A: 880}
/** Twinkle, twinkle, little star (traditional). */
export const TUNE = 'CCGGAAG FFEEDDC GGFFEED GGFFEED CCGGAAG FFEEDDC'.replace(/ /g, '').split('')

/**
 * A crank: every 20 degrees forward a pin climbs a small bump and plucks the
 * next note of the tune as it drops off (a trigger at that angle). A ratchet
 * blocks the way back.
 */
function musicbox(io: ToyIO): Toy {
	const STEP = 20 * DEG
	const PLUCK = 0.95 * STEP // where the pin drops off the cam
	const toy: Toy = {
		text: '',
		detail: 'turn clockwise',
		start() {
			io.setProfile(makeProfile({initialAngle: 0, period: STEP, strength: 0.45, energy: shapeEnergy('ratchet', {rise: 0.93, curve: 1.6}), viscous: 0.012}))
			io.setTriggers([{angle: PLUCK, period: STEP, amplitude: 0.2, durationMs: 3, flags: TF.CW_ONLY | TF.AGAINST}])
		},
		state() {},
		trigger(_i, s) {
			// The pin that was just passed. (Two between states: the state is past both.)
			const pin = mod(Math.floor((s.rawAngle - PLUCK) / STEP), TUNE.length)
			const note = TUNE[pin]
			io.sound({type: 'note', hz: NOTE[note]})
			toy.text = note
			toy.detail = `note ${pin + 1} of ${TUNE.length}`
		},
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
			toy.detail = over ? 'a new fish is coming' : pull ? 'the fish runs!' : 'reel it in (clockwise)'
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
			toy.detail = running ? 'running' : w > 0.01 ? 'press to let it run' : 'wind it up (clockwise)'
			toy.level = w
		},
	}
	return toy
}

// ---------------------------------------------------------------- wheel of fortune

export const PRIZES = ['100', 'Lose', '500', 'Again', '50', 'Jackpot', '200', 'Lose', '1000', 'Again', '20', 'Bonus']

/**
 * Flick it: it spins on, the pegs (triggers half way between the prizes) knock
 * against the flapper, it slows down and settles between two pegs.
 */
function fortune(io: ToyIO): Toy {
	const STEP = TURN / PRIZES.length
	const toy: Toy = {
		text: PRIZES[0],
		detail: 'flick it',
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
			const prize = PRIZES[mod(Math.round(s.angle / STEP), PRIZES.length)]
			const spinning = Math.abs(s.velocity) > 1
			toy.text = spinning ? '...' : prize
			toy.detail = spinning ? prize : s.flags & SF.RESTING ? 'flick it again' : 'flick it'
		},
		trigger() {
			io.sound({type: 'tick'})
		},
	}
	return toy
}

// ---------------------------------------------------------------- radio tuner

export const STATIONS = [
	{at: 0.12, name: 'News'},
	{at: 0.31, name: 'Jazz'},
	{at: 0.5, name: 'Classic'},
	{at: 0.69, name: 'Pop'},
	{at: 0.88, name: 'Talk'},
]

/**
 * A heavy tuning knob over 300 degrees. Static everywhere, and each station is
 * a notch in which its sound comes in clear.
 */
function radio(io: ToyIO): Toy {
	const SWEEP = 300 * DEG
	const HALF = (7 * DEG) / SWEEP // half width of a notch, as a share of the sweep
	let sent = ''
	const toy: Toy = {
		text: '',
		detail: '',
		picture: 'bar',
		level: 0,
		start() {
			sent = ''
			io.setTriggers([])
			io.setProfile(
				makeProfile({
					...hardEnds,
					...grease,
					tableSpan: true,
					minAngle: 0,
					maxAngle: SWEEP,
					initialAngle: 0.4 * SWEEP,
					strength: 0.3,
					energy: p => STATIONS.reduce((e, st) => e + well(p - st.at, HALF), 0),
					tableLength: 255,
				})
			)
		},
		state(s) {
			const p = clamp(s.angle / SWEEP, 0, 1)
			let station = 0
			for (let i = 1; i < STATIONS.length; i++) if (Math.abs(p - STATIONS[i].at) < Math.abs(p - STATIONS[station].at)) station = i
			// It starts to come through the static a little outside the notch.
			const clarity = clamp(1 - Math.abs(p - STATIONS[station].at) / (2 * HALF), 0, 1)
			const key = `${station} ${clarity.toFixed(2)}`
			if (key !== sent) {
				sent = key
				io.sound({type: 'radio', clarity, station})
			}
			toy.text = `${(76 + 32 * p).toFixed(1)} MHz`
			toy.detail = clarity > 0.7 ? STATIONS[station].name : clarity > 0 ? '...' : 'static'
			toy.level = p
		},
	}
	return toy
}

// ---------------------------------------------------------------- clock

const two = (n: number) => String(n).padStart(2, '0')
export const clockText = (seconds: number) => {
	const t = mod(Math.round(seconds), 86400)
	return `${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`
}

/**
 * A second hand on 60 detents. Once a second the page pushes it (the host
 * force) until it is over into the next detent. The time is read from the
 * detent the knob is on, so holding it stops the clock, turning it sets the
 * time, and letting go lets it run on from there.
 */
function clock(io: ToyIO): Toy {
	const PUSH = 0.22
	const PUSH_MS = 150
	let t0: number | null = null
	let i0 = 0
	let next = 0
	let from: number | null = null
	let pushedAt = 0
	const toy: Toy = {
		text: '',
		detail: 'hold: stop, turn: set',
		start() {
			t0 = null
			from = null
			io.setProfile(makeProfile({initialAngle: 0, period: 6 * DEG, strength: 0.1, energy: shapes.sine, viscous: 0.05}))
			io.setTriggers([])
		},
		state(s) {
			const t = io.now()
			if (t0 === null) {
				t0 = Math.floor(io.timeOfDay())
				i0 = s.index
				next = t + 1000
			}
			toy.text = clockText(t0 + s.index - i0)
			if (from !== null && (s.index !== from || t - pushedAt > PUSH_MS)) {
				// Over the top (or held by a hand): let the detent take it from here.
				from = null
				io.setForce(0)
			}
			if (t < next) return
			next = t - next > 1000 ? t + 1000 : next + 1000
			if (Math.abs(s.velocity) > 1) return // a hand is turning it
			from = s.index
			pushedAt = t
			io.setForce(PUSH, PUSH_MS + 20)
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
		picture: 'flame',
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
					io.pulse(0.45, 16)
					io.sound({type: 'ignite'})
				}
			} else if (!lit) held = 0
			if (t < sparkUntil && t - lastSpark >= STOVE.sparkMs) {
				lastSpark = t
				io.pulse(0.25, 4)
				io.sound({type: 'spark'})
			}
			// Locked stays locked until it is pressed, also when a strong hand forces it past the stop.
			set(lit ? 'lit' : pressed ? 'open' : off || mode === 'lock' ? 'lock' : 'return')
			// High at the stop, low at the notch, and no lower on the way over the hump.
			const flame = lit ? 0.15 + 0.85 * clamp((x - LOW) / (FULL - LOW), 0, 1) : 0
			const locked = off || mode === 'lock'
			toy.level = flame
			toy.text = lit ? (flame > 0.7 ? 'HIGH' : flame > 0.3 ? 'MEDIUM' : 'LOW') : locked ? 'OFF' : 'IGNITE'
			toy.detail = lit
				? 'turn back: lower, then off'
				: locked
					? 'press and turn left'
					: !pressed
						? 'not lit'
						: held > 0
							? 'hold it in...'
							: 'on to the stop'
			io.sound({type: 'flame', level: flame})
		},
	}
	return toy
}

export const toys: Record<ToyId, (io: ToyIO) => Toy> = {phone, safe, musicbox, reel, windup, fortune, radio, clock, stove}
export const isToy = (id: unknown): id is ToyId => typeof id === 'string' && id in toys
