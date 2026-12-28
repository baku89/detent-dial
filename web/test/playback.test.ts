import {describe, expect, it} from 'vitest'

import {Playback} from '../src/demo/playback'

describe('Playback', () => {
	it('plays 24 frames a second from a press, holds from the next, and goes on from there', () => {
		const p = new Playback()
		p.press(1000)
		expect(p.frames(2000)).toBe(24)
		p.press(2000)
		expect(p.playing).toBe(false)
		expect(p.frames(9000)).toBe(24)
		p.press(9000)
		expect(p.frames(9500)).toBe(36)
	})
	it('takes a press on a spinning knob as a brake, and one while it plays as a pause', () => {
		const p = new Playback()
		p.watch(12, 1000)
		p.press(1200)
		expect(p.playing).toBe(false)
		p.press(2000)
		expect(p.playing).toBe(true)
		p.watch(12, 2500)
		p.press(2600)
		expect(p.playing).toBe(false)
	})
	it('starts over', () => {
		const p = new Playback()
		p.press(1000)
		p.reset()
		expect(p.frames(5000)).toBe(0)
	})
})
