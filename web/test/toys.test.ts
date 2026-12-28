// The page-driven feels (src/demo/toys.ts) against the simulator: each one does
// its thing, never trips the oscillation guard, and comes to rest.
// Copyright 2026 Baku Hashimoto. MIT.

import {describe, expect, it} from 'vitest'

import {clockText, FOCUS_MS, GESTURE, hslToRgb, rgbToHsl, PRIZES, SQUEEZE, STATIONS, STOVE, toys, TUNE, type ToyId, type ToyIO, type ToySound} from '../src/demo/toys'
import {DetentDial} from '../src/lib/dial'
import {SF} from '../src/lib/protocol'
import {SimulatorTransport} from '../src/lib/simulator'

const DEG = Math.PI / 180

async function rig(id: ToyId, handMaxTorque = 0.12, torqueDelay = 0) {
	const sim = new SimulatorTransport({autoRun: false, rotor: {handMaxTorque, torqueDelay}})
	const dial = new DetentDial({streamHz: 200})
	await dial.connect(sim)
	let t = 0
	let seed = 7
	let chain: Promise<unknown> = Promise.resolve()
	const sounds: ToySound[] = []
	const lights: string[] = []
	const count = (type: ToySound['type']) => sounds.filter(s => s.type === type).length
	const io: ToyIO = {
		setProfile: p => void (chain = chain.then(() => dial.setProfile(p)).catch(() => {})),
		setTriggers: list => void (chain = chain.then(() => dial.setTriggers(list)).catch(() => {})),
		pulse: (amp, ms, oneSided) => void dial.pulse(amp, ms, oneSided),
		setForce: (torque, holdMs) => void dial.setForce(torque, holdMs),
		color: () => lights.at(-1) ?? '#2680d9',
		setColor: c => void lights.push(c),
		sound: s => void sounds.push(s),
		now: () => t,
		random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
		timeOfDay: () => 12 * 3600,
	}
	const toy = toys[id](io)
	let guard = false
	let peak = 0
	dial.on('state', s => {
		if (s.flags & SF.RUNAWAY) guard = true
		peak = Math.max(peak, Math.abs(s.torque))
		toy.state(s)
	})
	dial.on('trigger', e => toy.trigger?.(e.index, e.state))
	const run = async (ms: number, each?: (i: number) => void) => {
		for (let i = 0; i < ms; i += 5) {
			each?.(i)
			sim.step(5)
			t += 5
			for (let k = 0; k < 8; k++) await Promise.resolve()
		}
	}
	/** Turn by `delta` rad with the hand at `speed` rad/s, and keep holding. */
	const turn = async (delta: number, speed = 3) => {
		if (!sim.isGrabbed) sim.grab()
		const from = hand
		const ms = Math.max(5, (Math.abs(delta) / speed) * 1000)
		await run(ms, i => sim.drag(from + (delta * Math.min(ms, i + 5)) / ms))
		hand = from + delta
	}
	let hand = 0
	const grab = () => {
		sim.grab()
		hand = sim.rotorAngle
	}
	const still = async () => {
		let lo = Infinity
		let hi = -Infinity
		await run(300, () => {
			lo = Math.min(lo, sim.rotorAngle)
			hi = Math.max(hi, sim.rotorAngle)
		})
		return hi - lo
	}
	toy.start()
	await run(300)
	return {sim, dial, toy, sounds, lights, count, run, turn, grab, still, state: () => dial.state!, ok: () => !guard && peak <= 0.5 + 1e-6}
}

