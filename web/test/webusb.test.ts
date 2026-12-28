import {describe, expect, it} from 'vitest'

import {type UsbDevice, WebUsbTransport} from '../src/lib'

/** The knob's three interfaces as the board lists them: HID, serial control, serial data. */
function board() {
	const calls: string[] = []
	const written: number[][] = []
	const reads: ((r: {status?: string; data?: DataView} | Error) => void)[] = []
	const face = (n: number, cls: number, ends: [number, 'in' | 'out', string][]) => ({
		interfaceNumber: n,
		alternates: [{interfaceClass: cls, endpoints: ends.map(([endpointNumber, direction, type]) => ({endpointNumber, direction, type}))}],
	})
	const d = {
		vendorId: 0x303a,
		productId: 0x1001,
		opened: false,
		configuration: {interfaces: [face(0, 3, [[1, 'in', 'interrupt'], [1, 'out', 'interrupt']]), face(1, 2, [[5, 'in', 'interrupt']]), face(2, 10, [[3, 'out', 'bulk'], [4, 'in', 'bulk']])]},
		async open() { d.opened = true },
		async close() { d.opened = false; calls.push('close'); reads.splice(0).forEach(f => f(new Error('closed'))) },
		async selectConfiguration() {},
		async claimInterface(n: number) { calls.push(`claim ${n}`) },
		async controlTransferOut(s: {request: number; value: number; index: number}) { calls.push(`${s.request.toString(16)}=${s.value}@${s.index}`); return {status: 'ok'} },
		transferIn: (end: number) => new Promise<{data?: DataView}>((ok, no) => { expect(end).toBe(4); reads.push(r => (r instanceof Error ? no(r) : ok(r))) }),
		async transferOut(end: number, data: Uint8Array) { expect(end).toBe(3); written.push([...data]); return {status: 'ok'} },
		async clearHalt(dir: string, end: number) { calls.push(`clear ${dir} ${end}`) },
	}
	return {d: d as unknown as UsbDevice, calls, written, reads}
}
const settle = () => new Promise(r => setTimeout(r, 5))
const data = (...b: number[]) => ({status: 'ok', data: new DataView(Uint8Array.from(b).buffer)})

describe('WebUSB', () => {
	it('claims the serial interfaces only, raises DTR, and carries bytes both ways', async () => {
		const b = board()
		const t = new WebUsbTransport({device: b.d})
		const got: number[] = []
		t.onData = x => got.push(...x)
		await t.open()
		expect(b.calls).toEqual(['claim 1', 'claim 2', '20=0@1', '22=1@1'])
		b.reads.shift()!(data(1, 2, 3))
		await settle()
		b.reads.shift()!(data()) // a packet without data
		await settle()
		b.reads.shift()!({status: 'stall'})
		await settle()
		expect(b.calls.at(-1)).toBe('clear in 4')
		b.reads.shift()!(data(4))
		await settle()
		expect(got).toEqual([1, 2, 3, 4])
		await Promise.all([t.send(Uint8Array.of(9, 8)), t.send(Uint8Array.of(7))])
		expect(b.written).toEqual([[9, 8], [7]])
	})
	it('closing it is quiet, a lost knob is reported', async () => {
		const b = board()
		const t = new WebUsbTransport({device: b.d})
		let lost = 0
		t.onClose = () => lost++
		await t.open()
		await t.close()
		await settle()
		expect(b.calls.slice(-2)).toEqual(['22=0@1', 'close'])
		expect(lost).toBe(0)
		await t.open()
		b.reads.splice(0).forEach(f => f(new Error('gone')))
		await settle()
		expect(lost).toBe(1)
		await expect(t.send(Uint8Array.of(1))).rejects.toThrow()
	})
})
