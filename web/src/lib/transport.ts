import {probe} from './probe'
// Transports carry raw protocol bytes between the library and a device.
// Copyright 2026 Baku Hashimoto. MIT.

/**
 * A byte pipe. The library does all framing, so a transport only moves bytes
 * (WebHID reports or Web Serial for the Detent Dial board, Web Serial for the
 * SmartKnob view_base, or the in-browser simulator).
 */
export interface Transport {
	readonly name: string
	open(): Promise<void>
	close(): Promise<void>
	send(bytes: Uint8Array): Promise<void>
	/** Set by the library. Called with every chunk of received bytes. */
	onData: ((bytes: Uint8Array) => void) | null
	/** Set by the library. Called when the link drops on its own. */
	onClose: ((error?: unknown) => void) | null
}

export const DEFAULT_BAUD_RATE = 230400

/** The Detent Dial board's own USB port (Espressif's vendor id), next to its HID reports. */
export const KNOB_SERIAL_FILTER = {usbVendorId: 0x303a}

export interface WebSerialOptions {
	baudRate?: number
	/** Use this port instead of showing the chooser. */
	port?: SerialPort
	/**
	 * Reuse a port the user granted earlier (navigator.serial.getPorts(), matching
	 * `filters` if given) and only show the chooser when there is none. Handy when
	 * disconnecting and reconnecting often, e.g. to reflash the firmware.
	 */
	reuseGranted?: boolean
	filters?: SerialPortFilter[]
}

/**
 * Web Serial: the Detent Dial board where there is no WebHID (Chrome on Android), and
 * the SmartKnob view_base. The SmartKnob view_base talks through a CH340 at 230400 8N1 (the
 * macOS CH340 driver corrupts data at 460800 and above).
 */
export class WebSerialTransport implements Transport {
	readonly name = 'Web Serial'
	onData: ((bytes: Uint8Array) => void) | null = null
	onClose: ((error?: unknown) => void) | null = null

	private port: SerialPort | null = null
	private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
	private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
	private closing = false
	private readLoop: Promise<void> | null = null

	constructor(private options: WebSerialOptions = {}) {}

	private async grantedPort(): Promise<SerialPort | null> {
		const filters = this.options.filters
		const ports = (await navigator.serial.getPorts()).filter(p => {
			if (!filters?.length) return true
			const i = p.getInfo()
			return filters.some(
				f =>
					(f.usbVendorId === undefined || f.usbVendorId === i.usbVendorId) &&
					(f.usbProductId === undefined || f.usbProductId === i.usbProductId)
			)
		})
		return ports[0] ?? null
	}

	static get supported(): boolean {
		return typeof navigator !== 'undefined' && 'serial' in navigator
	}

	/** USB ids of the open port (to prefer the same device next time), or null. */
	get portInfo(): SerialPortInfo | null {
		return this.port?.getInfo() ?? null
	}

	async open(): Promise<void> {
		if (this.port) return // already open (opened ahead of DetentDial.connect)
		if (!WebSerialTransport.supported) throw new Error('Web Serial is not available in this browser')
		const port =
			this.options.port ??
			(this.options.reuseGranted ? await this.grantedPort() : null) ??
			(await navigator.serial.requestPort({filters: this.options.filters}))
		await port.open({
			baudRate: this.options.baudRate ?? DEFAULT_BAUD_RATE,
			dataBits: 8,
			stopBits: 1,
			parity: 'none',
			flowControl: 'none',
			bufferSize: 4096,
		})
		// Behind a CH340 keep both lines released: the ESP32 auto-reset circuit enters
		// the bootloader or resets when DTR and RTS differ. The board's own USB port has
		// no such circuit, and it only sends while DTR says that somebody listens.
		const native = port.getInfo().usbVendorId === KNOB_SERIAL_FILTER.usbVendorId
		try {
			await port.setSignals({dataTerminalReady: native, requestToSend: false})
		} catch {
			// Some adapters do not support signals; nothing to do.
		}
		this.port = port
		this.closing = false
		this.writer = port.writable!.getWriter()
		this.readLoop = this.read(port)
	}

	private async read(port: SerialPort) {
		let lastError: unknown
		// Streams that end or fail without data in between, in a row. A stream
		// that fails at once again and again would otherwise spin on promises
		// alone, never letting a timer or a frame run: the page freezes.
		let barren = 0
		try {
			while (port.readable && !this.closing) {
				this.reader = port.readable.getReader()
				let got = false
				try {
					for (;;) {
						const {value, done} = await this.reader.read()
						probe(done ? 'serial.done' : value?.length ? 'serial.read' : 'serial.empty')
						if (done) break
						if (!value || !value.length) continue
						got = true
						try {
							this.onData?.(value)
						} catch (e) {
							// A bug in a handler is not a broken link: report it and read on.
							console.error(e)
						}
					}
				} catch (e) {
					// Framing or overrun errors: the stream is recreated on the next loop.
					// A lost device ends up here too, so keep the text for onClose.
					lastError = e
					probe('serial.error')
				} finally {
					this.reader.releaseLock()
					this.reader = null
				}
				barren = got ? 0 : barren + 1
				if (barren >= 50) break // about a second of nothing but errors: give up as lost
				await new Promise(r => setTimeout(r, 20))
			}
		} finally {
			if (!this.closing) {
				this.closing = true
				try {
					this.writer?.releaseLock()
					await port.close()
				} catch {
					// already gone
				}
				this.port = null
				this.onClose?.(lastError)
			}
		}
	}

	async send(bytes: Uint8Array): Promise<void> {
		if (!this.writer) throw new Error('not open')
		probe('serial.write')
		await this.writer.write(bytes)
	}

	async close(): Promise<void> {
		if (!this.port || this.closing) return
		this.closing = true
		try {
			await this.reader?.cancel()
		} catch {
			// ignore
		}
		await this.readLoop
		try {
			this.writer?.releaseLock()
		} catch {
			// ignore
		}
		this.writer = null
		try {
			await this.port.close()
		} catch {
			// ignore
		}
		this.port = null
	}
}
