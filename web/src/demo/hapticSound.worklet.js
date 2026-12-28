// Haptic sound: the simulated motor's torque played as sound, so detents,
// clicks, walls and textures can be heard on a screen without a knob.
// An AudioWorklet module (plain JS, loaded as is); HapticSynth is also
// importable on its own, for tests and for tuning offline.
// Copyright 2026 Baku Hashimoto. MIT.

/**
 * A knob body's ring, struck by every sudden change of torque: a few damped
 * modes, the way a plastic cap ticks. [Hz, decay s, level]
 */
const MODES = [
	[1250, 0.014, 0.55],
	[2350, 0.009, 1],
	[3900, 0.005, 0.5],
]
/** Level of the tick per unit of torque change (torque is a ratio of the motor's max). */
const TICK_GAIN = 0.9
/** Level of the torque itself, above HUM_HZ: a motor is a poor loudspeaker of its own drive. */
const HUM_GAIN = 0.8
const HUM_HZ = 20
/**
 * A low buzz (a purr at 35 Hz) is below what small speakers play: rectified, it
 * rattles in its harmonics, as a motor driven that low does. Above RATTLE_HZ.
 */
const RATTLE_GAIN = 2.5
const RATTLE_HZ = 90
/** A texture's grain scrapes: noise through the ring, as loud as the torque changes fast. */
const GRIT_GAIN = 0.05
/** Torque change per second at which the scrape is full. */
const GRIT_FULL = 15

/** Level of the tick as the knob passes into another detent, per unit of detentLevel. */
const DETENT_GAIN = 0.35
/** At this speed (rad/s) and above, a detent ticks at full level; slower, down to 0.3 of it. */
const DETENT_FULL_SPEED = 6

/** Ahead of the reader, s: what the page's frames hand over in bursts is smoothed out. */
const LATENCY = 0.04
/** More than this buffered (the page ran ahead) and the reader skips to LATENCY. */
const MAX_LAG = 0.15

export class HapticSynth {
	/** @param {number} sampleRate output rate */
	constructor(sampleRate) {
		this.sr = sampleRate
		this.rate = 4000
		this.buf = new Float32Array(1 << 14)
		this.cross = new Float32Array(1 << 14)
		/** How loud a detent passed ticks: the feel's detent strength, 0 for none or for a texture. */
		this.detentLevel = 0
		/** The feel is a texture (grain): it scrapes. */
		this.texture = false
		this.seed = 2026
		this.rect = 0 // low-pass of the rectified hum, for the rattle
		this.rattleK = 1 - Math.exp((-2 * Math.PI * RATTLE_HZ) / sampleRate)
		this.w = 0 // samples written (total)
		this.r = 0 // read position, fractional, in samples
		this.playing = false
		this.x = 0 // last torque read
		this.lp = 0 // low-pass of the torque, for the hum
		this.gain = 1
		this.modes = MODES.map(([hz, decay, level]) => {
			const rad = Math.exp(-1 / (decay * sampleRate))
			const w = (2 * Math.PI * hz) / sampleRate
			// Scaled so a step in torque rings about as loud in each mode.
			return {a1: 2 * rad * Math.cos(w), a2: -rad * rad, g: level * Math.sin(w), y1: 0, y2: 0}
		})
		this.humK = 1 - Math.exp((-2 * Math.PI * HUM_HZ) / sampleRate)
	}

	/** Torque samples at `rate` Hz, in order, and the speed where a detent was passed (0 elsewhere). */
	push(samples, crossings, rate) {
		this.rate = rate
		const n = this.buf.length
		for (let i = 0; i < samples.length; i++) {
			this.buf[(this.w + i) & (n - 1)] = samples[i]
			this.cross[(this.w + i) & (n - 1)] = crossings ? crossings[i] : 0
		}
		this.w += samples.length
		const lag = (this.w - this.r) / rate
		if (!this.playing && lag >= LATENCY) this.playing = true
		if (this.playing && lag > MAX_LAG) this.r = this.w - LATENCY * rate
	}

	/** Fill `out` with the next samples. */
	render(out) {
		const n = this.buf.length
		const step = this.rate / this.sr
		for (let i = 0; i < out.length; i++) {
			let x = this.x
			let strike = 0
			if (this.playing) {
				if (this.w - this.r < 2) {
					// Ran dry (the page stopped, or a hidden tab): hold, and wait to refill.
					this.playing = false
				} else {
					const k = Math.floor(this.r)
					const f = this.r - k
					x = this.buf[k & (n - 1)] * (1 - f) + this.buf[(k + 1) & (n - 1)] * f
					this.r += step
					// A detent passed within the input samples just read: strike once.
					for (let j = k + 1; j <= Math.floor(this.r); j++) {
						const v = this.cross[j & (n - 1)]
						if (v > 0) strike += this.detentLevel * (0.3 + 0.7 * Math.min(1, v / DETENT_FULL_SPEED))
					}
				}
			}
			const dx = x - this.x
			this.x = x
			let hit = dx + (DETENT_GAIN / TICK_GAIN) * strike
			if (this.texture) {
				this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
				const noise = this.seed / 2147483648 - 1
				hit += (GRIT_GAIN / TICK_GAIN) * Math.min(1, (Math.abs(dx) * this.sr) / GRIT_FULL) * noise
			}
			let tick = 0
			for (const m of this.modes) {
				const y = m.a1 * m.y1 + m.a2 * m.y2 + m.g * hit
				m.y2 = m.y1
				m.y1 = y
				tick += y
			}
			this.lp += (x - this.lp) * this.humK
			const ac = x - this.lp
			const r = Math.abs(ac)
			this.rect += (r - this.rect) * this.rattleK
			const s = (TICK_GAIN * tick + HUM_GAIN * ac + RATTLE_GAIN * (r - this.rect)) * this.gain
			// Soft limit: a hard wall hit stays loud without clipping.
			out[i] = s / (1 + Math.abs(s))
		}
	}
}

if (typeof registerProcessor === 'function') {
	registerProcessor(
		'haptic-sound',
		class extends AudioWorkletProcessor {
			constructor() {
				super()
				// eslint-disable-next-line no-undef
				this.synth = new HapticSynth(sampleRate)
				this.port.onmessage = e => {
					const d = e.data
					if (d.samples) this.synth.push(d.samples, d.crossings, d.rate)
					if (typeof d.gain === 'number') this.synth.gain = d.gain
					if (typeof d.detentLevel === 'number') this.synth.detentLevel = d.detentLevel
					if (typeof d.texture === 'boolean') this.synth.texture = d.texture
				}
			}
			process(_inputs, outputs) {
				const out = outputs[0]
				this.synth.render(out[0])
				for (let c = 1; c < out.length; c++) out[c].set(out[0])
				return true
			}
		}
	)
}
