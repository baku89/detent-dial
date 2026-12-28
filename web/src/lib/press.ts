// When the knob counts as pressed: the same as firmware/lib/dd_core/dd_press.h, change both.
// Copyright 2026 Baku Hashimoto. MIT.

export type PressEvent = 'down' | 'up' | 'again'

const DIP = 0.35
const RISE = 0.25
const LEAST = 0.35
const QUICK_S = 0.4
const SETTLE_S = 0.4

/**
 * Down above the threshold, up below half of it. A quick dip and push in between counts as
 * another press ('again'), and so does a quick push short of the threshold right after it came up.
 */
export class PressDetector {
	pressed = false
	private dipped = false
	private peak = 0
	private low = 0
	private dipS = 0
	private since = 1

	update(p: number, threshold: number, dt: number): PressEvent | null {
		this.since += dt
		const rise = Math.max(LEAST, RISE * this.peak)
		let event: PressEvent | null = null
		if (this.pressed) {
			if (!this.dipped) {
				this.peak = Math.max(p, this.peak + ((p - this.peak) * dt) / (dt + SETTLE_S))
				if (this.peak - p > Math.max(LEAST, DIP * this.peak)) {
					this.dipped = true
					this.dipS = 0
					this.low = p
				}
			} else {
				this.dipS += dt
				this.low = Math.min(p, this.low)
			}
			if (p < threshold * 0.5) event = 'up'
			else if (this.dipped && p > this.low + rise) event = 'again'
			else if (this.dipped && this.dipS > QUICK_S) {
				this.dipped = false
				this.peak = p
			}
		} else {
			this.low = Math.min(p, this.low)
			if (p > threshold || (this.since < QUICK_S && p > this.low + rise && p > threshold * 0.6)) event = 'down'
		}
		if (!event) return null
		this.since = 0
		if (event === 'up') this.low = p
		else {
			this.peak = p
			this.dipped = false
		}
		this.pressed = event !== 'up'
		return event
	}
}
