// WebHID transport for the Detent Dial board. Copyright 2026 Baku Hashimoto. MIT.
import type {PortId, SerialLike} from './autoconnect'
import {probe} from './probe'
import type {Transport} from './transport'

/** The vendor report of the firmware (hid_link.h): 63 bytes both ways, a count and then that many bytes of the stream. */
export const HID_FILTER = {usagePage: 0xff44, usage: 1}
const REPORT_ID = 1
const CHUNK = 62

/** The protocol's byte stream cut into reports. */
export function toReports(bytes: Uint8Array): Uint8Array<ArrayBuffer>[] {
	const out: Uint8Array<ArrayBuffer>[] = []
	for (let i = 0; i < bytes.length; i += CHUNK) {
		const part = bytes.subarray(i, i + CHUNK)
		const report = new Uint8Array(CHUNK + 1)
		report[0] = part.length
		report.set(part, 1)
		out.push(report)
	}
	return out
}

/** The stream bytes in a report, or null when it is not one of ours. */
export function fromReport(data: DataView): Uint8Array | null {
	if (data.byteLength < 1) return null
	const n = data.getUint8(0)
	if (n > CHUNK || n > data.byteLength - 1) return null
	return new Uint8Array(data.buffer, data.byteOffset + 1, n).slice()
}

const isKnob = (d: HIDDevice) => d.collections.some(c => c.usagePage === HID_FILTER.usagePage && c.usage === HID_FILTER.usage)

/** A knob granted to this page, with its ids read the way a serial port gives them (see AutoConnect). */
export interface HidPort {
	device: HIDDevice
	getInfo(): PortId
}

/** navigator.hid for AutoConnect. */
export const hidPorts: SerialLike<HidPort> = {
	getPorts: async () =>
		(await navigator.hid.getDevices())
			.filter(isKnob)
			.map(device => ({device, getInfo: () => ({usbVendorId: device.vendorId, usbProductId: device.productId})})),
	addEventListener: (type, listener) => navigator.hid.addEventListener(type, listener),
	removeEventListener: (type, listener) => navigator.hid.removeEventListener(type, listener),
}

export interface WebHidOptions {
	/** Use this device instead of showing the chooser. */
	device?: HIDDevice
}

export class WebHidTransport implements Transport {
	readonly name = 'WebHID'
	onData: ((bytes: Uint8Array) => void) | null = null
	onClose: ((error?: unknown) => void) | null = null

	private device: HIDDevice | null = null
	private queue: Promise<void> = Promise.resolve()

	constructor(private options: WebHidOptions = {}) {}

	static get supported(): boolean {
		return typeof navigator !== 'undefined' && 'hid' in navigator
	}

	get portInfo(): PortId | null {
		return this.device && {usbVendorId: this.device.vendorId, usbProductId: this.device.productId}
	}

	async open(): Promise<void> {
		if (this.device) return // already open (opened ahead of DetentDial.connect)
		if (!WebHidTransport.supported) throw new Error('WebHID is not available in this browser')
		const device = this.options.device ?? (await navigator.hid.requestDevice({filters: [HID_FILTER]})).find(isKnob)
		if (!device) throw new Error('no knob chosen')
		if (!device.opened) await device.open()
		this.device = device
		device.addEventListener('inputreport', this.received)
		navigator.hid.addEventListener('disconnect', this.unplugged)
	}

	private received = (e: HIDInputReportEvent) => {
		if (e.reportId !== REPORT_ID) return
		const bytes = fromReport(e.data)
		if (!bytes?.length) return
		probe('hid.read')
		this.onData?.(bytes)
	}

	private unplugged = (e: HIDConnectionEvent) => {
		if (e.device !== this.device) return
		this.detach()
		this.onClose?.(new Error('The device has been lost.'))
	}

	private detach(): HIDDevice | null {
		const device = this.device
		this.device = null
		device?.removeEventListener('inputreport', this.received)
		if (device) navigator.hid.removeEventListener('disconnect', this.unplugged)
		return device
	}

	/** Frames are sent one after the other: their reports must not mix. */
	send(bytes: Uint8Array): Promise<void> {
		const sent = this.queue.then(async () => {
			for (const report of toReports(bytes)) {
				if (!this.device) throw new Error('not open')
				probe('hid.write')
				await this.device.sendReport(REPORT_ID, report)
			}
		})
		this.queue = sent.catch(() => {})
		return sent
	}

	async close(): Promise<void> {
		await this.queue
		await this.detach()?.close()
	}
}
