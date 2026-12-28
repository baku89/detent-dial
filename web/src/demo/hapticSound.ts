// Haptic sound on the page: the simulator's motor torque, played through the
// AudioWorklet in hapticSound.worklet.js. Only the simulator gives the torque at
// the control rate; with a real knob the hand feels it and nothing plays.
// Copyright 2026 Baku Hashimoto. MIT.

import type {SimulatorTransport} from '../lib'

export class HapticSound {
	private ctx: AudioContext | null = null
	private node: AudioWorkletNode | null = null
	private starting: Promise<void> | null = null
	private sim: SimulatorTransport | null = null
	private level = 0
	private texture = false
	private on = true

	/** Must be called from a user gesture (browsers keep audio off otherwise). Safe to call again. */
	start(): Promise<void> {
		if (this.ctx) {
			if (this.ctx.state === 'suspended') void this.ctx.resume()
			return this.starting ?? Promise.resolve()
		}
		try {
			this.ctx = new AudioContext({latencyHint: 'interactive'})
		} catch {
			return Promise.resolve() // no audio: the page works without
		}
		const ctx = this.ctx
		this.starting = ctx.audioWorklet
			.addModule(new URL('./hapticSound.worklet.js', import.meta.url))
			.then(() => {
				const node = new AudioWorkletNode(ctx, 'haptic-sound', {outputChannelCount: [1]})
				node.port.postMessage({gain: this.on ? 1 : 0, detentLevel: this.level, texture: this.texture})
				node.connect(ctx.destination)
				this.node = node
			})
			.catch(e => console.warn('haptic sound:', e))
		return this.starting
	}

	/** Play this simulator's motor, or nothing (null: a real knob, or none). */
	follow(sim: SimulatorTransport | null) {
		if (this.sim === sim) return
		if (this.sim) this.sim.onTorque = null
		this.sim = sim
		if (sim)
			sim.onTorque = (samples, crossings, rate) => {
				if (!this.node || !this.on) return
				this.node.port.postMessage({samples, crossings, rate}, [samples.buffer, crossings.buffer])
			}
	}

	/**
	 * What the feel sounds like besides its torque: how loud a detent passed ticks
	 * (its detent strength, 0 for none) and whether its grain scrapes (a texture).
	 */
	setFeel(detentLevel: number, texture: boolean) {
		this.level = detentLevel
		this.texture = texture
		this.node?.port.postMessage({detentLevel, texture})
	}

	setEnabled(on: boolean) {
		this.on = on
		this.node?.port.postMessage({gain: on ? 1 : 0})
	}
}
