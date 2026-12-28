import {describe, expect, it} from 'vitest'

import {clickStyles, defaultPressClick, parsePressClick, pressClickFields} from '../src/demo/pressClick'
import {fromPreset, build, presets} from '../src/demo/composer'

describe('press click', () => {
	it('is off for every feel but the ones where a press does something', () => {
		expect(pressClickFields(defaultPressClick(), false)).toMatchObject({pressClickAmp: 0, releaseClickAmp: 0})
		expect(presets.filter(p => p.press).every(p => p.category === 'switch' || ['Boolean', 'Enum', 'Gear shifter'].includes(p.name) || p.view === 'film' || ['safe', 'windup', 'stove'].includes(p.host!))).toBe(true)
		for (const p of presets) expect(build(fromPreset(p), true, true).binding.profile.pressClickAmp).toBe(0)
	})
	it('sends the chosen strengths once on', () => {
		const c = {...defaultPressClick(), ...clickStyles.thud.shape}
		expect(pressClickFields(c, true)).toEqual({pressClickAmp: 0.45, pressClickMs: 8, releaseClickAmp: 0.15, releaseClickMs: 8, pressOneSided: false})
	})
	it('reads back what was saved and survives junk', () => {
		const c = {...defaultPressClick(), style: 'custom' as const, press: 0.33}
		expect(parsePressClick(JSON.stringify(c))).toEqual(c)
		for (const junk of [null, '', '3', '{"press":-1,"style":"toString"}'])
			expect(parsePressClick(junk)).toMatchObject({press: 0.4})
		// A preset saved with older numbers takes the ones it has now.
		expect(parsePressClick(JSON.stringify({...c, style: 'thud', press: 0.6, pressMs: 24}))).toMatchObject({...clickStyles.thud.shape})
	})
	it('has no preset that visibly turns the knob', () => {
		// The way a two-sided pulse carries a free knob, in proportion: strength times length squared.
		for (const {shape} of Object.values(clickStyles)) {
			expect(shape.oneSided).toBe(false)
			expect(shape.press * shape.pressMs ** 2).toBeLessThan(30)
		}
	})
})

describe('continuous presets', () => {
	const built = (name: string) => build(fromPreset(presets.find(p => p.name === name)!), true, true)
	const state = (s: object) => s as never
	it('Uint8 covers 0 to 255 in whole numbers with a faint detent on each', () => {
		const b = built('Uint8')
		expect(b.binding.profile.strength).toBeGreaterThan(0)
		expect(b.binding.profile.period).toBeCloseTo((2 * Math.PI) / 255)
		expect([0, 100, 255].map(index => b.format(state({index, angle: 0})))).toEqual(['0', '100', '255'])
	})
	it('Angle catches every 45 degrees and still reads the angles between', () => {
		const b = built('Angle')
		expect(b.binding.profile.period).toBeCloseTo(Math.PI / 4)
		expect(b.binding.profile.strength).toBeGreaterThan(0)
		expect(b.format(state({index: 0, angle: (20 * Math.PI) / 180}))).toBe('20.0°')
	})
})
