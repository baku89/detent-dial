// The click of a press: how it feels is one setting for the knob. Whether there is one is up to the feel (Composer.press).
// Copyright 2026 Baku Hashimoto. MIT.
import type {Profile} from '../lib'

/** Strengths are ratios of the torque limit, lengths are ms. A strength of 0 = no click. */
export interface ClickShape {
	press: number
	pressMs: number
	release: number
	releaseMs: number
	/** One push instead of a push and pull. */
	oneSided: boolean
}
export type ClickStyle = 'button' | 'mouse' | 'key' | 'soft' | 'thud'
/** Short and two-sided, or the knob visibly turns (see `click` in toys.ts). */
export const clickStyles: Record<ClickStyle, {label: string; shape: ClickShape}> = {
	button: {label: 'Button', shape: {press: 0.4, pressMs: 5, release: 0.18, releaseMs: 5, oneSided: false}},
	mouse: {label: 'Mouse', shape: {press: 0.35, pressMs: 3, release: 0.25, releaseMs: 3, oneSided: false}},
	key: {label: 'Key switch', shape: {press: 0.5, pressMs: 5.5, release: 0.35, releaseMs: 5, oneSided: false}},
	soft: {label: 'Soft', shape: {press: 0.2, pressMs: 8, release: 0, releaseMs: 8, oneSided: false}},
	thud: {label: 'Thud', shape: {press: 0.45, pressMs: 8, release: 0.15, releaseMs: 8, oneSided: false}},
}

export interface PressClick extends ClickShape {
	style: ClickStyle | 'custom'
}
export const defaultPressClick = (): PressClick => ({style: 'button', ...clickStyles.button.shape})

/** Settings saved earlier, with anything missing or odd replaced by the default. */
export function parsePressClick(json: string | null): PressClick {
	const out = defaultPressClick()
	try {
		const saved = JSON.parse(json ?? 'null') as Record<string, unknown> | null
		if (!saved || typeof saved !== 'object') return out
		for (const [key, value] of Object.entries(out)) {
			const v = saved[key]
			if (typeof v === typeof value && (typeof v !== 'number' || (Number.isFinite(v) && v >= 0))) Object.assign(out, {[key]: v})
		}
		if (out.style !== 'custom' && !Object.hasOwn(clickStyles, out.style)) out.style = 'custom'
		// A preset is what it is now, not what it was when it was saved.
		if (out.style !== 'custom') Object.assign(out, clickStyles[out.style].shape)
	} catch {
		// not ours: the default
	}
	return out
}

/** The press click as profile fields. */
export function pressClickFields(c: PressClick, on: boolean) {
	return {
		pressClickAmp: on ? c.press : 0,
		pressClickMs: c.pressMs,
		releaseClickAmp: on ? c.release : 0,
		releaseClickMs: c.releaseMs,
		pressOneSided: c.oneSided,
	} satisfies Partial<Profile>
}
