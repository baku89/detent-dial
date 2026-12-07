// Flight recorder data: a ring buffer of State samples and the summary numbers
// of an incident. Pure code (no DOM), so it is unit tested.
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import type {State} from '../lib'

export const SAMPLE_FIELDS = ['millis', 'angle', 'rawAngle', 'velocity', 'torque', 'press', 'flags', 'hand'] as const
const N = SAMPLE_FIELDS.length
export type Row = number[]

/** The last `capacity` samples (30 s at 400 Hz by default). */
export class SampleRing {
	private buf: Float64Array
	private head = 0
	private count = 0
	constructor(readonly capacity = 12000) {
		this.buf = new Float64Array(capacity * N)
	}
	push(s: State) {
		const o = this.head * N
		const b = this.buf
		b[o] = s.millis
		b[o + 1] = s.angle
		b[o + 2] = s.rawAngle
		b[o + 3] = s.velocity
		b[o + 4] = s.torque
		b[o + 5] = s.press
		b[o + 6] = s.flags
		b[o + 7] = s.hand
		this.head = (this.head + 1) % this.capacity
		if (this.count < this.capacity) this.count++
	}
	clear() {
		this.head = this.count = 0
	}
	/** Oldest first, limited to the last `seconds` of device time, rounded for JSON. */
	rows(seconds = 30): Row[] {
		const out: Row[] = []
		if (!this.count) return out
		const b = this.buf
		const newest = b[((this.head - 1 + this.capacity) % this.capacity) * N]
		for (let i = 0; i < this.count; i++) {
			const o = ((this.head - this.count + i + this.capacity) % this.capacity) * N
			const age = newest - b[o]
			// millis restarts when the device reboots: keep only the last run.
			if (age < 0 || age > seconds * 1000) {
				if (age < 0) out.length = 0
				continue
			}
			out.push([b[o], r(b[o + 1], 4), r(b[o + 2], 4), r(b[o + 3], 3), r(b[o + 4], 4), r(b[o + 5], 3), b[o + 6]])
		}
		return out
	}
}

const r = (v: number, digits: number) => {
	const k = 10 ** digits
	return Math.round(v * k) / k
}

export interface Summary {
	samples: number
	seconds: number
	streamHz: number
	/** Largest |torque| (ratio, after the torque limit) and the device time of it. */
	peakTorque: number
	peakTorqueAt: number
	peakVelocity: number
	peakVelocityAt: number
	/**
	 * Largest torque * velocity with the torque opposing the motion (ratio * rad/s).
	 * Braking a spinning motor is what spikes the supply current.
	 */
	peakBraking: number
	peakBrakingAt: number
	/** Mean |torque| over the last 0.1, 1 and 5 seconds. */
	meanTorque100ms: number
	meanTorque1s: number
	meanTorque5s: number
	lastMillis: number
	lastFlags: number
}

export function summarize(rows: Row[]): Summary {
	const s: Summary = {
		samples: rows.length,
		seconds: 0,
		streamHz: 0,
		peakTorque: 0,
		peakTorqueAt: 0,
		peakVelocity: 0,
		peakVelocityAt: 0,
		peakBraking: 0,
		peakBrakingAt: 0,
		meanTorque100ms: 0,
		meanTorque1s: 0,
		meanTorque5s: 0,
		lastMillis: 0,
		lastFlags: 0,
	}
	if (!rows.length) return s
	const last = rows[rows.length - 1][0]
	s.lastMillis = last
	s.lastFlags = rows[rows.length - 1][6]
	s.seconds = r((last - rows[0][0]) / 1000, 2)
	s.streamHz = s.seconds > 0 ? r((rows.length - 1) / s.seconds, 1) : 0
	const sum = [0, 0, 0]
	const cnt = [0, 0, 0]
	const windows = [100, 1000, 5000]
	for (const row of rows) {
		const [ms, , , v, t] = row
		const at = Math.abs(t)
		if (at > s.peakTorque) [s.peakTorque, s.peakTorqueAt] = [at, ms]
		if (Math.abs(v) > s.peakVelocity) [s.peakVelocity, s.peakVelocityAt] = [Math.abs(v), ms]
		const braking = -t * v
		if (braking > s.peakBraking) [s.peakBraking, s.peakBrakingAt] = [braking, ms]
		windows.forEach((w, i) => {
			if (last - ms <= w) {
				sum[i] += at
				cnt[i]++
			}
		})
	}
	s.peakBraking = r(s.peakBraking, 4)
	s.meanTorque100ms = r(sum[0] / Math.max(1, cnt[0]), 4)
	s.meanTorque1s = r(sum[1] / Math.max(1, cnt[1]), 4)
	s.meanTorque5s = r(sum[2] / Math.max(1, cnt[2]), 4)
	return s
}

export interface TimelineEvent {
	/** Wall clock, ISO 8601 */
	t: string
	kind: string
	[key: string]: unknown
}

export interface Incident {
	id: string
	kind: 'disconnect' | 'report'
	/** Wall clock, ISO 8601 */
	time: string
	note: string
	feel: string
	simulated: boolean
	transport: string
	disconnect: {reason: string; error?: string} | null
	page: {build: string; url: string; userAgent: string}
	info: unknown
	globals: number[]
	profile: unknown
	summary: Summary
	/** The newest 50 samples, same columns as `samples.rows`. */
	last50: Row[]
	timeline: TimelineEvent[]
	samples: {fields: readonly string[]; rows: Row[]}
	/** Device log lines from the first 3 s after the next connection (boot "Reset reason"). */
	logAfterReconnect: string[]
}
