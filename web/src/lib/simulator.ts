// In-browser knob: the haptic engine plus a rotor model, speaking the same
// binary protocol as the firmware so the library code path is identical.
// Copyright 2026 Baku Hashimoto. MIT.

import {PressDetector} from './press'
import {defaultGlobals, Engine} from './engine'
import {
	FrameReader,
	Global,
	MAX_STREAM_HZ,
	Msg,
	PF,
	PROTOCOL_VERSION,
	SF,
	buildFrame,
	decodeProfile,
	decodeTriggers,
	encodeInfo,
	encodeState,
} from './protocol'
import type {Transport} from './transport'

export interface RotorModel {
	/** Rotor + knob inertia, kg m^2 */
	inertia: number
	/** Torque at ratio 1, N m */
	maxTorque: number
	/** Bearing/cogging Coulomb friction, N m */
	friction: number
	/** Viscous friction, N m s/rad */
	viscous: number
	/** Hand spring between the pointer and the rotor, N m/rad */
	handStiffness: number
	/** Hand damping, N m s/rad */
	handDamping: number
	/** Largest torque the hand applies, N m */
	handMaxTorque: number
	/** Velocity low-pass of the "sensor", s */
	velocityTf: number
	/**
	 * Extra delay between the controller's command and the torque on the rotor, s
	 * (current loop, PWM). The sensing already lags one control tick. Default 0.
	 */
	torqueDelay: number
	/**
	 * Sensor noise in the measured velocity, rad/s rms (after the low-pass).
	 * The real knob shows about 0.2 at rest; 0 turns it off.
	 */
	velocityNoise: number
}

const MAX_TORQUE = 0.035 // N m at ratio 1
const G0 = defaultGlobals()

export const defaultRotor: RotorModel = {
	// The rotor the firmware assumes by default (its rotor globals, measured on the
	// real motor). The simulated device knows its own rotor: the engine's rotor
	// globals are set from these, and setting those globals changes the rotor.
	maxTorque: MAX_TORQUE,
	inertia: G0[Global.ROTOR_INERTIA] * MAX_TORQUE, // 2.1e-5
	friction: G0[Global.ROTOR_DRAG] * MAX_TORQUE, // 1.12e-3
	viscous: G0[Global.ROTOR_DRAG_SPEED] * MAX_TORQUE, // 1.33e-4
	handStiffness: 0.4,
	handDamping: 0.004,
	handMaxTorque: 0.12,
	velocityTf: 0.005,
	torqueDelay: 0,
	velocityNoise: 0.2,
}

export interface SimulatorOptions {
	rotor?: Partial<RotorModel>
	/** Advance in real time with requestAnimationFrame. Default: when available. */
	autoRun?: boolean
}

const LOOP_HZ = 4000 // same as the firmware loop
const TICK = 1 / LOOP_HZ // control period, s
const TICKS_PER_MS = LOOP_HZ / 1000
export const SIMULATOR_HARDWARE = 0xff

export class SimulatorTransport implements Transport {
	readonly name = 'Simulator'
	onData: ((bytes: Uint8Array) => void) | null = null
	onClose: ((error?: unknown) => void) | null = null

	readonly engine = new Engine()
	readonly rotor: RotorModel
	/** LED colors last set by the host (for drawing). */
	leds: [number, number, number][] = []

	private reader = new FrameReader()
	private opened = false
	private autoRun: boolean
	private raf = 0
	private lastTime = 0
	private acc = 0

	// Rotor state
	private angle = 0
	private omega = 0
	private measuredVelocity = 0
	private noise = 0
	private seed = 0x2545f491
	private torque = 0
	private timeMs = 0

	// Hand
	private grabbed = false
	private target = 0
	private nudgeUntil = 0

	// Press
	private pressLevel = 0
	private presses = new PressDetector()
	private pressCount = 0
	private tilt: [number, number] = [0, 0]

	// Stream
	private finger = 0
	private pending: number[] = []
	private streamHz = 0
	private streamAcc = 0

	constructor(options: SimulatorOptions = {}) {
		this.rotor = {...defaultRotor, ...options.rotor}
		this.knowRotor()
		this.autoRun = options.autoRun ?? typeof requestAnimationFrame !== 'undefined'
	}

