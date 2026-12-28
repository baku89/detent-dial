// WebUSB transport for the Detent Dial board: its USB serial port (CDC ACM) driven from the page.
// For Chrome on Android. On a computer the system's own driver holds the port, and claiming it fails.
// Copyright 2026 Baku Hashimoto. MIT.
import type {PortId, SerialLike} from './autoconnect'
import {probe} from './probe'
import {KNOB_SERIAL_FILTER, type Transport} from './transport'

/** The parts of WebUSB used here. */
export interface UsbDevice {
	readonly vendorId: number
	readonly productId: number
	readonly opened: boolean
	readonly configuration: {interfaces: UsbInterface[]} | null
	open(): Promise<void>
	close(): Promise<void>
	selectConfiguration(n: number): Promise<void>
	claimInterface(n: number): Promise<void>
	controlTransferOut(setup: {requestType: 'class'; recipient: 'interface'; request: number; value: number; index: number}, data?: Uint8Array<ArrayBuffer>): Promise<{status?: string}>
	transferIn(endpoint: number, length: number): Promise<{status?: string; data?: DataView}>
	transferOut(endpoint: number, data: Uint8Array<ArrayBuffer>): Promise<{status?: string}>
	clearHalt(direction: 'in' | 'out', endpoint: number): Promise<void>
}
interface UsbInterface {
	interfaceNumber: number
	alternates: {interfaceClass: number; endpoints: {endpointNumber: number; direction: 'in' | 'out'; type: string}[]}[]
}
interface Usb {
	getDevices(): Promise<UsbDevice[]>
	requestDevice(options: {filters: {vendorId: number}[]}): Promise<UsbDevice>
	addEventListener(type: 'connect' | 'disconnect', listener: (e: {device: UsbDevice}) => void): void
	removeEventListener(type: 'connect' | 'disconnect', listener: (e: {device: UsbDevice}) => void): void
}
const usb = () => (navigator as unknown as {usb: Usb}).usb

const VENDOR = KNOB_SERIAL_FILTER.usbVendorId
const CDC_CONTROL = 2
const CDC_DATA = 10
const SET_LINE_CODING = 0x20
const SET_CONTROL_LINE_STATE = 0x22
const DTR = 1
/** 115200 baud, 8N1. It means nothing on the board's own USB port, but the port expects to be told. */
const LINE_CODING = Uint8Array.of(0x00, 0xc2, 0x01, 0x00, 0, 0, 8)

/** A knob granted to this page, with its ids read the way a serial port gives them (see AutoConnect). */
export interface UsbPort {
	usb: UsbDevice
	getInfo(): PortId
}

/** navigator.usb for AutoConnect. */
export const usbPorts: SerialLike<UsbPort> = {
	getPorts: async () =>
		(await usb().getDevices())
			.filter(d => d.vendorId === VENDOR)
			.map(d => ({usb: d, getInfo: () => ({usbVendorId: d.vendorId, usbProductId: d.productId})})),
	addEventListener: (type, listener) => usb().addEventListener(type, listener),
	removeEventListener: (type, listener) => usb().removeEventListener(type, listener),
}

export interface WebUsbOptions {
	/** Use this device instead of showing the chooser. */
	device?: UsbDevice
}

export class WebUsbTransport implements Transport {
	readonly name = 'WebUSB'
	onData: ((bytes: Uint8Array) => void) | null = null
	onClose: ((error?: unknown) => void) | null = null

	private device: UsbDevice | null = null
	private control = 0
	private in = 0
	private out = 0
	private queue: Promise<void> = Promise.resolve()

	constructor(private options: WebUsbOptions = {}) {}

	static get supported(): boolean {
		return typeof navigator !== 'undefined' && 'usb' in navigator
	}

	get portInfo(): PortId | null {
		return this.device && {usbVendorId: this.device.vendorId, usbProductId: this.device.productId}
	}

	async open(): Promise<void> {
		if (this.device) return // already open (opened ahead of DetentDial.connect)
		if (!this.options.device && !WebUsbTransport.supported) throw new Error('WebUSB is not available in this browser')
		const device = this.options.device ?? (await usb().requestDevice({filters: [{vendorId: VENDOR}]}))
		if (!device.opened) await device.open()
		try {
			if (!device.configuration) await device.selectConfiguration(1)
			const find = (cls: number) => device.configuration!.interfaces.find(i => i.alternates[0].interfaceClass === cls)
			const [control, data] = [find(CDC_CONTROL), find(CDC_DATA)]
			const end = (direction: 'in' | 'out') => data?.alternates[0].endpoints.find(e => e.direction === direction && e.type === 'bulk')?.endpointNumber
			const [from, to] = [end('in'), end('out')]
			if (!control || !data || from === undefined || to === undefined) throw new Error('this is not a knob')
			await device.claimInterface(control.interfaceNumber)
			await device.claimInterface(data.interfaceNumber)
			this.control = control.interfaceNumber
			this.in = from
			this.out = to
			await this.tell(device, SET_LINE_CODING, 0, LINE_CODING)
			// The board only sends while DTR says that somebody listens. RTS stays off (see WebSerialTransport).
			await this.tell(device, SET_CONTROL_LINE_STATE, DTR)
		} catch (e) {
			await device.close().catch(() => {})
			throw e
		}
		this.device = device
		void this.read(device)
	}

	private async tell(device: UsbDevice, request: number, value: number, data?: Uint8Array<ArrayBuffer>) {
		await device.controlTransferOut({requestType: 'class', recipient: 'interface', request, value, index: this.control}, data)
	}

	private async read(device: UsbDevice) {
		let stalls = 0
		try {
			while (this.device === device) {
				const r = await device.transferIn(this.in, 512)
				if (this.device !== device) return
				if (r.status === 'stall') {
					if (++stalls > 10) throw new Error('the USB endpoint keeps stalling')
					await device.clearHalt('in', this.in)
					continue
				}
				if (!r.data?.byteLength) continue
				stalls = 0
				probe('usb.read')
				try {
					this.onData?.(new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength))
				} catch (e) {
					// A bug in a handler is not a broken link: report it and read on.
					console.error(e)
				}
			}
		} catch (e) {
			if (this.device !== device) return // closed on purpose: the pending read ends with an error
			this.device = null
			await device.close().catch(() => {})
			this.onClose?.(e)
		}
	}

	/** Frames are sent one after the other. */
	send(bytes: Uint8Array): Promise<void> {
		const data = new Uint8Array(bytes)
		const sent = this.queue.then(async () => {
			if (!this.device) throw new Error('not open')
			probe('usb.write')
			const r = await this.device.transferOut(this.out, data)
			if (r.status === 'stall') await this.device?.clearHalt('out', this.out)
			if (r.status !== 'ok') throw new Error(`USB: ${r.status}`)
		})
		this.queue = sent.catch(() => {})
		return sent
	}

	async close(): Promise<void> {
		await this.queue
		const device = this.device
		this.device = null
		if (!device?.opened) return
		await this.tell(device, SET_CONTROL_LINE_STATE, 0).catch(() => {})
		await device.close()
	}
}
