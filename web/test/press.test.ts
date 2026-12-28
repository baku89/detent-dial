import {describe, expect, it} from 'vitest'

import {PressDetector} from '../src/lib/press'

/** Moves the finger in straight lines through [ms, press] and collects what is told. */
function play(points: [number, number][], threshold = 0.7) {
	const d = new PressDetector()
	const out: string[] = []
	let from = 0
	for (const [ms, to] of points) {
		for (let t = 5; t <= ms; t += 5) {
			const e = d.update(from + ((to - from) * t) / ms, threshold, 0.005)
			if (e) out.push(e)
		}
		from = to
	}
	return out
}

describe('PressDetector', () => {
	it('tells one press and its release', () => {
		expect(play([[50, 1.2], [300, 1.2], [50, 0]])).toEqual(['down', 'up'])
	})
	it('counts taps of a finger that does not come up', () => {
		expect(play([[40, 1.2], [60, 0.55], [60, 1.2], [60, 0.55], [60, 1.2], [60, 0]])).toEqual(['down', 'again', 'again', 'up'])
	})
	it('counts them for a heavy hand too, which stays above the threshold', () => {
		expect(play([[40, 4], [60, 2], [60, 4], [60, 0]])).toEqual(['down', 'again', 'up'])
	})
	it('takes a quick light tap after one that came up', () => {
		expect(play([[40, 1], [50, 0.2], [50, 0.6], [50, 0]])).toEqual(['down', 'up', 'down', 'up'])
	})
	it('keeps a long press in one piece while the finger settles or presses harder', () => {
		expect(play([[30, 2], [80, 1.1], [1500, 1.1], [800, 0.8], [800, 1.6], [500, 1.5], [60, 0]])).toEqual(['down', 'up'])
	})
})