	async open(): Promise<void> {
		this.opened = true
		if (this.autoRun) {
			this.lastTime = performance.now()
			const loop = (t: number) => {
				if (!this.opened) return
				const dt = Math.min(50, t - this.lastTime)
				this.lastTime = t
				this.step(dt)
				this.raf = requestAnimationFrame(loop)
			}
			this.raf = requestAnimationFrame(loop)
		}
	}

	async close(): Promise<void> {
		this.opened = false
		if (this.raf) cancelAnimationFrame(this.raf)
		this.raf = 0
	}

	async send(bytes: Uint8Array): Promise<void> {
		if (!this.opened) throw new Error('not open')
		for (const f of this.reader.push(bytes)) this.handle(f.type, f.payload)
	}

	// ------------------------------------------------------------ user input

	/** Absolute rotor angle (rad), the frame used by grab/drag. */
	get rotorAngle(): number {
		return this.angle
	}

	/** True rotor speed, rad/s (the device only sees it through its noisy sensor). */
	get rotorSpeed(): number {
		return this.omega
	}

	/** Take hold of the knob. The hand follows `target` (absolute rotor angle). */
	grab(target = this.angle) {
		this.grabbed = true
		this.target = target
		this.nudgeUntil = 0
	}

	drag(target: number) {
		if (this.grabbed) this.target = target
	}

	release() {
		this.grabbed = false
	}

	/**
	 * A finger resting on the knob: a braking torque against whatever way it
	 * turns, in output torque units (the same as State.hand; 0.05 is a light touch).
	 */
	setFinger(torque: number) {
		this.finger = Math.max(0, torque)
	}

	get isGrabbed(): boolean {
		return this.grabbed
	}

	/** Turn by a small amount and let go (mouse wheel). */
	nudge(delta: number) {
		if (!this.grabbed || this.nudgeUntil === 0) this.target = this.angle
		this.grabbed = true
		this.target += delta
		this.nudgeUntil = this.timeMs + 140
	}

	/** Push the knob: 0 = untouched, 1 = calibrated press. */
	setPress(level: number) {
		this.pressLevel = Math.max(0, level)
	}

	/** Push the knob over to a side, -1..1: positive = to the right, and away from the USB side. */
	setTilt(x: number, y: number) {
		this.tilt = [x, y]
	}

	// ------------------------------------------------------------ simulation

	/**
	 * The torque the motor puts out each control tick (LOOP_HZ), and where the
	 * knob passed into another detent (the speed there, rad/s; 0 elsewhere),
	 * handed over in batches at the end of every step: what a page needs to play
	 * the motor as a sound. Costs nothing while unset.
	 */
	onTorque: ((torque: Float32Array, crossings: Float32Array, rate: number) => void) | null = null
	private tap: number[] = []
	private tapCross: number[] = []
	private tapIndex = 0

	/** Advance the simulation by `ms` of simulated time. */
	step(ms: number) {
		this.acc += ms
		while (this.acc >= 1) {
			this.acc -= 1
			this.tick()
		}
		if (this.onTorque && this.tap.length) {
			this.onTorque(Float32Array.from(this.tap), Float32Array.from(this.tapCross), LOOP_HZ)
			this.tap.length = this.tapCross.length = 0
		}
	}

	private get sensedVelocity() {
		return this.measuredVelocity + this.noise
	}

	/** Deterministic (seeded) standard normal sample, so tests repeat exactly. */
	private gaussian() {
		let sum = 0
		for (let i = 0; i < 4; i++) {
			this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
			sum += this.seed / 4294967296
		}
		return (sum - 2) * Math.sqrt(3) // sum of 4 uniforms: variance 1/3
	}

