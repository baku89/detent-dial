// Auto-connect state machine, with a fake serial object (no real port).
// Copyright 2026 Baku Hashimoto. GPL-3.0-or-later.

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {AutoConnect, pickPort, type AutoConnectState, type PortId} from '../src/lib/autoconnect'

class FakePort {
	constructor(
		readonly vid: number,
		readonly pid: number
	) {}
	getInfo(): PortId {
		return {usbVendorId: this.vid, usbProductId: this.pid}
	}
}

function setup(opts: {ports?: FakePort[]; enabled?: boolean; preferred?: PortId | null} = {}) {
	const ports = opts.ports ?? []
	const listeners = new Set<() => void>()
	const opened: FakePort[] = []
	const states: AutoConnectState[] = []
	const env = {
		ports,
		opened,
		states,
		fail: false,
		closes: 0,
		gate: null as Promise<void> | null,
		plug(p: FakePort) {
			ports.push(p)
			listeners.forEach(l => l())
		},
		listeners,
	}
	const auto = new AutoConnect<FakePort>({
		serial: {
			getPorts: async () => ports.slice(),
			addEventListener: (_t, l) => void listeners.add(l),
			removeEventListener: (_t, l) => void listeners.delete(l),
		},
		open: async p => {
			opened.push(p)
			if (env.gate) await env.gate
			if (env.fail) throw new Error('busy')
		},
		close: async () => void env.closes++,
		preferred: () => opts.preferred ?? null,
		enabled: opts.enabled,
		onState: s => states.push(s),
	})
	return {auto, env}
}
const ms = (t: number) => vi.advanceTimersByTimeAsync(t)
const knob = new FakePort(0x1a86, 0x7523)
const other = new FakePort(0x0403, 0x6001)

describe('auto-connect', () => {
	beforeEach(() => void vi.useFakeTimers())
	afterEach(() => void vi.useRealTimers())

	it('picks the port used last time, else the first', () => {
		expect(pickPort([other, knob], {usbVendorId: 0x1a86, usbProductId: 0x7523})).toBe(knob)
		expect(pickPort([other, knob], {usbVendorId: 1, usbProductId: 2})).toBe(other)
		expect(pickPort([other, knob], null)).toBe(other)
		expect(pickPort([], null)).toBe(null)
	})

	it('opens a granted port on start, without a click', async () => {
		const {auto, env} = setup({ports: [other, knob], preferred: knob.getInfo()})
		auto.start()
		expect(auto.state).toBe('waiting')
		await ms(0)
		expect(env.opened).toEqual([knob])
		expect(auto.state).toBe('connected')
		expect(env.states).toEqual(['waiting', 'connecting', 'connected'])
	})

	it('waits when there is no port and connects when the knob is plugged in', async () => {
		const {auto, env} = setup()
		auto.start()
		await ms(60000)
		expect(auto.state).toBe('waiting')
		expect(env.opened.length).toBe(0)
		env.plug(knob)
		await ms(0)
		expect(auto.state).toBe('connected')
	})

	it('reconnects after an unexpected disconnect, backing off 1 s, 2 s, 5 s, 5 s', async () => {
		const {auto, env} = setup({ports: [knob]})
		auto.start()
		await ms(0)
		env.fail = true
		auto.lost()
		expect(auto.state).toBe('waiting')
		await ms(999)
		expect(env.opened.length).toBe(1)
		await ms(1) // 1 s
		expect(env.opened.length).toBe(2)
		await ms(2000)
		expect(env.opened.length).toBe(3)
		await ms(4999)
		expect(env.opened.length).toBe(3)
		await ms(1)
		expect(env.opened.length).toBe(4)
		await ms(5000)
		expect(env.opened.length).toBe(5)
		env.fail = false
		await ms(5000)
		expect(auto.state).toBe('connected')
		await ms(60000)
		expect(env.opened.length).toBe(6)
	})

	it('a disconnect by hand stops it until the user connects again', async () => {
		const {auto, env} = setup({ports: [knob]})
		auto.start()
		await ms(0)
		auto.pause()
		expect(auto.state).toBe('paused')
		env.plug(other)
		await ms(60000)
		expect(env.opened.length).toBe(1)
		auto.adopt() // connected by hand
		expect(auto.state).toBe('connected')
		auto.lost()
		await ms(1000)
		expect(env.opened.length).toBe(2)
		expect(auto.state).toBe('connected')
	})

	it('the toggle: off does nothing, on connects (and ends a pause)', async () => {
		const {auto, env} = setup({ports: [knob], enabled: false})
		auto.start()
		await ms(60000)
		expect(auto.state).toBe('off')
		expect(env.opened.length).toBe(0)
		auto.setEnabled(true)
		await ms(0)
		expect(auto.state).toBe('connected')
		auto.setEnabled(false) // leaves the open link alone
		expect(auto.state).toBe('connected')
		expect(env.closes).toBe(0)
		auto.lost()
		await ms(60000)
		expect(auto.state).toBe('off')
		auto.setEnabled(true)
		auto.pause()
		auto.setEnabled(true)
		await ms(0)
		expect(auto.state).toBe('connected')
	})

	it('release closes the port at once and keeps away; resume connects again', async () => {
		const {auto, env} = setup({ports: [knob]})
		auto.start()
		await ms(0)
		await auto.setReleased(true)
		expect(env.closes).toBe(1)
		expect(auto.state).toBe('released')
		env.plug(other)
		auto.lost()
		await ms(60000)
		expect(env.opened.length).toBe(1)
		expect(auto.state).toBe('released')
		await auto.setReleased(false)
		await ms(0)
		expect(env.opened.length).toBe(2)
		expect(auto.state).toBe('connected')
	})

	it('release while it is opening the port lets go as soon as the port is open', async () => {
		const {auto, env} = setup({ports: [knob]})
		let done = () => {}
		env.gate = new Promise<void>(r => (done = r))
		auto.start()
		await ms(0)
		expect(auto.state).toBe('connecting')
		await auto.setReleased(true)
		expect(auto.state).toBe('released')
		expect(env.closes).toBe(0)
		done()
		await ms(0)
		expect(env.closes).toBe(1)
		expect(auto.state).toBe('released')
		await ms(60000)
		expect(env.opened.length).toBe(1)
	})

	it('stop removes the listener and the pending try', async () => {
		const {auto, env} = setup()
		auto.start()
		auto.stop()
		expect(env.listeners.size).toBe(0)
		env.plug(knob)
		await ms(60000)
		expect(env.opened.length).toBe(0)
	})
})