describe('page-driven feels', () => {
	it('Phone: wind to a digit, let go, it returns ticking once per pulse and dials the digit', async () => {
		const r = await rig('phone')
		const STEP = 30 * DEG
		for (const [digit, pulses] of [['3', 3], ['0', 10]] as const) {
			const before = r.count('tick')
			r.grab()
			await r.turn((pulses + 0.2) * STEP, 4)
			await r.run(200)
			expect(r.toy.detail).toBe(digit)
			r.sim.release()
			await r.run(2500)
			expect(r.toy.text.endsWith(digit)).toBe(true)
			expect(r.count('tick') - before).toBe(pulses)
			expect(r.state().angle).toBeLessThan(0.1)
		}
		expect(r.toy.text).toBe('30')
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Phone with 4 ms of torque delay: the return ends at rest on the stop, without trembling, and still counts', async () => {
		const r = await rig('phone', 0.12, 0.004)
		const STEP = 30 * DEG
		for (const pulses of [1, 5, 10]) {
			const before = r.count('tick')
			r.grab()
			await r.turn((pulses + 0.2) * STEP, 4)
			await r.run(200)
			r.sim.release()
			await r.run(3000)
			expect(r.count('tick') - before).toBe(pulses)
			expect(r.toy.text.endsWith(String(pulses % 10))).toBe(true)
			// At rest on the stop: no velocity, and the torque hardly moves.
			let lo = Infinity
			let hi = -Infinity
			let fastest = 0
			await r.run(1000, () => {
				lo = Math.min(lo, r.state().torque)
				hi = Math.max(hi, r.state().torque)
				fastest = Math.max(fastest, Math.abs(r.sim.rotorSpeed))
			})
			expect(hi - lo).toBeLessThan(0.02)
			expect(fastest).toBeLessThan(0.05)
			expect(r.state().angle).toBeLessThan(0.05)
			expect(r.state().flags & SF.RESTING).toBeTruthy()
		}
		expect(r.toy.text).toBe('150')
		expect(r.ok()).toBe(true)
	})

	it('Safe: right to 10, left to 30, right to 20 opens it; a press locks it again', async () => {
		const r = await rig('safe')
		const STEP = (2 * Math.PI) / 40
		r.grab()
		await r.turn(10 * STEP + 0.03, 2)
		await r.run(100)
		expect(r.toy.detail.startsWith('*R10')).toBe(true)
		await r.turn(-20 * STEP - 0.06, 2)
		await r.run(100)
		expect(r.toy.detail).toContain('*L30')
		expect(r.toy.text).toBe('30')
		await r.turn(30 * STEP + 0.06, 2)
		await r.run(100)
		expect(r.toy.text).toBe('OPEN')
		expect(r.count('clunk')).toBe(1)
		r.sim.release()
		await r.run(3000)
		r.sim.setPress(1.5)
		await r.run(100)
		r.sim.setPress(0)
		await r.run(500)
		expect(r.toy.text).not.toBe('OPEN')
		expect(r.toy.detail.startsWith('R10')).toBe(true)
		// A wrong turn after the first number starts it over.
		r.grab()
		const at = Math.round(r.state().angle / STEP)
		await r.turn((50 - (((at % 40) + 40) % 40)) * STEP + 0.03, 2) // on to 10
		await r.run(100)
		expect(r.toy.detail.startsWith('*R10')).toBe(true)
		await r.turn(4 * STEP, 2) // on past it instead of turning back
		await r.run(100)
		expect(r.toy.detail.startsWith('R10')).toBe(true)
		r.sim.release()
		await r.run(1500)
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Music box: turning forward plucks the tune note by note', async () => {
		const r = await rig('musicbox')
		r.grab()
		await r.turn(7.5 * 20 * DEG, 1.5)
		r.sim.release()
		await r.run(1500)
		const notes = r.sounds.filter(s => s.type === 'note')
		expect(notes.length).toBe(7)
		expect(r.toy.text).toBe(TUNE[6])
		expect(r.toy.detail).toBe(`7 / ${TUNE.length}`)
		// Faster, and the notes still come one by one.
		r.grab()
		await r.turn(7 * 20 * DEG, 8)
		r.sim.release()
		await r.run(1500)
		expect(r.sounds.filter(s => s.type === 'note').length).toBe(14)
		expect(r.toy.text).toBe(TUNE[13])
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Reel: the fish pulls line out now and then; reeling in catches it', async () => {
		const r = await rig('reel')
		let most = 0
		await r.run(12000, () => {
			most = Math.max(most, parseFloat(r.toy.text) || 0)
		})
		expect(most).toBeGreaterThan(12.5) // it started with 12 m
		r.grab()
		for (let i = 0; i < 40 && r.toy.text !== 'Caught!'; i++) await r.turn(4, 8)
		expect(r.toy.text).toBe('Caught!')
		r.sim.release()
		await r.run(1500)
		expect(await r.still()).toBeLessThan(0.002)
		await r.run(3000)
		expect(r.toy.text.endsWith(' m')).toBe(true) // a new fish
		expect(r.ok()).toBe(true)
	})

	it('Wind-up: holds what was wound, heavier the fuller it is, and runs down on a press', async () => {
		const r = await rig('windup')
		r.grab()
		await r.turn(0.5 * Math.PI, 5)
		await r.run(300)
		const light = Math.abs(r.state().torque)
		await r.turn(3.5 * Math.PI, 5)
		await r.run(300)
		const heavy = Math.abs(r.state().torque)
		expect(heavy).toBeGreaterThan(light + 0.03)
		r.sim.release()
		await r.run(1500)
		// The ratchet holds it within a tooth.
		expect(r.state().angle).toBeGreaterThan(4 * Math.PI - 35 * DEG)
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.toy.text).toBe(`${Math.round((r.state().angle / (6 * Math.PI)) * 100)}%`)
		r.sim.setPress(1.5)
		await r.run(100)
		r.sim.setPress(0)
		await r.run(300)
		const early = Math.abs(r.state().velocity)
		let late = 0
		for (let i = 0; i < 400 && r.state().angle > 1.5; i++) await r.run(50)
		late = Math.abs(r.state().velocity)
		expect(early).toBeGreaterThan(late * 1.3)
		expect(late).toBeGreaterThan(0.1)
		await r.run(8000)
		expect(r.state().angle).toBeLessThan(0.1)
		expect(r.toy.text).toBe('0%')
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Fortune: a flick spins on over the pegs, slows down and stops on a prize between two pegs', async () => {
		const r = await rig('fortune')
		r.grab()
		await r.turn(2.5, 14)
		r.sim.release()
		await r.run(200)
		await r.run(15000)
		const STEP = (2 * Math.PI) / PRIZES.length
		expect(r.state().angle).toBeGreaterThan(2.5 + 4 * STEP) // it ran on well past where the hand let go
		expect(r.count('tick')).toBeGreaterThan(8)
		expect(PRIZES).toContain(r.toy.text)
		expect(r.toy.text).toBe(PRIZES[Math.round(r.state().angle / STEP) % PRIZES.length])
		const off = r.state().angle / STEP - Math.round(r.state().angle / STEP)
		expect(Math.abs(off)).toBeLessThan(0.2)
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Radio: static between the stations, clear in the notch of one', async () => {
		const r = await rig('radio')
		const SWEEP = 300 * DEG
		expect(r.toy.detail).toBe('') // it starts at 0.4 of the dial, between Jazz and Classic
		r.grab()
		await r.turn((STATIONS[2].at - 0.4) * SWEEP - 3 * DEG, 0.5)
		r.sim.release()
		await r.run(2500)
		expect(r.toy.detail).toBe('Classic')
		expect(Math.abs(r.state().angle / SWEEP - 0.5)).toBeLessThan(0.002)
		expect(r.toy.text).toBe('92.0 MHz')
		const heard = r.sounds.filter(s => s.type === 'radio')
		expect(heard.some(h => h.type === 'radio' && h.clarity === 0 && h.station === 1)).toBe(true)
		expect(heard.at(-1)).toMatchObject({station: 2})
		expect((heard.at(-1) as {clarity: number}).clarity).toBeGreaterThan(0.95)
		// Heavy between the stations, and it stays where it is left.
		r.grab()
		await r.turn(0.1 * SWEEP, 2)
		expect(Math.abs(r.state().torque)).toBeGreaterThan(0.06)
		r.sim.release()
		await r.run(1500)
		expect(r.toy.detail).toBe('')
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.ok()).toBe(true)
	})

	it('Clock: one tick a second; holding it stops it, turning it sets it, letting go lets it run on', async () => {
		const r = await rig('clock')
		expect(clockText(12 * 3600 + 61)).toBe('12:01:01')
		const start = r.state().index
		const seen: number[] = []
		await r.run(20000, i => i % 1000 === 995 && seen.push(r.state().index - start))
		// Exactly one detent per second, never two.
		const first = seen[0]
		expect(first).toBeGreaterThanOrEqual(0)
		expect(first).toBeLessThanOrEqual(1)
		expect(seen).toEqual(seen.map((_, k) => first + k))
		expect(r.toy.text).toBe(clockText(12 * 3600 + r.state().index - start))
		// Between two ticks it stands still.
		// Held: it stays.
		r.grab()
		const held = r.state().index
		await r.run(4000)
		expect(r.state().index).toBe(held)
		// Turned 10 ticks on: the time is 10 s later.
		await r.turn(10 * 6 * DEG, 1)
		await r.run(200)
		expect(r.state().index).toBe(held + 10)
		expect(r.toy.text).toBe(clockText(12 * 3600 + held + 10 - start))
		r.sim.release()
		await r.run(5000)
		expect(r.state().index - held - 10).toBeGreaterThanOrEqual(4)
		expect(r.state().index - held - 10).toBeLessThanOrEqual(5)
		expect(r.ok()).toBe(true)
	})

	it('Stove: blocked without a press, pressed to the stop it sparks and lights at full, back to low, over the hump to Off', async () => {
		// A hand that does not force it: at most 0.012 N m (the motor holds 0.0175 at the torque limit of 0.5).
		const r = await rig('stove', 0.012)
		const {full: FULL, low: LOW} = STOVE
		const at = () => -r.state().rawAngle
		expect(r.toy.marks?.map(m => m.label)).toEqual(['止', '弱', '点火 強'])
		// Not pressed: Off is a stop both ways.
		for (const way of [-1, 1]) {
			r.grab()
			await r.turn(way, 3)
			await r.run(300)
			// Pushed against for seconds, the supply budget (0.2) lets the motor hold only
			// about 0.007 N m and the stop gives a little, rather than the USB host cutting
			// the power (incident 2026-12-08, Stove). It still reads Off.
			expect(Math.abs(at())).toBeLessThan(0.15)
			expect(r.toy.text).toBe('OFF')
			r.sim.release()
			await r.run(500)
		}
		expect(r.count('spark')).toBe(0)
		// Pressed and turned part of the way: no sparks, and let go it springs back to Off.
		r.sim.setPress(1.5)
		await r.run(100)
		r.grab()
		await r.turn(-60 * DEG, 3)
		await r.run(300)
		expect(at()).toBeGreaterThan(50 * DEG)
		expect(r.toy.text).toBe('IGNITE')
		expect(r.count('spark')).toBe(0)
		r.sim.setPress(0)
		r.sim.release()
		await r.run(2500)
		expect(r.toy.text).toBe('OFF')
		expect(at()).toBeLessThan(0.05)
		// To the stop but let go too early: sparks, no flame, back to Off.
		r.sim.setPress(1.5)
		await r.run(100)
		r.grab()
		await r.turn(-FULL - 0.2, 4)
		await r.run(150)
		expect(r.count('spark')).toBeGreaterThanOrEqual(1)
		r.sim.setPress(0)
		r.sim.release()
		await r.run(3000)
		expect(r.count('ignite')).toBe(0)
		expect(r.toy.level).toBe(0)
		expect(r.toy.text).toBe('OFF')
		expect(at()).toBeLessThan(0.05)
		// Held in at the stop: sparks about 8 a second, lit at full after half a second.
		const sparks = r.count('spark')
		r.sim.setPress(1.5)
		await r.run(100)
		r.grab()
		await r.turn(-FULL - 0.2, 4)
		await r.run(600)
		expect(r.count('ignite')).toBe(1)
		expect(r.toy.text).toBe('HIGH')
		expect(r.toy.level).toBe(1)
		expect(r.count('spark') - sparks).toBeGreaterThanOrEqual(4)
		// Let go: it stays lit at the stop, and the igniter runs on for about a second.
		r.sim.setPress(0)
		r.sim.release()
		await r.run(1500)
		const total = r.count('spark') - sparks
		expect(total).toBeGreaterThanOrEqual(10)
		expect(total).toBeLessThanOrEqual(15)
		expect(r.toy.text).toBe('HIGH')
		expect(at()).toBeGreaterThan(FULL - 0.05)
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.count('spark') - sparks).toBe(total)
		// Half way back: a medium flame, and it stays where it is left (a pot).
		r.grab()
		await r.turn(45 * DEG + 0.2, 2)
		r.sim.release()
		await r.run(1000)
		expect(r.toy.text).toBe('MEDIUM')
		expect(await r.still()).toBeLessThan(0.002)
		// On to low: it settles in the notch there.
		r.grab()
		await r.turn(at() - LOW - 3 * DEG, 2)
		r.sim.release()
		await r.run(1500)
		expect(Math.abs(at() - LOW)).toBeLessThan(4 * DEG)
		expect(r.toy.text).toBe('LOW')
		expect(r.toy.level).toBeCloseTo(0.15, 1)
		expect(r.count('out')).toBe(0)
		// Over the hump: it drops into Off, the flame goes out and it locks again.
		r.grab()
		await r.turn(LOW - 6 * DEG, 2)
		r.sim.release()
		await r.run(2000)
		expect(r.count('out')).toBe(1)
		expect(r.toy.text).toBe('OFF')
		expect(r.toy.level).toBe(0)
		expect(at()).toBeLessThan(0.05)
		r.grab()
		await r.turn(-1, 3)
		await r.run(300)
		expect(at()).toBeLessThan(0.15) // gives a little under the supply budget, as above
		r.sim.release()
		await r.run(1000)
		expect(await r.still()).toBeLessThan(0.002)
		expect(r.state().flags & SF.RESTING).toBeTruthy()
		expect(r.ok()).toBe(true)
	})
})

