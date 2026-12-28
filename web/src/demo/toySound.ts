// Sounds for the page-driven feels: a few synthesized blips, no assets.
// Copyright 2026 Baku Hashimoto. MIT.

import type {ToySound} from './toys'

/** One tone per radio station (a fifth apart, so they are easy to tell). */
const STATION_HZ = [196, 261.6, 329.6, 392, 523.3]

export class ToyAudio {
	private ctx: AudioContext | null = null
	private noise: AudioBuffer | null = null
	// Radio and flame: sources that keep running while their feel is selected.
	private bed: {stop(): void; set(s: ToySound): void} | null = null

	/** Must be called from a user gesture (browsers block audio otherwise). */
	start() {
		if (this.ctx) return
		try {
			this.ctx = new AudioContext()
		} catch {
			return // no audio: the feels work without
		}
		const ctx = this.ctx
		const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
		const d = buf.getChannelData(0)
		let seed = 2026
		for (let i = 0; i < d.length; i++) d[i] = ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1
		this.noise = buf
	}

	stop() {
		this.bed?.stop()
		this.bed = null
		void this.ctx?.close()
		this.ctx = this.noise = null
	}

	/** Stop the running sounds (radio, flame) when another feel is selected. */
	quiet() {
		this.bed?.stop()
		this.bed = null
	}

	/** Muted: nothing new sounds and the running sounds stop. */
	muted = false
	setMuted(on: boolean) {
		this.muted = on
		if (on) this.quiet()
	}

	play(s: ToySound) {
		const ctx = this.ctx
		if (!ctx || !this.noise || this.muted) return
		const t = ctx.currentTime
		if (s.type === 'note') {
			// A plucked comb: a sine with a quick attack and a long tail, plus its octave.
			for (const [mul, gain] of [[1, 0.3], [2, 0.08]]) {
				const o = ctx.createOscillator()
				const g = ctx.createGain()
				o.frequency.value = s.hz * mul
				g.gain.setValueAtTime(gain, t)
				g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2)
				o.connect(g).connect(ctx.destination)
				o.start(t)
				o.stop(t + 1.25)
			}
		} else if (s.type === 'beep') {
			for (const at of [0, 0.09]) {
				const o = ctx.createOscillator()
				const g = ctx.createGain()
				o.frequency.value = 2050
				g.gain.setValueAtTime(0.0001, t + at)
				g.gain.exponentialRampToValueAtTime(0.09, t + at + 0.004)
				g.gain.setValueAtTime(0.09, t + at + 0.045)
				g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.06)
				o.connect(g).connect(ctx.destination)
				o.start(t + at)
				o.stop(t + at + 0.07)
			}
		} else if (s.type === 'shutter') {
			// A dull knock of the mirror and a bright snap of the blades.
			for (const [hz, q, gain, len] of s.open ? [[240, 1, 0.8, 0.07], [3200, 1.5, 0.45, 0.03]] : [[170, 1, 0.55, 0.09], [2100, 1.5, 0.3, 0.04]]) {
				const src = ctx.createBufferSource()
				src.buffer = this.noise
				const f = ctx.createBiquadFilter()
				f.type = 'bandpass'
				f.frequency.value = hz
				f.Q.value = q
				const g = ctx.createGain()
				g.gain.setValueAtTime(gain, t)
				g.gain.exponentialRampToValueAtTime(0.0001, t + len)
				src.connect(f).connect(g).connect(ctx.destination)
				src.start(t, Math.random() * 0.5, len + 0.01)
			}
		} else if (s.type === 'tick' || s.type === 'spark' || s.type === 'clunk') {
			const src = ctx.createBufferSource()
			src.buffer = this.noise
			const f = ctx.createBiquadFilter()
			f.type = 'bandpass'
			f.frequency.value = s.type === 'clunk' ? 180 : s.type === 'spark' ? 5000 : 2200
			f.Q.value = s.type === 'clunk' ? 1 : 3
			const g = ctx.createGain()
			const len = s.type === 'clunk' ? 0.18 : 0.025
			g.gain.setValueAtTime(s.type === 'clunk' ? 0.9 : 0.35, t)
			g.gain.exponentialRampToValueAtTime(0.0001, t + len)
			src.connect(f).connect(g).connect(ctx.destination)
			src.start(t, Math.random() * 0.5, len + 0.01)
		} else if (s.type === 'ignite' || s.type === 'out') {
			// The flame catching: a short low burst. Going out: a soft breath.
			const src = ctx.createBufferSource()
			src.buffer = this.noise
			const f = ctx.createBiquadFilter()
			f.type = s.type === 'ignite' ? 'lowpass' : 'bandpass'
			f.frequency.value = s.type === 'ignite' ? 260 : 1100
			f.Q.value = 0.6
			const g = ctx.createGain()
			const len = s.type === 'ignite' ? 0.3 : 0.22
			g.gain.setValueAtTime(0.0001, t)
			g.gain.exponentialRampToValueAtTime(s.type === 'ignite' ? 1 : 0.18, t + 0.03)
			g.gain.exponentialRampToValueAtTime(0.0001, t + len)
			src.connect(f).connect(g).connect(ctx.destination)
			src.start(t, Math.random() * 0.5, len + 0.01)
		} else {
			if (!this.bed) this.bed = s.type === 'radio' ? this.radio(ctx) : this.flame(ctx)
			this.bed.set(s)
		}
	}

	private hiss(ctx: AudioContext, hz: number) {
		const src = ctx.createBufferSource()
		src.buffer = this.noise
		src.loop = true
		const f = ctx.createBiquadFilter()
		f.type = 'lowpass'
		f.frequency.value = hz
		const g = ctx.createGain()
		g.gain.value = 0
		src.connect(f).connect(g).connect(ctx.destination)
		src.start()
		return {src, g}
	}

	private radio(ctx: AudioContext) {
		const hiss = this.hiss(ctx, 6000)
		const tone = ctx.createOscillator()
		const fifth = ctx.createOscillator()
		const g = ctx.createGain()
		g.gain.value = 0
		tone.type = fifth.type = 'triangle'
		tone.connect(g)
		fifth.connect(g)
		g.connect(ctx.destination)
		tone.start()
		fifth.start()
		return {
			stop: () => {
				hiss.src.stop()
				tone.stop()
				fifth.stop()
			},
			set: (s: ToySound) => {
				if (s.type !== 'radio') return
				const now = ctx.currentTime
				const hz = STATION_HZ[s.station % STATION_HZ.length]
				tone.frequency.setTargetAtTime(hz, now, 0.01)
				fifth.frequency.setTargetAtTime(hz * 1.5, now, 0.01)
				g.gain.setTargetAtTime(0.12 * s.clarity ** 2, now, 0.03)
				hiss.g.gain.setTargetAtTime(0.1 * (1 - s.clarity) ** 2 + 0.004, now, 0.03)
			},
		}
	}

	private flame(ctx: AudioContext) {
		const hiss = this.hiss(ctx, 900)
		return {
			stop: () => hiss.src.stop(),
			set: (s: ToySound) => {
				if (s.type === 'flame') hiss.g.gain.setTargetAtTime(0.12 * s.level, ctx.currentTime, 0.08)
			},
		}
	}
}
