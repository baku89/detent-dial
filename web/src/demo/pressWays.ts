// Which way the knob is pushed: down in the middle, or over to a side.
// Copyright 2026 Baku Hashimoto. MIT.
import {SF, type Profile, type State} from '../lib'

/** What a feel takes as a press: nothing, the middle alone, or the middle and these sides. */
export type PressWays = 'off' | 'center' | 'sides' | 'updown' | 'four'
export const pressWays: Record<PressWays, {label: string; icon: string}> = {
	off: {label: 'Off', icon: 'mdi:cancel'},
	center: {label: 'Center', icon: 'mdi:circle-medium'},
	sides: {label: 'Left and right', icon: 'mdi:arrow-left-right'},
	updown: {label: 'Up and down', icon: 'mdi:arrow-up-down'},
	four: {label: 'Four sides', icon: 'mdi:arrow-all'},
}
export type Side = 'left' | 'right' | 'up' | 'down'

/** State.tilt (-1..1) where a side goes down and where it comes up again. */
const DOWN = 0.6
const UP = 0.35
/** ms. A press in the middle that lands askew shows as a tilt first; within this it turns into a press. */
const SETTLE = 40
/** rad/s. A hand that turns the knob also leans on it: no side goes down while it turns faster than this. */
const TURNING = 1

/**
 * The knob itself tells a press from a tilt (a press is none while the tilt is large),
 * so a side counts only while the knob does not report one. One at a time: a side holds
 * until it is let go, however the finger wanders.
 */
export class SidePress {
	side: Side | null = null
	private since = -1
	private peak = 0

	/** Returns whether `side` changed. */
	update(s: State, ways: PressWays, now: number): boolean {
		const before = this.side
		const x = s.tiltX ?? 0
		const y = s.tiltY ?? 0
		if (this.side) {
			const along = {left: -x, right: x, up: y, down: -y}[this.side]
			// After a hard push the gauges take their time to come all the way back.
			this.peak = Math.max(along, this.peak)
			if (along < Math.max(UP, 0.55 * this.peak) || !allowed(this.side, ways)) this.side = null
			this.since = -1
			return this.side !== before
		}
		const side: Side = Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'down' : 'up'
		if (s.flags & SF.PRESSED || !allowed(side, ways) || Math.max(Math.abs(x), Math.abs(y)) < DOWN || Math.abs(s.velocity ?? 0) > TURNING) this.since = -1
		else if (this.since < 0) this.since = now
		else if (now - this.since >= SETTLE) {
			this.side = side
			this.peak = 0
		}
		return this.side !== before
	}
}

const allowed = (side: Side, ways: PressWays) => ways === 'four' || ways === (side === 'left' || side === 'right' ? 'sides' : 'updown')

/** Angles a feel rests at: the detents inside its ends, or the wells of a landscape over the whole range. Empty: none, or no ends. */
export function restAngles(p: Profile, wells: readonly number[] = []): number[] {
	if (!p.bounded) return []
	const range = p.maxAngle - p.minAngle
	if (p.tableSpan) return wells.map(w => p.minAngle + w * range)
	if (!(p.period > 0) || !(p.strength > 0)) return []
	return Array.from({length: Math.round(range / p.period) + 1}, (_, i) => p.minAngle + i * p.period)
}

/**
 * Where a press takes the value: up and right one on, down and left one back, stopping at the ends.
 * The middle goes one on and round again, so of two it switches. With sides that step through more than
 * two, the middle does nothing. null: this press does nothing.
 * How far the knob sits off its detent is kept, so the detents stay where they are under the hand.
 */
export function pressTarget(rests: readonly number[], angle: number, way: Side | 'center', ways: PressWays): number | null {
	if (rests.length < 2) return null
	let at = 0
	for (let i = 1; i < rests.length; i++) if (Math.abs(rests[i] - angle) < Math.abs(rests[at] - angle)) at = i
	let to: number
	if (way === 'center') {
		if (!centerActs(rests, ways)) return null
		to = (at + 1) % rests.length
	} else to = Math.max(0, Math.min(rests.length - 1, at + (way === 'up' || way === 'right' ? 1 : -1)))
	return to === at ? null : rests[to] + angle - rests[at]
}

/** Whether a press in the middle does something. A feel with nothing to step through only clicks. */
export const centerActs = (rests: readonly number[], ways: PressWays) => ways === 'center' || (ways !== 'off' && rests.length <= 2)
