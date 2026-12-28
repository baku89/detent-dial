import {expect, it} from 'vitest'

import {decodePower} from '../src/lib'

const power = (cc1: number, cc2: number, ma: number) => decodePower(new Uint8Array(Uint16Array.of(cc1, cc2, ma).buffer))

it('reads what the host offers from the CC pin that is connected, either way round', () => {
	expect(power(410, 0, 120)).toEqual({cc: 0.41, supply: 0.5, motor: 0.12})
	expect(power(3, 880, 0)!.supply).toBe(1.5)
	expect(power(1680, 0, 0)!.supply).toBe(3)
	expect(power(20, 10, 0)!.supply).toBe(0)
	expect(decodePower(new Uint8Array(4))).toBeNull()
})