	private tick() {
		const r = this.rotor
		const e = this.engine

		if (this.nudgeUntil && this.timeMs >= this.nudgeUntil) {
			this.grabbed = false
			this.nudgeUntil = 0
		}

		const h = TICK
		for (let i = 0; i < TICKS_PER_MS; i++) {
			// Controller: one tick of sensing delay, filtered velocity.
			e.setPress(this.pressLevel)
			this.torque = e.update(this.angle, this.sensedVelocity, TICK)
			let applied = this.torque
			const lag = Math.round(r.torqueDelay / TICK)
			if (lag > 0) {
				this.pending.push(this.torque)
				applied = this.pending.length > lag ? this.pending.shift()! : 0
			}
			if (this.onTorque) {
				this.tap.push(applied)
				const index = e.index
				this.tapCross.push(index !== this.tapIndex ? Math.abs(this.omega) : 0)
				this.tapIndex = index
			}
			let t = applied * r.maxTorque - r.viscous * this.omega
			if (this.grabbed) {
				const hand = r.handStiffness * (this.target - this.angle) - r.handDamping * this.omega
				t += Math.max(-r.handMaxTorque, Math.min(r.handMaxTorque, hand))
			}
			// Coulomb friction with sticking. A finger laid on the knob adds to it.
			const friction = r.friction + this.finger * r.maxTorque
			if (Math.abs(this.omega) < 1e-3 && Math.abs(t) <= friction) {
				this.omega = 0
			} else {
				const fr = this.omega !== 0 ? Math.sign(this.omega) : Math.sign(t)
				const before = this.omega
				this.omega += ((t - fr * friction) / r.inertia) * h
				// Friction cannot reverse the motion within a substep.
				if (before !== 0 && Math.sign(this.omega) !== Math.sign(before) && Math.abs(t) <= friction)
					this.omega = 0
			}
			this.angle += this.omega * h
			const alpha = TICK / (r.velocityTf + TICK)
			this.measuredVelocity += (this.omega - this.measuredVelocity) * alpha
			if (r.velocityNoise > 0) {
				// White noise through the same low-pass, scaled to the requested rms.
				const white = this.gaussian() * (r.velocityNoise / Math.sqrt(alpha / (2 - alpha)))
				this.noise += (white - this.noise) * alpha
			} else this.noise = 0
		}

		// Press detection with hysteresis and local clicks.
		const th = e.global(Global.PRESS_THRESHOLD)
		const c = e.profile
		const biphasic = (c.flags & PF.PRESS_ONE_SIDED) === 0
		const event = this.presses.update(this.pressLevel, th, 0.001)
		if (event === 'down' || event === 'again') {
			this.pressCount = (this.pressCount + 1) & 0xff
			if (c.pressClickAmp > 0) e.pulse(c.pressClickAmp, c.pressClickMs, biphasic)
		} else if (event === 'up') {
			if (c.releaseClickAmp > 0) e.pulse(c.releaseClickAmp, c.releaseClickMs, biphasic)
		}

		this.timeMs++
		if (this.streamHz > 0) {
			this.streamAcc += this.streamHz / 1000
			if (this.streamAcc >= 1) {
				this.streamAcc -= 1
				this.emitState()
			}
		}
	}

	private emit(type: number, payload?: Uint8Array) {
		this.onData?.(buildFrame(type, payload))
	}

	private emitState() {
		const e = this.engine
		this.emit(
			Msg.STATE,
			encodeState({
				millis: this.timeMs,
				angle: e.angle,
				rawAngle: e.rawAngle,
				velocity: e.resting ? 0 : this.sensedVelocity,
				torque: this.torque,
				press: this.pressLevel,
				index: e.index,
				flags: e.flags | SF.CALIBRATED | SF.STRAIN_OK | (this.presses.pressed ? SF.PRESSED : 0) | (e.resting ? SF.RESTING : 0),
				pressCount: this.pressCount,
				profileId: e.profile.profileId,
				triggers: e.triggers,
				hand: e.hand,
				tiltX: this.tilt[0],
				tiltY: this.tilt[1],
			})
		)
	}

	private sendInfo() {
		this.emit(
			Msg.INFO,
			encodeInfo({
				protocolVersion: PROTOCOL_VERSION,
				hardware: SIMULATOR_HARDWARE,
				fwMajor: 0,
				fwMinor: 1,
				flags: SF.CALIBRATED | SF.STRAIN_OK,
				numLeds: 8,
				loopHz: LOOP_HZ,
				globals: this.engine.globals,
			})
		)
	}

