// Play and pause for the timecode feel: the film runs on the page, the knob stays where it is.
// Copyright 2026 Baku Hashimoto. MIT.

export const FPS = 24
/** rad/s. Faster than stepping frame by frame: the knob coasts or is being spun. */
const SPINNING = 3
/** ms. A press this soon after the knob was spinning was there to stop it. */
const BRAKE = 500

/** Frames played, on top of the ones the knob was turned: turning still scrubs while it plays. */
export class Playback {
	playing = false
	private played = 0
	private since = 0
	private spunAt = -Infinity

	/** Every state of the knob: its speed. */
	watch(velocity: number, now: number) {
		if (Math.abs(velocity) > SPINNING) this.spunAt = now
	}
	/** The knob was pressed: play or pause, but a press on a spinning knob only stops. */
	press(now: number) {
		if (this.playing || now - this.spunAt > BRAKE) this.toggle(now)
	}
	toggle(now: number) {
		if (this.playing) this.played = this.frames(now)
		this.playing = !this.playing
		this.since = now
	}
	reset() {
		this.playing = false
		this.played = 0
	}
	/** How far into the current frame it is, 0..1. */
	phase(now: number) {
		return this.playing ? (((now - this.since) / 1000) * FPS) % 1 : 0
	}
	frames(now: number) {
		return this.played + (this.playing ? Math.floor(((now - this.since) / 1000) * FPS) : 0)
	}
}
