// Scratch preview for the turntable feels: a short synthesized loop whose
// playback rate follows the knob's velocity (backwards too). No assets.
// Copyright 2026 Baku Hashimoto. MIT.

const BPM = 100
const BEATS = 8
const OPEN_HZ = 18000

/** Two bars of a simple beat with a bass line, rendered into a buffer. */
function render(ctx: AudioContext): AudioBuffer {
	const sr = ctx.sampleRate
	const beat = 60 / BPM
	const n = Math.round(sr * beat * BEATS)
	const buf = ctx.createBuffer(1, n, sr)
	const d = buf.getChannelData(0)
	let seed = 12345
	const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1
	const bass = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49]
	for (let i = 0; i < n; i++) {
		const t = i / sr
		const b = t / beat
		const inBeat = (b % 1) * beat
		const half = ((b * 2) % 1) * (beat / 2)
		let v = 0
		// Kick on every beat, snare on 2 and 4, hats on the off-beats.
		v += Math.sin(2 * Math.PI * (45 * inBeat + 30 * (1 - Math.exp(-inBeat * 30)))) * Math.exp(-inBeat * 9) * 0.9
		if (Math.floor(b) % 2 === 1) v += rand() * Math.exp(-inBeat * 18) * 0.45
		v += rand() * Math.exp(-half * 60) * 0.12
		// Bass and a held chord tone so that pitch changes are easy to hear.
		const f = bass[Math.floor(b) % bass.length]
		v += Math.sign(Math.sin(2 * Math.PI * f * t)) * 0.12 * Math.exp(-inBeat * 3)
		v += (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t)) * 0.05
		d[i] = Math.tanh(v)
	}
	return buf
}

export class Scratch {
	private ctx: AudioContext | null = null
	private fwd: AudioBufferSourceNode | null = null
	private rev: AudioBufferSourceNode | null = null
	private fwdGain: GainNode | null = null
	private revGain: GainNode | null = null
	private filter: BiquadFilterNode | null = null

	/** Must be called from a user gesture (browsers block audio otherwise). */
	start() {
		if (this.ctx) {
			if (this.ctx.state === 'suspended') void this.ctx.resume()
			return
		}
		const ctx = new AudioContext()
		const buf = render(ctx)
		const back = ctx.createBuffer(1, buf.length, buf.sampleRate)
		back.getChannelData(0).set(Float32Array.from(buf.getChannelData(0)).reverse())
		const filter = ctx.createBiquadFilter()
		filter.type = 'lowpass'
		filter.frequency.value = OPEN_HZ
		filter.connect(ctx.destination)
		this.filter = filter
		const make = (b: AudioBuffer) => {
			const src = ctx.createBufferSource()
			src.buffer = b
			src.loop = true
			const gain = ctx.createGain()
			gain.gain.value = 0
			src.connect(gain).connect(filter)
			src.start()
			return [src, gain] as const
		}
		;[this.fwd, this.fwdGain] = make(buf)
		;[this.rev, this.revGain] = make(back)
		this.ctx = ctx
	}

	stop() {
		this.ctx?.close()
		this.ctx = this.fwd = this.rev = this.fwdGain = this.revGain = this.filter = null
	}

	/** amount 0..1: closes a low-pass from fully open down to 150 Hz (a hand muffling the sound). */
	setMuffle(amount: number) {
		if (!this.ctx || !this.filter) return
		const a = Math.min(1, Math.max(0, amount))
		this.filter.frequency.setTargetAtTime(OPEN_HZ * Math.pow(150 / OPEN_HZ, a), this.ctx.currentTime, 0.03)
	}

	/** rate: knob speed over the nominal speed. 1 = normal pitch, negative = backwards. */
	setRate(rate: number) {
		const ctx = this.ctx
		if (!ctx || !this.fwd || !this.rev || !this.fwdGain || !this.revGain) return
		const now = ctx.currentTime
		const mag = Math.min(4, Math.abs(rate))
		const on = mag > 0.03 ? 0.5 : 0
		const src = rate >= 0 ? this.fwd : this.rev
		src.playbackRate.setTargetAtTime(Math.max(0.03, mag), now, 0.015)
		this.fwdGain.gain.setTargetAtTime(rate >= 0 ? on : 0, now, 0.015)
		this.revGain.gain.setTargetAtTime(rate < 0 ? on : 0, now, 0.015)
	}
}
