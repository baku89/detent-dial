// DetentDial: the device object. Framing, acks and events over any Transport.
// Copyright 2026 Baku Hashimoto. MIT.

import {probe} from './probe'
import {toWire, type Profile} from './profile'
import {
	PROTOCOL_VERSION,
	FrameReader,
	Msg,
	decodeAck,
	decodeInfo,
	decodeLog,
	decodePower,
	type Power,
	decodeState,
	frameCalibrate,
	frameSetLabel,
	frameGetInfo,
	framePulse,
	frameSetForce,
	frameSetTriggers,
	framePersist,
	frameSetGlobal,
	frameSetLeds,
	frameSetProfile,
	frameSetStream,
	type Info,
	type RGB,
	type State,
	type Trigger,
	type WireProfile,
} from './protocol'
import type {Transport} from './transport'

export interface DialEvents {
	state: State
	log: string
	info: Info
	power: Power
	connect: Transport
	/** `lost`: the transport closed by itself (unplugged, reset, brown-out), with its last error if any. */
	disconnect: {reason: 'closed' | 'lost'; error?: string}
	/** State.pressCount changed. */
	press: State
	/** State.index changed. */
	index: State
	/**
	 * An angle trigger fired (see setTriggers). One event per fire, also when
	 * several fired between two states; `index` is the list position of the last
	 * one that fired by then.
	 */
	trigger: {index: number; state: State}
}

type Listener<T> = (payload: T) => void

export interface DialOptions {
	/** State stream rate requested on connect. Default 100 Hz (max 400). */
	streamHz?: number
	/**
	 * How long connect() keeps asking for the device info. Opening the serial
	 * port resets the ESP32 (on macOS at least) and the firmware needs about
	 * 2.5 s before it answers. Default 5000 ms.
	 */
	bootTimeoutMs?: number
	/** Interval between GET_INFO attempts while waiting for the boot. Default 300 ms. */
	bootPollMs?: number
	ackTimeoutMs?: number
	retries?: number
}

export class DetentDial {
	transport: Transport | null = null
	/** Latest state received. */
	state: State | null = null
	info: Info | null = null
	/** The LED color the knob has kept, also across a restart. Known once connected; null: it has none, or its firmware does not say. */
	color: RGB | null = null
	/** Wire profile last acknowledged by the device. */
	wireProfile: WireProfile | null = null

	private listeners: {[K in keyof DialEvents]?: Set<Listener<DialEvents[K]>>} = {}
	private reader = new FrameReader()
	private nonce = Math.floor(Math.random() * 256)
	private pending = new Map<number, (status: number) => void>()
	private infoWaiters: ((info: Info) => void)[] = []
	private streamHz: number
	private ackTimeoutMs: number
	private retries: number
	private bootTimeoutMs: number
	private bootPollMs: number
	private profileSeq = 0

	constructor(options: DialOptions = {}) {
		this.streamHz = options.streamHz ?? 100
		this.ackTimeoutMs = options.ackTimeoutMs ?? 300
		this.retries = options.retries ?? 3
		this.bootTimeoutMs = options.bootTimeoutMs ?? 5000
		this.bootPollMs = options.bootPollMs ?? 300
	}

	get connected(): boolean {
		return this.transport !== null
	}

	on<K extends keyof DialEvents>(event: K, fn: Listener<DialEvents[K]>): () => void {
		const set = ((this.listeners[event] as Set<Listener<DialEvents[K]>> | undefined) ??= new Set())
		;(this.listeners as Record<string, unknown>)[event] = set
		set.add(fn)
		return () => set.delete(fn)
	}

	private emit<K extends keyof DialEvents>(event: K, payload: DialEvents[K]) {
		const set = this.listeners[event] as Set<Listener<DialEvents[K]>> | undefined
		if (set) for (const fn of [...set]) fn(payload)
	}

