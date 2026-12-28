/** Types for hapticSound.worklet.js (plain JS, loaded by the AudioWorklet as is). */
export declare class HapticSynth {
	constructor(sampleRate: number)
	/** How loud a detent passed ticks (the feel's detent strength; 0 for none). */
	detentLevel: number
	/** The feel is a texture: its grain scrapes. */
	texture: boolean
	gain: number
	/** Samples written and the read position, in input samples. */
	readonly w: number
	readonly r: number
	push(samples: Float32Array, crossings: Float32Array | null, rate: number): void
	render(out: Float32Array): void
}
