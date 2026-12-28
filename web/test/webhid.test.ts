import {describe, expect, it} from 'vitest'

import {fromReport, toReports} from '../src/lib'

describe('HID reports', () => {
	it('carries a stream of any length in 63-byte reports', () => {
		for (const n of [1, 62, 63, 124, 448]) {
			const bytes = Uint8Array.from({length: n}, (_, i) => i)
			const reports = toReports(bytes)
			expect(reports.length).toBe(Math.ceil(n / 62))
			expect(reports.every(r => r.length === 63)).toBe(true)
			expect(reports.flatMap(r => [...fromReport(new DataView(r.buffer))!])).toEqual([...bytes])
		}
	})
	it('refuses a count that does not fit', () => {
		expect(fromReport(new DataView(new ArrayBuffer(0)))).toBeNull()
		expect(fromReport(new DataView(Uint8Array.of(63, ...new Array(62).fill(0)).buffer))).toBeNull()
	})
})