	/**
	 * Open the transport, wait until the device answers GET_INFO (polling while
	 * it boots), start the state stream and wait for its first state. Rejects,
	 * with the transport closed, when no info arrives within `bootTimeoutMs`.
	 *
	 * The firmware answers GET_INFO as soon as it boots, but takes a profile only
	 * once its motor runs, a second or two later (opening the port resets it).
	 * States come from the running motor, so once one has arrived, a profile sent
	 * next is acknowledged at once.
	 */
	async connect(transport: Transport): Promise<void> {
		if (this.transport) await this.disconnect()
		this.reader = new FrameReader()
		transport.onData = bytes => this.receive(bytes)
		transport.onClose = error => this.dropped(transport, error)
		await transport.open()
		this.transport = transport
		this.state = null
		this.info = null
		this.color = null
		this.wireProfile = null
		this.emit('connect', transport)
		const deadline = Date.now() + this.bootTimeoutMs
		for (;;) {
			try {
				await this.getInfo(this.bootPollMs)
				break
			} catch {
				if (this.transport !== transport) throw new Error('disconnected')
				if (Date.now() >= deadline) {
					await this.disconnect()
					throw new Error('the device did not answer (is the Detent Dial firmware flashed?)')
				}
			}
		}
		await this.setStream(this.streamHz)
		if (this.streamHz > 0) await this.firstState(Date.now() + this.bootTimeoutMs)
	}

	/** Resolves with the first state, or at `until` without one (old firmware, a stalled motor: not worth failing for). */
	private firstState(until: number): Promise<void> {
		// connect() cleared it: one here has come since.
		if (this.state) return Promise.resolve()
		return new Promise((resolve, reject) => {
			const done = (error?: Error) => {
				clearTimeout(timer)
				offState()
				offGone()
				if (error) reject(error)
				else resolve()
			}
			const timer = setTimeout(() => done(), Math.max(0, until - Date.now()))
			const offState = this.on('state', () => done())
			const offGone = this.on('disconnect', () => done(new Error('disconnected')))
		})
	}

	async disconnect(): Promise<void> {
		const t = this.transport
		if (!t) return
		this.transport = null
		try {
			await t.send(frameSetStream(0))
		} catch {
			// ignore
		}
		t.onData = null
		t.onClose = null
		await t.close()
		this.failPending()
		this.emit('disconnect', {reason: 'closed'})
	}

	private dropped(t: Transport, error?: unknown) {
		if (this.transport !== t) return
		this.transport = null
		this.failPending()
		this.emit('disconnect', {reason: 'lost', error: error === undefined ? undefined : String((error as Error)?.message ?? error)})
	}

	private failPending() {
		for (const resolve of this.pending.values()) resolve(-1)
		this.pending.clear()
	}

	private async send(frame: Uint8Array) {
		if (!this.transport) throw new Error('not connected')
		probe('send')
		await this.transport.send(frame)
	}

	private receive(bytes: Uint8Array) {
		for (const f of this.reader.push(bytes)) {
			probe('frame.' + f.type)
			switch (f.type) {
				case Msg.STATE: {
					const s = decodeState(f.payload)
					if (!s) break
					const prev = this.state
					this.state = s
					this.emit('state', s)
					if (prev && prev.pressCount !== s.pressCount) this.emit('press', s)
					if (prev && prev.index !== s.index && prev.profileId === s.profileId) this.emit('index', s)
					if (prev) for (let n = (s.triggers - prev.triggers) & 0x0f; n > 0; n--) this.emit('trigger', {index: s.triggers >> 4, state: s})
					break
				}
				case Msg.ACK: {
					const a = decodeAck(f.payload)
					if (!a) break
					const resolve = this.pending.get(a.nonce)
					if (resolve) {
						this.pending.delete(a.nonce)
						resolve(a.status)
					}
					break
				}
				case Msg.LOG:
					this.emit('log', decodeLog(f.payload))
					break
				case Msg.COLOR:
					if (f.payload.length >= 3) this.color = [f.payload[0], f.payload[1], f.payload[2]]
					break
				case Msg.POWER: {
					const p = decodePower(f.payload)
					if (p) this.emit('power', p)
					break
				}
				case Msg.INFO: {
					const info = decodeInfo(f.payload)
					if (!info) break
					this.info = info
					this.emit('info', info)
					for (const w of this.infoWaiters.splice(0)) w(info)
					break
				}
			}
		}
	}

	private nextNonce(): number {
		this.nonce = (this.nonce + 1) & 0xff
		return this.nonce
	}

	/** Send a frame carrying `nonce` and wait for its ack, retrying on timeout. */
	private async sendAcked(build: (nonce: number) => Uint8Array): Promise<void> {
		let lastError = 'no ack'
		for (let attempt = 0; attempt <= this.retries; attempt++) {
			const nonce = this.nextNonce()
			const status = await new Promise<number | null>((resolve, reject) => {
				const timer = setTimeout(() => {
					this.pending.delete(nonce)
					resolve(null)
				}, this.ackTimeoutMs)
				this.pending.set(nonce, s => {
					clearTimeout(timer)
					resolve(s)
				})
				this.send(build(nonce)).catch(e => {
					clearTimeout(timer)
					this.pending.delete(nonce)
					reject(e)
				})
			})
			if (status === 0) return
			if (status === -1) throw new Error('disconnected')
			if (status !== null) throw new Error(`device rejected the request (status ${status})`)
			lastError = `no ack after ${attempt + 1} attempts`
		}
		throw new Error(lastError)
	}

