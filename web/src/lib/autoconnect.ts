// Connects to an already granted serial port by itself, and again after it drops.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

/** USB ids of a port, as SerialPort.getInfo() gives them. */
export interface PortId {
	usbVendorId?: number
	usbProductId?: number
}

/** The part of navigator.serial this needs (so a test can pass a fake). */
export interface SerialLike<P> {
	getPorts(): Promise<P[]>
	addEventListener(type: 'connect', listener: () => void): void
	removeEventListener(type: 'connect', listener: () => void): void
}

/**
 * - `off`: switched off
 * - `paused`: the user disconnected; nothing happens until they connect again
 * - `waiting`: no granted port is there (or the next try is scheduled)
 * - `connecting`, `connected`
 * - `released`: told to keep its hands off the port (someone is flashing)
 */
export type AutoConnectState = 'off' | 'paused' | 'waiting' | 'connecting' | 'connected' | 'released'

export interface AutoConnectOptions<P extends {getInfo(): PortId}> {
	serial: SerialLike<P>
	/** Open the port and bring the device up. Reject when it does not work. */
	open(port: P): Promise<void>
	/** Close the port if it is open (called on release). */
	close(): Promise<void>
	/** The device used last time: a granted port with these ids is taken first. */
	preferred?: () => PortId | null
	/** Default true. */
	enabled?: boolean
	/** Delays between tries in ms; the last one repeats. Default 1 s, 2 s, 5 s. */
	backoff?: number[]
	onState?: (state: AutoConnectState) => void
}

/** The granted port to use: the one with the preferred ids, else the first. */
export function pickPort<P extends {getInfo(): PortId}>(ports: P[], preferred?: PortId | null): P | null {
	if (preferred && preferred.usbVendorId !== undefined) {
		const same = ports.find(p => {
			const i = p.getInfo()
			return i.usbVendorId === preferred.usbVendorId && i.usbProductId === preferred.usbProductId
		})
		if (same) return same
	}
	return ports[0] ?? null
}

/**
 * The state machine only: it never shows a port chooser, so the first
 * connection still needs a click (WebSerialTransport). Tell it what happens
 * outside with `adopt()` (connected by hand), `pause()` (disconnected by
 * hand) and `lost()` (the link dropped).
 */
export class AutoConnect<P extends {getInfo(): PortId}> {
	private enabled: boolean
	private paused = false
	private released = false
	private started = false
	private link: 'none' | 'connecting' | 'connected' = 'none'
	private tries = 0
	private timer: ReturnType<typeof setTimeout> | null = null
	private last: AutoConnectState | null = null
	private backoff: number[]
	private plugged = () => {
		this.tries = 0
		this.kick(0)
	}

	constructor(private options: AutoConnectOptions<P>) {
		this.enabled = options.enabled ?? true
		this.backoff = options.backoff?.length ? options.backoff : [1000, 2000, 5000]
	}

	get state(): AutoConnectState {
		if (this.released) return 'released'
		if (this.link !== 'none') return this.link
		if (!this.enabled) return 'off'
		return this.paused ? 'paused' : 'waiting'
	}

	/** Start watching: connects at once when a granted port is there. */
	start() {
		if (this.started) return
		this.started = true
		this.options.serial.addEventListener('connect', this.plugged)
		this.changed()
		this.kick(0)
	}

	stop() {
		if (!this.started) return
		this.started = false
		this.options.serial.removeEventListener('connect', this.plugged)
		this.cancel()
	}

	/** The toggle. Switching it on also ends a pause. Switching it off leaves an open link alone. */
	setEnabled(on: boolean) {
		this.enabled = on
		if (on) this.paused = false
		else this.cancel()
		this.tries = 0
		this.changed()
		this.kick(0)
	}

	/** The user disconnected by hand: stay away until they connect again. */
	pause() {
		this.paused = true
		this.link = 'none'
		this.cancel()
		this.changed()
	}

	/** The user connected by hand. */
	adopt() {
		this.paused = false
		this.link = 'connected'
		this.tries = 0
		this.cancel()
		this.changed()
	}

	/** The link dropped by itself: try again, with backoff. */
	lost() {
		if (this.link === 'connecting') return // the running try reports for itself
		this.link = 'none'
		this.tries = 0
		this.changed()
		this.retry()
	}

	/** Keep away from the port (true: closes it at once) or come back (false). */
	async setReleased(on: boolean) {
		if (on === this.released) return
		this.released = on
		if (on) {
			this.cancel()
			const connecting = this.link === 'connecting'
			if (!connecting) this.link = 'none'
			this.changed()
			if (!connecting) await this.options.close() // a running try closes when it lands
		} else {
			this.tries = 0
			this.changed()
			this.kick(0)
		}
	}

	private get wanted() {
		return this.started && this.enabled && !this.paused && !this.released && this.link === 'none'
	}

	private cancel() {
		if (this.timer !== null) clearTimeout(this.timer)
		this.timer = null
	}

	private kick(delay: number) {
		this.cancel()
		if (!this.wanted) return
		this.timer = setTimeout(() => {
			this.timer = null
			void this.attempt()
		}, delay)
	}

	private retry() {
		this.kick(this.backoff[Math.min(this.tries, this.backoff.length - 1)])
		this.tries++
	}

	private async attempt() {
		if (!this.wanted) return
		let port: P | null = null
		try {
			port = pickPort(await this.options.serial.getPorts(), this.options.preferred?.())
		} catch {
			// no permission to ask: the same as no port
		}
		// No granted port: the 'connect' event tells when one is plugged in.
		if (!port || !this.wanted) return
		this.link = 'connecting'
		this.changed()
		let ok = true
		try {
			await this.options.open(port)
		} catch {
			ok = false
		}
		// Released, paused or switched off while it was opening: let go again.
		const keep = ok && !this.released && !this.paused
		this.link = keep ? 'connected' : 'none'
		if (keep) this.tries = 0
		this.changed()
		if (ok && !keep) await this.options.close().catch(() => {})
		if (!ok) this.retry()
	}

	private changed() {
		const s = this.state
		if (s === this.last) return
		this.last = s
		this.options.onState?.(s)
	}
}
