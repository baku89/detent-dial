import {describe, expect, it} from 'vitest'
import {HapticSynth} from '../src/demo/hapticSound.worklet.js'

const SR = 48000
const RATE = 4000
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

/** Feed `torque` (with crossings) 16 ms at a time, as the page's frames do, rendering as it goes. */
function play(synth: HapticSynth, torque: Float32Array, crossings: Float32Array | null = null) {
	const chunk = (RATE * 16) / 1000
	const out = new Float32Array(Math.round((torque.length / RATE) * SR))
	const per = (chunk / RATE) * SR
	for (let i = 0, o = 0; i < torque.length; i += chunk, o += per) {
		synth.push(torque.subarray(i, i + chunk), crossings?.subarray(i, i + chunk) ?? null, RATE)
		synth.render(out.subarray(o, o + per))
	}
	return out
}

describe('haptic sound', () => {
	it('is silent while the torque holds still', () => {
		const s = new HapticSynth(SR)
		play(s, new Float32Array(RATE).fill(0.3)) // the step up from 0 ticks, and dies away
		expect(peak(play(s, new Float32Array(RATE).fill(0.3)))).toBeLessThan(0.02)
	})

	it('ticks on a click pulse', () => {
		const s = new HapticSynth(SR)
		const t = new Float32Array(RATE / 2)
		t.fill(0.25, 1000, 1016) // 4 ms
		expect(peak(play(s, t))).toBeGreaterThan(0.1)
	})

	it('ticks where a detent is passed, as loud as its strength', () => {
		const level = (detentLevel: number) => {
			const s = new HapticSynth(SR)
			s.detentLevel = detentLevel
			const c = new Float32Array(RATE / 2)
			c[1000] = 6
			return peak(play(s, new Float32Array(RATE / 2), c))
		}
		expect(level(0)).toBeLessThan(0.001)
		expect(level(0.8)).toBeGreaterThan(0.1)
	})

	it('scrapes on a texture, and not on the same torque without', () => {
		const t = new Float32Array(RATE)
		for (let i = 0; i < t.length; i++) t[i] = 0.2 * Math.sin((2 * Math.PI * 12 * i) / RATE) // slow grain
		const s = new HapticSynth(SR)
		const smooth = peak(play(s, t))
		const g = new HapticSynth(SR)
		g.texture = true
		expect(peak(play(g, t))).toBeGreaterThan(smooth + 0.05)
	})

	it('keeps up when the page hands over more than it plays', () => {
		const s = new HapticSynth(SR)
		s.push(new Float32Array(RATE), null, RATE) // a second at once
		s.render(new Float32Array(128))
		expect((s.w - s.r) / RATE).toBeLessThanOrEqual(0.15)
	})
})