	/**
	 * Apply a profile. Resolves when the device acknowledges it. A newer call
	 * supersedes an older one that is still waiting.
	 */
	async setProfile(profile: Profile | WireProfile): Promise<WireProfile> {
		const wire = 'table' in profile ? profile : toWire(profile)
		const seq = ++this.profileSeq
		// Firmware that still speaks protocol 1 gets the old 80-byte header (no free-wheel, fade or buzz).
		const version = this.info?.protocolVersion ?? PROTOCOL_VERSION
		await this.sendAcked(nonce => frameSetProfile(wire, nonce, Math.min(version, PROTOCOL_VERSION)))
		if (seq === this.profileSeq) this.wireProfile = wire
		return wire
	}

	async setGlobal(id: number, value: number): Promise<void> {
		await this.sendAcked(nonce => frameSetGlobal(nonce, id, value))
		if (this.info && id < this.info.globals.length) this.info.globals[id] = value
	}

	/**
	 * Keep the current feel on the knob: the last profile (with its body color) and
	 * the globals set so far are written to its flash and come back at power on.
	 * Nothing is stored otherwise, so call it when the feel is one worth keeping
	 * (not for every step of a slider drag or an animation). Resolves once written;
	 * a profile sent just before is included. Needs protocol 8.
	 */
	async persist(): Promise<void> {
		const version = this.info?.protocolVersion ?? PROTOCOL_VERSION
		if (version < 8) throw new Error(`the firmware cannot store a feel (protocol ${version}, needs 8)`)
		await this.sendAcked(nonce => framePersist(nonce))
	}

	async setStream(rateHz: number): Promise<void> {
		this.streamHz = rateHz
		await this.send(frameSetStream(rateHz))
	}

	/** Biphasic torque pulse (a click). */
	/** A torque pulse: +amp then -amp over `durationMs`, or one-sided (amp throughout). */
	async pulse(amplitude: number, durationMs = 6, oneSided = false): Promise<void> {
		await this.send(framePulse(amplitude, durationMs, oneSided))
	}

	/**
	 * A torque (ratio, at most MAX_HOST_FORCE either way) added to the feel: for
	 * pulls that change slowly. It eases back to 0 unless it is sent again within
	 * `holdMs` (default 100, at most 2000), so stream it while it should last.
	 */
	async setForce(torque: number, holdMs?: number): Promise<void> {
		await this.send(frameSetForce(torque, holdMs))
	}

	/**
	 * Pulses the device fires by itself when the knob crosses an angle (frame of
	 * State.rawAngle; at most MAX_TRIGGERS; an empty list clears them). They land
	 * on the spot at any speed, and each fire comes back as a 'trigger' event.
	 */
	async setTriggers(list: readonly Trigger[]): Promise<void> {
		await this.send(frameSetTriggers(list))
	}

	async setLeds(colors: RGB[]): Promise<void> {
		await this.send(frameSetLeds(colors))
	}

	/**
	 * Text for a board with a display (Info.flags & SF.DISPLAY): the feel name
	 * (Label.NAME) or the value readout (Label.VALUE). Folded to ASCII, 31
	 * characters at most. The device falls back to its own readout when no value
	 * text arrives for 700 ms, so keep sending it. Boards without a display ignore it.
	 */
	async setLabel(kind: number, text: string): Promise<void> {
		await this.send(frameSetLabel(kind, text))
	}

	/** what: Calibrate.MOTOR | STRAIN_TARE | STRAIN_PRESSED | MOTOR_DIAGNOSE | ROTOR_MEASURE | ROTOR_STORE */
	async calibrate(what: number): Promise<void> {
		await this.send(frameCalibrate(what))
	}

	async getInfo(timeoutMs = 500): Promise<Info> {
		const p = new Promise<Info>((resolve, reject) => {
			const timer = setTimeout(() => {
				const i = this.infoWaiters.indexOf(done)
				if (i >= 0) this.infoWaiters.splice(i, 1)
				reject(new Error('no info'))
			}, timeoutMs)
			const done = (info: Info) => {
				clearTimeout(timer)
				resolve(info)
			}
			this.infoWaiters.push(done)
		})
		await this.send(frameGetInfo())
		return p
	}
}
