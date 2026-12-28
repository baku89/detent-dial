import {expect, it} from 'vitest'

import {visibleColor} from '../src/demo/composer'

it('a color too dark for the LED is brought up with its hue, black becomes the default', () => {
	expect(visibleColor('#446688', '#123456')).toBe('#446688')
	expect(visibleColor('#000000', '#446688')).toBe('#446688')
	expect(visibleColor('#200000', '#446688')).toBe('#800000')
	expect(visibleColor('#102040', '#446688')).toBe('#204080')
})
