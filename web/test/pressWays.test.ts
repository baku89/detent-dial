import {describe, expect, it} from 'vitest'

import {build, fromPreset, presets, spanCurves} from '../src/demo/composer'
import {pressTarget, restAngles, SidePress, type PressWays} from '../src/demo/pressWays'
import {SF, type State} from '../src/lib'

const at = (tiltX: number, tiltY = 0, flags = 0) => ({tiltX, tiltY, flags}) as State
/** Holds a state for 100 ms and tells the side that is down after it. */
function hold(p: SidePress, s: State, ways: PressWays, from = 0) {
	for (let t = 0; t <= 100; t += 5) p.update(s, ways, from + t)
	return p.side
}

describe('SidePress', () => {
	it('tells the sides that the mode allows', () => {
		expect(hold(new SidePress(), at(-1), 'center')).toBe(null)
		expect(hold(new SidePress(), at(-1), 'sides')).toBe('left')
		expect(hold(new SidePress(), at(0, 1), 'sides')).toBe(null)
		expect(hold(new SidePress(), at(0, 1), 'four')).toBe('up')
		expect(hold(new SidePress(), at(0, 1), 'updown')).toBe('up')
		expect(hold(new SidePress(), at(-1), 'updown')).toBe(null)
		expect(hold(new SidePress(), at(-1), 'off')).toBe(null)
		expect(hold(new SidePress(), at(0.2, -0.9), 'four')).toBe('down')
	})
	it('stays out of a press in the middle, also one that lands askew', () => {
		const p = new SidePress()
		p.update(at(0.8), 'four', 0)
		p.update(at(0.8), 'four', 20)
		expect(hold(p, at(0.8, 0, SF.PRESSED), 'four', 30)).toBe(null)
	})
	it('is not set off by the hand that turns the knob', () => {
		expect(hold(new SidePress(), {...at(1), velocity: 3}, 'four')).toBe(null)
	})
	it('lets go when a hard push comes back only half the way', () => {
		const p = new SidePress()
		hold(p, at(1), 'four')
		expect(hold(p, at(0.5), 'four', 200)).toBe(null)
	})
	it('holds a side until it is let go', () => {
		const p = new SidePress()
		expect(hold(p, at(1), 'four')).toBe('right')
		expect(hold(p, at(0.6, 0.9), 'four', 200)).toBe('right')
		expect(hold(p, at(0.2), 'four', 400)).toBe(null)
	})
})

describe('pressTarget', () => {
	const rests = (name: string) => {
		const c = fromPreset(presets.find(p => p.name === name)!)
		return restAngles(build(c, true, true).binding.profile, c.type === 'span' ? spanCurves[String(c.opts.curve)].wells : [])
	}
	it('switches a toggle by the middle, and sets it by the sides', () => {
		const [off, on] = rests('Boolean')
		expect(rests('Boolean')).toHaveLength(2)
		expect(pressTarget([off, on], off, 'center', 'sides')).toBeCloseTo(on)
		expect(pressTarget([off, on], on, 'center', 'sides')).toBeCloseTo(off)
		expect(pressTarget([off, on], off, 'right', 'sides')).toBeCloseTo(on)
		expect(pressTarget([off, on], off, 'left', 'sides')).toBe(null)
	})
	it('steps a selector one at a time up to its ends, keeping how far the knob sits off the detent', () => {
		const r = rests('Enum')
		expect(r).toHaveLength(5)
		expect(pressTarget(r, r[1] + 0.03, 'up', 'updown')).toBeCloseTo(r[2] + 0.03)
		expect(pressTarget(r, r[1], 'down', 'updown')).toBeCloseTo(r[0])
		expect(pressTarget(r, r[4], 'up', 'updown')).toBe(null)
		expect(pressTarget(r, r[1], 'center', 'updown')).toBe(null)
		expect(pressTarget(r, r[4], 'center', 'center')).toBeCloseTo(r[0])
	})
	it('finds the options of every feel that can be pressed, and none on a smooth one', () => {
		for (const p of presets.filter(p => p.press && !p.host && p.view !== 'film')) expect(rests(p.name).length, p.name).toBeGreaterThan(1)
		expect(rests('Hard walls')).toEqual([])
	})
})