describe('pressing', () => {
	type Rig = Awaited<ReturnType<typeof rig>>
	const push = async (r: Rig, ms: number, level = 1.3, gap = 100) => {
		r.sim.setPress(level)
		await r.run(ms)
		r.sim.setPress(0)
		await r.run(gap)
	}

	it('Push button: every press switches it over, with a click of its own', async () => {
		const r = await rig('button')
		expect(r.toy.text).toBe('OFF')
		expect(r.dial.wireProfile!.pressClickAmp).toBeGreaterThan(0)
		await push(r, 100)
		expect(r.toy.text).toBe('ON')
		await push(r, 600)
		expect(r.toy.text).toBe('OFF')
		expect(r.ok()).toBe(true)
	})
	it('Push menu: up and down go through the values, turning sets the one it is on', async () => {
		const r = await rig('menu')
		const tilt = async (y: number) => {
			r.sim.setTilt(0, y)
			await r.run(150)
			r.sim.setTilt(0, 0.3 * y) // not all the way back at once
			await r.run(250)
		}
		expect(r.toy.text).toBe('Volume 50%')
		await tilt(1)
		expect(r.toy.text).toBe('Volume 50%') // the first already
		expect(r.count('tick')).toBe(0)
		await tilt(-1)
		expect(r.toy.text).toBe('Bass 50%')
		r.grab()
		await r.turn(4 * 9 * DEG)
		await r.run(300)
		expect(r.toy.text).toBe('Bass 70%')
		await tilt(-1)
		expect(r.toy.text).toBe('Treble 50%')
		await r.turn(-2 * 9 * DEG)
		await r.run(300)
		expect(r.toy.text).toBe('Treble 40%')
		await tilt(1)
		expect(r.toy.text).toBe('Bass 70%')
		expect(r.toy.menu!.items.map(i => i.level)).toEqual([0.5, 0.7, 0.4, 0.5])
		expect(r.count('tick')).toBe(3)
		expect(r.ok()).toBe(true)
	})
	it('Shutter: half way focuses and locks, pressing through takes one picture and keeps the focus', async () => {
		const r = await rig('shutter')
		expect(r.toy.text).toBe('1/60')
		const shutters = (open: boolean) => r.sounds.filter(s => s.type === 'shutter' && s.open === open).length
		// An ordinary press, above the knob's own threshold, takes nothing.
		r.sim.setPress(1.6)
		await r.run(100)
		expect(r.toy.finder!.locked).toBe(false)
		await r.run(FOCUS_MS)
		expect(r.toy.finder!.locked).toBe(true)
		expect(r.count('beep')).toBe(1)
		expect(shutters(true)).toBe(0)
		// Through, held down, back to half way and through again: two pictures on one focus.
		r.sim.setPress(2.4)
		await r.run(600)
		expect([shutters(true), shutters(false)]).toEqual([1, 1])
		r.sim.setPress(0.8)
		await r.run(200)
		expect(r.toy.finder!.locked).toBe(true)
		r.sim.setPress(2.4)
		await r.run(200)
		expect(shutters(true)).toBe(2)
		expect(r.count('beep')).toBe(1)
		r.sim.setPress(0)
		await r.run(200)
		expect(r.toy.finder!.locked).toBe(false)
		expect(shutters(true)).toBe(2)
		expect(r.ok()).toBe(true)
	})
	it('Shutter: turning sets the speed, and a slow one closes that much later', async () => {
		const r = await rig('shutter')
		r.grab()
		await r.turn(5 * 24 * DEG)
		await r.run(300)
		r.sim.release()
		await r.run(200)
		expect(r.toy.text).toBe('1/2')
		r.sim.setPress(2.4)
		await r.run(300)
		expect(r.toy.finder!.open).toBe(true)
		r.sim.setPress(0)
		await r.run(400)
		expect(r.toy.finder!.open).toBe(false)
	})
	it('Squeeze: the value follows the push and ticks once per tenth', async () => {
		const r = await rig('squeeze')
		await r.run(1000, i => r.sim.setPress((SQUEEZE.full * i) / 995))
		expect(r.toy.text).toBe('100%')
		expect(r.count('tick')).toBeGreaterThanOrEqual(9)
		expect(r.count('tick')).toBeLessThanOrEqual(11)
		const n = r.count('tick')
		await r.run(500, i => r.sim.setPress(1.1 + (i % 10 ? 0.04 : -0.04)))
		expect(r.count('tick') - n).toBeLessThanOrEqual(2) // down to the new level, no rattle
		r.sim.setPress(0)
		await r.run(100)
		expect(r.toy.text).toBe('0%')
	})
	it('Color: turning is the hue, leaning the saturation and lightness, with one click at each end', async () => {
		expect([hslToRgb({h: 0, s: 1, l: 0.5}), hslToRgb({h: 120, s: 1, l: 0.25}), hslToRgb({h: 77, s: 0.5, l: 1})]).toEqual([[255, 0, 0], [0, 128, 0], [255, 255, 255]])
		const back = rgbToHsl([38, 128, 217])
		expect([back.h, back.s, back.l].map(v => Math.round(v * 100) / 100)).toEqual([209.83, 0.7, 0.5])
		const r = await rig('color')
		const c = r.toy.hsl!
		expect(c.h).toBeCloseTo(210, 0)
		r.grab()
		await r.turn(60 * DEG)
		await r.run(100)
		expect(Math.abs(c.h - 270)).toBeLessThan(4)
		expect(c.s).toBeCloseTo(0.7, 1)
		const before = {...c}
		expect(r.lights.length).toBeGreaterThan(2)
		// Right: up to the end, one click however long it is held.
		r.sim.setTilt(1, 0.2)
		await r.run(1500)
		expect([c.s, c.l]).toEqual([1, before.l])
		expect(r.count('tick')).toBe(1)
		// A little turned under the leaning hand: the hue stays, and does not jump on letting go.
		const h = c.h
		await r.turn(5 * DEG, 0.5)
		expect(c.h).toBeCloseTo(h, 1)
		r.sim.setTilt(0, 0)
		await r.run(100)
		expect(Math.abs(c.h - h)).toBeLessThan(1)
		// The same way again: it is at the end already, and says so once.
		r.sim.setTilt(1, 0)
		await r.run(300)
		expect(r.count('tick')).toBe(2)
		r.sim.setTilt(0, 0)
		await r.run(100)
		// Down: dark, and left: gray. A light touch does nothing.
		r.sim.setTilt(0, -1)
		await r.run(1200)
		r.sim.setTilt(0, 0)
		await r.run(100)
		r.sim.setTilt(-0.25, 0)
		await r.run(500)
		expect([c.s, c.l]).toEqual([1, 0])
		expect(r.toy.text).toBe('#000000')
		expect(r.count('tick')).toBe(3)
		expect(r.lights.at(-1)).toBe('#000000')
		// A hand that turns the knob and leans on it only turns.
		await r.turn(40 * DEG, 2)
		r.sim.setTilt(-1, 0)
		await r.turn(60 * DEG, 2)
		r.sim.setTilt(0, 0)
		await r.run(100)
		expect(c.s).toBe(1)
		expect(r.ok()).toBe(true)
	})
	it('Color: what is left of the tilt after a hard push does not move it, and a drift does not', async () => {
		const r = await rig('color')
		const c = r.toy.hsl!
		const shake = (i: number) => 0.03 * Math.sin(i / 25)
		await r.run(300, i => r.sim.setTilt(-0.8 + shake(i), 0.1))
		// Let go: it falls back most of the way and creeps on from there for half a minute.
		await r.run(100, i => r.sim.setTilt(-0.8 + 0.4 * (i / 100), -0.05))
		await r.run(600, () => r.sim.setTilt(-0.4, -0.1))
		const at = {...c}
		await r.run(30000, i => r.sim.setTilt(0.4 * (i / 30000) - 0.4, 0.1 * (i / 30000) - 0.1))
		await r.run(20000, i => r.sim.setTilt(0.5 * (i / 20000), -0.4 * (i / 20000)))
		expect([c.s, c.l]).toEqual([at.s, at.l])
		// From that rest a push still counts, and half way over takes the whole range in about a second.
		await r.run(1300, i => r.sim.setTilt(0.5 - Math.min(0.55, i / 200) + shake(i), -0.4))
		expect(c.s).toBe(0)
		expect(c.l).toBe(at.l)
	})
	it('Tap, hold: tells the three apart', async () => {
		const r = await rig('gestures')
		await push(r, 80, 1.3, GESTURE.doubleMs + 100)
		expect(r.toy.text).toBe('SINGLE')
		await push(r, 80, 1.3, 100)
		await push(r, 80, 1.3, GESTURE.doubleMs + 100)
		expect(r.toy.text).toBe('DOUBLE')
		await push(r, GESTURE.holdMs + 100, 1.3, GESTURE.doubleMs + 100)
		expect(r.toy.text).toBe('HOLD')
	})
})
