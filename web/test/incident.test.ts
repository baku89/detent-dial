import {describe, expect, it} from 'vitest'
import {SampleRing, summarize} from '../src/demo/incident'
import type {State} from '../src/lib/protocol'

const state = (millis: number, velocity: number, torque: number, flags = 0): State => ({
	millis,
	angle: 0,
	rawAngle: 0,
	velocity,
	torque,
	press: 0,
	index: 0,
	flags,
	pressCount: 0,
	profileId: 0,
	triggers: 0,
	hand: 0,
})

describe('flight recorder', () => {
	it('keeps the newest samples, oldest first, within the time window', () => {
		const ring = new SampleRing(100)
		for (let i = 0; i < 250; i++) ring.push(state(i * 5, i, 0))
		const rows = ring.rows(30)
		expect(rows).toHaveLength(100)
		expect(rows[0][0]).toBe(150 * 5)
		expect(rows[99][0]).toBe(249 * 5)
		expect(ring.rows(0.1)).toHaveLength(21) // 100 ms at 5 ms steps, both ends
	})
	it('drops samples from before a device reboot (millis restarts)', () => {
		const ring = new SampleRing(100)
		for (let i = 0; i < 10; i++) ring.push(state(50000 + i * 5, 0, 0))
		for (let i = 0; i < 4; i++) ring.push(state(i * 5, 0, 0))
		expect(ring.rows(30).map(r => r[0])).toEqual([0, 5, 10, 15])
	})
	it('summarizes peaks, braking power and recent mean torque', () => {
		const ring = new SampleRing()
		// 6 s at 200 Hz: gentle, then a hard brake 50 ms before the end.
		for (let i = 0; i < 1200; i++) {
			const braking = i >= 1180 && i < 1190
			ring.push(state(i * 5, braking ? 20 : 2, braking ? -0.45 : 0.1, i === 1199 ? 9 : 8))
		}
		const s = summarize(ring.rows(30))
		expect(s.samples).toBe(1200)
		expect(s.seconds).toBeCloseTo(5.995, 2)
		expect(s.streamHz).toBeCloseTo(200, 0)
		expect(s.peakTorque).toBeCloseTo(0.45)
		expect(s.peakTorqueAt).toBe(1180 * 5)
		expect(s.peakVelocity).toBe(20)
		// Braking: torque against the motion, 0.45 * 20. Driving torque does not count.
		expect(s.peakBraking).toBeCloseTo(9)
		expect(s.peakBrakingAt).toBe(1180 * 5)
		expect(s.meanTorque100ms).toBeCloseTo((10 * 0.45 + 11 * 0.1) / 21, 3)
		expect(s.meanTorque5s).toBeGreaterThan(0.1)
		expect(s.meanTorque5s).toBeLessThan(0.11)
		expect(s.lastFlags).toBe(9)
		expect(summarize([]).samples).toBe(0)
	})
})