	/** The device's rotor globals, from the rotor as it is (what a measurement finds). */
	private knowRotor() {
		const r = this.rotor
		this.engine.setGlobal(Global.ROTOR_INERTIA, r.inertia / r.maxTorque)
		this.engine.setGlobal(Global.ROTOR_DRAG, r.friction / r.maxTorque)
		this.engine.setGlobal(Global.ROTOR_DRAG_SPEED, r.viscous / r.maxTorque)
	}

	private log(msg: string) {
		this.emit(Msg.LOG, new TextEncoder().encode(msg))
	}

	private handle(type: number, payload: Uint8Array) {
		const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
		switch (type) {
			case Msg.SET_PROFILE: {
				const d = decodeProfile(payload)
				if (!d) return
				const ok = this.engine.setProfile(d.profile, this.angle)
				if (ok && d.profile.flags & PF.COLOR) this.leds = new Array(8).fill(d.profile.color)
				this.emit(Msg.ACK, new Uint8Array([d.nonce, ok ? 0 : 1]))
				if (!ok) this.log('Ignoring invalid profile')
				break
			}
			case Msg.GET_INFO:
				this.sendInfo()
				break
			case Msg.SET_STREAM:
				if (payload.length >= 2) this.streamHz = Math.min(MAX_STREAM_HZ, v.getUint16(0, true))
				// Ready at once, unlike the knob, whose motor starts a while after it answers: a state now says so.
				if (this.streamHz > 0) this.emitState()
				break
			case Msg.PULSE:
				if (payload.length >= 8) this.engine.pulse(v.getFloat32(0, true), v.getFloat32(4, true), !(payload.length >= 9 && payload[8] === 1))
				break
			case Msg.SET_FORCE:
				if (payload.length >= 4) this.engine.setForce(v.getFloat32(0, true), payload.length >= 8 ? v.getFloat32(4, true) : 100)
				break
			case Msg.SET_TRIGGERS:
				this.engine.setTriggers(decodeTriggers(payload))
				break
			case Msg.SET_LEDS: {
				if (payload.length < 1) return
				const n = Math.min(payload[0], Math.floor((payload.length - 1) / 3))
				this.leds = []
				for (let i = 0; i < n; i++)
					this.leds.push([payload[1 + i * 3], payload[2 + i * 3], payload[3 + i * 3]])
				break
			}
			case Msg.CALIBRATE:
				if (payload[0] === 4) {
					// "Measure" the rotor: the simulator knows it exactly.
					this.knowRotor()
					const g = (id: number) => this.engine.global(id)
					this.log(
						`Simulator: rotor measured: inertia ${g(Global.ROTOR_INERTIA).toFixed(5)}, drag ${g(Global.ROTOR_DRAG).toFixed(4)} + ${g(Global.ROTOR_DRAG_SPEED).toFixed(5)} per rad/s`
					)
					this.sendInfo()
					break
				}
				if (payload[0] === 5) {
					this.log('Simulator: rotor values stored (until the page reloads)')
					break
				}
				this.log(
					payload[0] === 3
						? 'Simulator: motor diagnosis: nothing to measure'
						: payload[0] === 0
							? 'Simulator: motor calibration is not needed'
						: 'Simulator: strain calibration is not needed'
				)
				break
			case Msg.PERSIST:
				// Nothing outlives the page here.
				if (payload.length >= 1) this.emit(Msg.ACK, new Uint8Array([payload[0], 0]))
				break
			case Msg.SET_GLOBAL:
				if (payload.length >= 6) {
					this.engine.setGlobal(payload[1], v.getFloat32(2, true))
					// Rotor globals describe the rotor: here they are the rotor.
					const r = this.rotor
					if (payload[1] === Global.ROTOR_INERTIA) r.inertia = Math.max(1e-7, this.engine.global(payload[1]) * r.maxTorque)
					if (payload[1] === Global.ROTOR_DRAG) r.friction = this.engine.global(payload[1]) * r.maxTorque
					if (payload[1] === Global.ROTOR_DRAG_SPEED) r.viscous = this.engine.global(payload[1]) * r.maxTorque
					this.emit(Msg.ACK, new Uint8Array([payload[0], 0]))
				}
				break
		}
	}
}
