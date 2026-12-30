import {expect, it} from 'vitest'

import {colorFromKnob, DEFAULT_COLOR, ledOf} from '../src/demo/composer'
import {DetentDial, SimulatorTransport} from '../src/lib'
import {buildFrame, Msg} from '../src/lib/protocol'

it('knows the color the knob kept once it is connected, and forgets it with the next one', async () => {
	const sim = new SimulatorTransport()
	const open = sim.open.bind(sim)
	sim.open = async () => {
		sim.onData?.(buildFrame(Msg.COLOR, Uint8Array.of(200, 30, 5)))
		await open()
	}
	const dial = new DetentDial()
	const send = sim.send.bind(sim)
	sim.send = async bytes => {
		sim.onData?.(buildFrame(Msg.COLOR, Uint8Array.of(200, 30, 5)))
		await send(bytes)
	}
	await dial.connect(sim)
	expect(dial.color).toEqual([200, 30, 5])
	await dial.connect(new SimulatorTransport())
	expect(dial.color).toBeNull()
	await dial.disconnect()
})

it('takes the color of the knob over to the page and sends the same one back', () => {
	for (const hex of ['#ff8800', '#e0409a', '#30c060', DEFAULT_COLOR]) {
		const led = ledOf(hex)
		expect(ledOf(colorFromKnob(led, '#123456'))).toEqual(led) // another browser had another color
		expect(colorFromKnob(led, hex)).toBe(hex)
	}
	expect(colorFromKnob([0, 0, 0], '#ff0000')).toBe(DEFAULT_COLOR)
})
