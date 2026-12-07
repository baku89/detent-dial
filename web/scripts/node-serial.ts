// Node transport over the `serialport` package, for scripts and tests against
// the real knob. Same Transport interface as WebSerialTransport.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {SerialPort} from 'serialport'

import {DEFAULT_BAUD_RATE, type Transport} from '../src/lib/transport'

export class NodeSerialTransport implements Transport {
	readonly name: string
	onData: ((bytes: Uint8Array) => void) | null = null
	onClose: (() => void) | null = null
	private port: SerialPort | null = null

	constructor(
		private path: string,
		private baudRate = DEFAULT_BAUD_RATE
	) {
		this.name = `${path} @ ${baudRate}`
	}

	open(): Promise<void> {
		return new Promise((resolve, reject) => {
			const port = new SerialPort({path: this.path, baudRate: this.baudRate, autoOpen: false})
			port.on('data', (b: Buffer) => this.onData?.(new Uint8Array(b)))
			port.on('close', () => {
				this.port = null
				this.onClose?.()
			})
			port.open(err => {
				if (err) return reject(err)
				this.port = port
				// Release the auto-reset lines so the ESP32 runs.
				port.set({dtr: false, rts: false}, () => resolve())
			})
		})
	}

	close(): Promise<void> {
		return new Promise(resolve => {
			const port = this.port
			if (!port) return resolve()
			this.onClose = null
			port.close(() => resolve())
		})
	}

	send(bytes: Uint8Array): Promise<void> {
		return new Promise((resolve, reject) => {
			if (!this.port) return reject(new Error('port is closed'))
			this.port.write(bytes, err => (err ? reject(err) : this.port?.drain(() => resolve())))
		})
	}
}
