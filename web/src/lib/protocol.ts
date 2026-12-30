// Detent Dial wire protocol. Mirrors firmware/lib/dd_core/dd_protocol.h.
// Copyright 2026 Baku Hashimoto. MIT.
//
// Framing: COBS([type u8][payload ...][crc16-ccitt LE]) followed by 0x00.
// Little-endian, float32. Angles in radians (positive = clockwise seen from
// above), torques as ratios (-1..1) of the available torque.

/**
 * 10: speed curve, ProfileHeader is 160 bytes. 9: jog and assist fields, 124 bytes. 5: drive (turntable) fields, ProfileHeader is 112 bytes. 4: free-wheel
 * (flyEngage replaces the flywheel inertia of version 3). 3: flywheel, speed
 * fade and buzz, 104 bytes. 1: 80 bytes, none of these.
 */
export const PROTOCOL_VERSION = 14 // 14: tilt sensitivity global (Global.TILT_GAIN, Info 60 bytes), State.tilt is -1..1. 13: press and release click, ProfileHeader 172 bytes. 12: State.tiltX, tiltY (44 bytes). 11: supply budget global (Global.SUPPLY_RMS, Info 56 bytes). 10: speed curve, ProfileHeader 160 bytes. 9: jog gain, assist, ProfileHeader 124 bytes. 8: profile color (PF.COLOR). 7: host force, angle triggers, State.triggers. 6: State.hand (36 bytes). 5: drive fields, ProfileHeader 112 bytes
export const MAX_TRIGGERS = 16
/** Largest torque (ratio) Msg.SET_FORCE adds. */
export const MAX_HOST_FORCE = 0.4
export const MAX_TABLE = 256
export const MAX_FRAME = 448 // fits the 172-byte header with a 256-entry table
export const MAX_STREAM_HZ = 400

export const Msg = {
	STATE: 0x01,
	ACK: 0x02,
	LOG: 0x03,
	INFO: 0x04,
	POWER: 0x05,
	COLOR: 0x06,
	SET_PROFILE: 0x10,
	GET_INFO: 0x11,
	SET_STREAM: 0x12,
	PULSE: 0x14,
	SET_LEDS: 0x15,
	CALIBRATE: 0x16,
	SET_GLOBAL: 0x17,
	SET_LABEL: 0x18,
	/** f32 torque (ratio), optional f32 hold_ms: a torque added to the feel until it times out. */
	SET_FORCE: 0x19,
	/** u8 count, then count * Trigger (18 bytes): pulses the device fires itself on crossing an angle. */
	SET_TRIGGERS: 0x1a,
	/** u8 nonce: store the current profile and the globals set so far on flash (protocol 8). Acked once written. */
	PERSIST: 0x1b,
} as const

/** Trigger.flags */
export const TF = {
	/** One push instead of a push and pull. */
	ONE_SIDED: 1,
	/** Fires only when crossed in the positive direction. */
	CW_ONLY: 2,
	CCW_ONLY: 4,
	/** The first push opposes the motion (a bump), whatever the sign of the amplitude. */
	AGAINST: 8,
} as const

/** A pulse the device fires by itself when the knob crosses an angle (protocol 7). */
export interface Trigger {
	/** rad, in the frame of State.rawAngle */
	angle: number
	/** rad. > 0: repeats every period from `angle`; 0 or omitted: this one angle. */
	period?: number
	/** ratio */
	amplitude: number
	durationMs: number
	/** TF.* */
	flags?: number
}
export const TRIGGER_SIZE = 18

/** Kinds of text for a board with a display (Msg.SET_LABEL). */
export const Label = {NAME: 0, VALUE: 1} as const
export const MAX_LABEL = 31

/** Profile.flags */
/** BUZZ_MOVING: the buzz only sounds while the knob turns (a texture). */
/** Profile flags. COLOR (protocol 8): `color` is the body color, and the LEDs take it when the profile is set. */
export const PF = {BOUNDED: 1, END_SOFT: 2, TABLE_SPAN: 4, BUZZ_MOVING: 8, COLOR: 16, TEXTURE: 32, PRESS_ONE_SIDED: 64} as const

/** State.flags */
export const SF = {
	PRESSED: 1,
	AT_MIN: 2,
	AT_MAX: 4,
	CALIBRATED: 8,
	STRAIN_OK: 16,
	RUNAWAY: 32,
	/** Info.flags only: the board has a display and takes Msg.SET_LABEL. */
	DISPLAY: 64,
	/** State.flags only (protocol 11): the supply budget (Global.SUPPLY_RMS) is holding the torque down. */
	SUPPLY: 64,
	/** The knob is at rest: angle is held still (and snapped to the detent), velocity reads 0. */
	RESTING: 128,
} as const

/** MSG_SET_GLOBAL ids */
export const Global = {
	TORQUE_LIMIT: 0,
	MAX_SLOPE: 1,
	DELAY_COMP: 2,
	PRESS_THRESHOLD: 3,
	STRAIN_TWIST: 4,
	LED_BRIGHTNESS: 5,
	IDLE_CORRECTION: 6,
	/** ratio per rad/s: torque that opposes the motion is cut by this times the speed (power guard) */
	BRAKE_DERATE: 7,
	// Rotor model, in output torque units (after the torque limit). Measured by
	// Calibrate.ROTOR_MEASURE and stored on the device, so a knob with another
	// motor or a heavier cap still works.
	/** ratio per rad/s^2 */
	ROTOR_INERTIA: 8,
	/** ratio: torque to keep the rotor just turning */
	ROTOR_DRAG: 9,
	/** ratio per rad/s: growth of that torque with speed */
	ROTOR_DRAG_SPEED: 10,
	/**
	 * ratio, 0 = off (protocol 11): the estimated motor current is held to this rms
	 * over about a second. A hand holding the knob against a strong torque for
	 * seconds browns out the USB supply.
	 */
	SUPPLY_RMS: 11,
	/** A sideways push of 1/this of a press is a full tilt (protocol 14). */
	TILT_GAIN: 12,
	COUNT: 13,
} as const

/**
 * MOTOR_DIAGNOSE (protocol 4) runs a motor diagnosis that reports in log lines.
 * ROTOR_MEASURE (protocol 6): the knob spins by itself for about 10 s, then the
 * rotor globals are stored on the device and logged. ROTOR_STORE: store the
 * rotor globals as they are set now.
 */
export const Calibrate = {
	MOTOR: 0,
	STRAIN_TARE: 1,
	STRAIN_PRESSED: 2,
	MOTOR_DIAGNOSE: 3,
	ROTOR_MEASURE: 4,
	ROTOR_STORE: 5,
} as const

export const PROFILE_HEADER_SIZE = 172
const PROFILE_HEADER_SIZE_V12 = 160 // protocol 10 to 12
/** Points of the speed curve (protocol 10). */
export const FADE_CURVE_POINTS = 32
const PROFILE_HEADER_SIZE_V9 = 124
const PROFILE_HEADER_SIZE_V5 = 112 // up to version 8
/** Header size of protocol version 1 (no flywheel, fade or buzz fields). */
export const PROFILE_HEADER_SIZE_V1 = 80
const PROFILE_HEADER_SIZE_V2 = 92
const PROFILE_HEADER_SIZE_V3 = 104 // also version 4
const headerSize = (version: number) =>
	version >= 13 ? PROFILE_HEADER_SIZE : version >= 10 ? PROFILE_HEADER_SIZE_V12 : version >= 9 ? PROFILE_HEADER_SIZE_V9 : version >= 5 ? PROFILE_HEADER_SIZE_V5 : version >= 3 ? PROFILE_HEADER_SIZE_V3 : version === 2 ? PROFILE_HEADER_SIZE_V2 : PROFILE_HEADER_SIZE_V1
export const STATE_SIZE = 44
/** Without the tilt (protocol 6 to 11). */
export const STATE_SIZE_V11 = 36
/** Protocol 5 and older: no `hand`. */
export const STATE_SIZE_V5 = 32
export const INFO_SIZE = 8 + 4 * Global.COUNT

/** The profile exactly as it travels on the wire (ProfileHeader + table). */
export interface WireProfile {
	flags: number
	/** Angle to assign to the current pose. NaN keeps the current angle. */
	initialAngle: number
	/** rad. Detent pitch: table period, index grid, click grid. 0 = none. */
	period: number
	strength: number
	/** ratio per rad/s */
	viscous: number
	/** ratio */
	coulomb: number
	/** ratio per rad/s^2 */
	inertia: number
	/** rad of play before the landscape follows a reversal; inside it the landscape lets go */
	backlash: number
	clickAmp: number
	clickMs: number
	minAngle: number
	maxAngle: number
	/** ratio per rad */
	endStiffness: number
	/** ratio per rad/s */
	endDamping: number
	/** ratio per rad/s of entry speed */
	endImpact: number
	/** rad past the wall where the wall starts to slip. 0 = never */
	clutchAngle: number
	warnRange: number
	warnGain: number
	pressClickAmp: number
	/** ms, and the click on release. Before protocol 13: 6 ms, and 0.4 of the press on release. */
	pressClickMs: number
	releaseClickAmp: number
	releaseClickMs: number
	profileId: number
	/** Free-wheel (inertial scrolling): flick speed that starts the wheel, rad/s. 0 = off */
	flyEngage: number
	/** ratio per rad/s of slip between the wheel and the knob */
	flyCoupling: number
	/** 1/s, how fast the wheel loses speed on its own */
	flyDecay: number
	/** rad/s. Detents and clicks fade as 1 / (1 + (v / fadeSpeed)^2). 0 = never */
	fadeSpeed: number
	/** ratio (capped at 0.5). Steady vibration, or a texture with PF.BUZZ_MOVING */
	buzzAmp: number
	/** Hz, 5..400 */
	buzzHz: number
	/** Drive (turntable): the motor turns the knob at this speed, rad/s, signed. 0 = off */
	driveSpeed: number
	/** ratio (capped at 0.4). The most the drive's slipping clutch transmits */
	driveTorque: number
	/**
	 * Jog (protocol 9): value per knob angle at full speed; <= 1 = off. Turned slowly the
	 * value follows the knob one to one, spun faster it covers more per turn. The
	 * landscape, index, clicks and triggers sit on the value. Unbounded profiles only.
	 */
	jogGain: number
	/** rad/s of the knob where the jog gain is halfway up */
	jogSpeed: number
	/** Friction assist (protocol 9): share of the rotor's own drag given back in the way the knob turns, 0..1 (used up to 0.9) */
	assist: number
	/**
	 * Speed curve (protocol 10): rad/s of the knob at the last point of fadeCurve.
	 * 0 = no curve (fadeSpeed applies).
	 */
	fadeCurveSpeed: number
	/**
	 * Gain of the detents and clicks, 0..255 for 0..1, at FADE_CURVE_POINTS evenly spaced
	 * knob speeds from 0 to fadeCurveSpeed; linear in between, held past the end. The
	 * speed is smoothed over about 80 ms, and it is the knob's even on a jog.
	 */
	fadeCurve: number[]
	/** Body color, 0..255 each. Sent with PF.COLOR (protocol 8). */
	color: RGB
	/** Torque samples, ratio * 127, before strength. Length 0 or 2..256. */
	table: Int8Array
}

export interface State {
	millis: number
	/** Value angle: backlash and the value play (0.008 rad, see the engine) applied, clamped to the range. */
	angle: number
	/** Unclamped angle (shows overscroll past a wall). */
	rawAngle: number
	velocity: number
	torque: number
	/** Normalized press, 1 = calibrated press. */
	press: number
	/** round(angle / period) */
	index: number
	flags: number
	pressCount: number
	profileId: number
	/**
	 * Angle triggers (protocol 7): low 4 bits count the triggers fired (wraps), high
	 * 4 bits are the list position of the last one. `DetentDial` turns it into
	 * 'trigger' events.
	 */
	triggers: number
	/**
	 * Estimated torque the hand applies, signed like `torque`, in output units
	 * (after the torque limit). A finger braking a knob that turns in + reads
	 * negative. 0 from devices older than protocol 6. See `brakingForce`.
	 */
	hand: number
	/**
	 * The knob pushed over sideways, in units of press (protocol 12): x positive =
	 * to the right, y positive = away from the USB side. 0 from boards that cannot tell.
	 */
	tiltX?: number
	tiltY?: number
}

export interface Ack {
	nonce: number
	status: number
}

export interface Info {
	protocolVersion: number
	/** 0 = SmartKnob view_base, 1 = Detent Dial, 255 = simulator */
	hardware: number
	fwMajor: number
	fwMinor: number
	flags: number
	numLeds: number
	loopHz: number
	globals: number[]
}

export interface Frame {
	type: number
	payload: Uint8Array
}

/** CRC-16/CCITT-FALSE */
export function crc16(data: Uint8Array): number {
	let crc = 0xffff
	for (let i = 0; i < data.length; i++) {
		crc ^= data[i] << 8
		for (let b = 0; b < 8; b++) {
			crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
		}
	}
	return crc
}

export function cobsEncode(src: Uint8Array): Uint8Array {
	const dst = new Uint8Array(src.length + Math.floor(src.length / 254) + 2)
	let out = 1
	let codeAt = 0
	let code = 1
	for (let i = 0; i < src.length; i++) {
		if (src[i] === 0) {
			dst[codeAt] = code
			codeAt = out++
			code = 1
		} else {
			dst[out++] = src[i]
			if (++code === 0xff) {
				dst[codeAt] = code
				codeAt = out++
				code = 1
			}
		}
	}
	dst[codeAt] = code
	return dst.subarray(0, out)
}

/** Returns null on malformed input. */
export function cobsDecode(src: Uint8Array): Uint8Array | null {
	const dst = new Uint8Array(src.length)
	let i = 0
	let out = 0
	while (i < src.length) {
		const code = src[i++]
		if (code === 0 || i + code - 1 > src.length) return null
		for (let k = 1; k < code; k++) dst[out++] = src[i++]
		if (code !== 0xff && i < src.length) dst[out++] = 0
	}
	return dst.subarray(0, out)
}

/** Complete frame: COBS(type + payload + crc16) + trailing 0. */
export function buildFrame(type: number, payload?: Uint8Array): Uint8Array {
	const len = payload ? payload.length : 0
	if (len + 3 > MAX_FRAME) throw new Error(`payload too long: ${len}`)
	const tmp = new Uint8Array(len + 3)
	tmp[0] = type
	if (payload) tmp.set(payload, 1)
	const crc = crc16(tmp.subarray(0, len + 1))
	tmp[len + 1] = crc & 0xff
	tmp[len + 2] = crc >> 8
	const enc = cobsEncode(tmp)
	const out = new Uint8Array(enc.length + 1)
	out.set(enc)
	return out
}

/** Accumulates bytes and yields validated frames. */
export class FrameReader {
	private raw = new Uint8Array(MAX_FRAME + Math.floor(MAX_FRAME / 254) + 2)
	private len = 0
	private overflow = false

	push(bytes: Uint8Array): Frame[] {
		const frames: Frame[] = []
		for (let i = 0; i < bytes.length; i++) {
			const b = bytes[i]
			if (b !== 0) {
				if (this.len < this.raw.length) this.raw[this.len++] = b
				else this.overflow = true
				continue
			}
			const n = this.len
			const bad = this.overflow
			this.len = 0
			this.overflow = false
			if (bad || n < 4) continue
			const d = cobsDecode(this.raw.subarray(0, n))
			if (!d || d.length < 3) continue
			const crc = d[d.length - 2] | (d[d.length - 1] << 8)
			if (crc !== crc16(d.subarray(0, d.length - 2))) continue
			frames.push({type: d[0], payload: d.slice(1, d.length - 2)})
		}
		return frames
	}
}

// ---------------------------------------------------------------- encoders

/**
 * `version` 1 writes the old 80-byte header without the flywheel fields, for
 * firmware that has not been updated.
 */
export function encodeProfile(p: WireProfile, nonce: number, version = PROTOCOL_VERSION): Uint8Array {
	const n = p.table.length
	if (n > MAX_TABLE || n === 1) throw new Error(`bad table length: ${n}`)
	const header = headerSize(version)
	const buf = new Uint8Array(header + n)
	const v = new DataView(buf.buffer)
	v.setUint8(0, nonce & 0xff)
	// Older firmware would take the color bytes as padding: leave the flag off there.
	v.setUint8(1, version >= 8 ? p.flags : p.flags & ~PF.COLOR)
	v.setUint16(2, n, true)
	const floats = [
		p.initialAngle,
		p.period,
		p.strength,
		p.viscous,
		p.coulomb,
		p.inertia,
		p.backlash,
		p.clickAmp,
		p.clickMs,
		p.minAngle,
		p.maxAngle,
		p.endStiffness,
		p.endDamping,
		p.endImpact,
		p.clutchAngle,
		p.warnRange,
		p.warnGain,
		p.pressClickAmp,
	]
	floats.forEach((f, i) => v.setFloat32(4 + i * 4, f, true))
	v.setUint8(76, p.profileId & 0xff)
	if (version >= 8) p.color.forEach((c, i) => v.setUint8(77 + i, c & 0xff))
	if (version >= 2) {
		// Before version 4 this float was a flywheel inertia: leave the wheel off there.
		v.setFloat32(80, version >= 4 ? p.flyEngage : 0, true)
		v.setFloat32(84, p.flyCoupling, true)
		v.setFloat32(88, p.flyDecay, true)
	}
	if (version >= 3) {
		v.setFloat32(92, p.fadeSpeed, true)
		v.setFloat32(96, p.buzzAmp, true)
		v.setFloat32(100, p.buzzHz, true)
	}
	if (version >= 5) {
		v.setFloat32(104, p.driveSpeed, true)
		v.setFloat32(108, p.driveTorque, true)
	}
	if (version >= 9) {
		v.setFloat32(112, p.jogGain, true)
		v.setFloat32(116, p.jogSpeed, true)
		v.setFloat32(120, p.assist, true)
	}
	if (version >= 10) {
		v.setFloat32(124, p.fadeCurveSpeed, true)
		for (let i = 0; i < FADE_CURVE_POINTS; i++) v.setUint8(128 + i, Math.max(0, Math.min(255, Math.round(p.fadeCurve[i] ?? 255))))
	}
	if (version >= 13) {
		v.setFloat32(160, p.pressClickMs, true)
		v.setFloat32(164, p.releaseClickAmp, true)
		v.setFloat32(168, p.releaseClickMs, true)
	}
	buf.set(new Uint8Array(p.table.buffer, p.table.byteOffset, n), header)
	return buf
}

export function decodeProfile(payload: Uint8Array): {nonce: number; profile: WireProfile} | null {
	if (payload.length < PROFILE_HEADER_SIZE_V1) return null
	const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
	const n = v.getUint16(2, true)
	// The payload length tells the two header versions apart.
	const version =
		payload.length >= PROFILE_HEADER_SIZE + n ? 13 : payload.length >= PROFILE_HEADER_SIZE_V12 + n ? 10 : payload.length >= PROFILE_HEADER_SIZE_V9 + n ? 9 : payload.length >= PROFILE_HEADER_SIZE_V5 + n ? 5 : payload.length >= PROFILE_HEADER_SIZE_V3 + n ? 3 : payload.length >= PROFILE_HEADER_SIZE_V2 + n ? 2 : 1
	const v2 = version >= 2
	const v3 = version >= 3
	const header = headerSize(version)
	if (n > MAX_TABLE || payload.length < header + n) return null
	const f = (i: number) => v.getFloat32(4 + i * 4, true)
	const table = new Int8Array(n)
	for (let i = 0; i < n; i++) table[i] = v.getInt8(header + i)
	return {
		nonce: v.getUint8(0),
		profile: {
			flags: v.getUint8(1),
			initialAngle: f(0),
			period: f(1),
			strength: f(2),
			viscous: f(3),
			coulomb: f(4),
			inertia: f(5),
			backlash: f(6),
			clickAmp: f(7),
			clickMs: f(8),
			minAngle: f(9),
			maxAngle: f(10),
			endStiffness: f(11),
			endDamping: f(12),
			endImpact: f(13),
			clutchAngle: f(14),
			warnRange: f(15),
			warnGain: f(16),
			pressClickAmp: f(17),
			pressClickMs: version >= 13 ? v.getFloat32(160, true) : 6,
			releaseClickAmp: version >= 13 ? v.getFloat32(164, true) : f(17) * 0.4,
			releaseClickMs: version >= 13 ? v.getFloat32(168, true) : 6,
			profileId: v.getUint8(76),
			flyEngage: v2 ? v.getFloat32(80, true) : 0,
			flyCoupling: v2 ? v.getFloat32(84, true) : 0,
			flyDecay: v2 ? v.getFloat32(88, true) : 0,
			fadeSpeed: v3 ? v.getFloat32(92, true) : 0,
			buzzAmp: v3 ? v.getFloat32(96, true) : 0,
			buzzHz: v3 ? v.getFloat32(100, true) : 0,
			driveSpeed: version >= 5 ? v.getFloat32(104, true) : 0,
			driveTorque: version >= 5 ? v.getFloat32(108, true) : 0,
			jogGain: version >= 9 ? v.getFloat32(112, true) : 0,
			jogSpeed: version >= 9 ? v.getFloat32(116, true) : 0,
			assist: version >= 9 ? v.getFloat32(120, true) : 0,
			fadeCurveSpeed: version >= 10 ? v.getFloat32(124, true) : 0,
			fadeCurve: Array.from({length: FADE_CURVE_POINTS}, (_, i) => (version >= 10 ? v.getUint8(128 + i) : 255)),
			color: [v.getUint8(77), v.getUint8(78), v.getUint8(79)],
			table,
		},
	}
}

export function encodeState(s: State): Uint8Array {
	const buf = new Uint8Array(STATE_SIZE)
	const v = new DataView(buf.buffer)
	v.setUint32(0, s.millis >>> 0, true)
	v.setFloat32(4, s.angle, true)
	v.setFloat32(8, s.rawAngle, true)
	v.setFloat32(12, s.velocity, true)
	v.setFloat32(16, s.torque, true)
	v.setFloat32(20, s.press, true)
	v.setInt32(24, s.index, true)
	v.setUint8(28, s.flags)
	v.setUint8(29, s.pressCount & 0xff)
	v.setUint8(30, s.profileId & 0xff)
	v.setUint8(31, s.triggers & 0xff)
	v.setFloat32(32, s.hand, true)
	v.setFloat32(36, s.tiltX ?? 0, true)
	v.setFloat32(40, s.tiltY ?? 0, true)
	return buf
}

export function decodeState(payload: Uint8Array): State | null {
	if (payload.length < STATE_SIZE_V5) return null
	const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
	return {
		millis: v.getUint32(0, true),
		angle: v.getFloat32(4, true),
		rawAngle: v.getFloat32(8, true),
		velocity: v.getFloat32(12, true),
		torque: v.getFloat32(16, true),
		press: v.getFloat32(20, true),
		index: v.getInt32(24, true),
		flags: v.getUint8(28),
		pressCount: v.getUint8(29),
		profileId: v.getUint8(30),
		triggers: v.getUint8(31),
		hand: payload.length >= STATE_SIZE_V11 ? v.getFloat32(32, true) : 0,
		tiltX: payload.length >= STATE_SIZE ? v.getFloat32(36, true) : 0,
		tiltY: payload.length >= STATE_SIZE ? v.getFloat32(40, true) : 0,
	}
}

export function encodeInfo(info: Info): Uint8Array {
	const buf = new Uint8Array(INFO_SIZE)
	const v = new DataView(buf.buffer)
	v.setUint8(0, info.protocolVersion)
	v.setUint8(1, info.hardware)
	v.setUint8(2, info.fwMajor)
	v.setUint8(3, info.fwMinor)
	v.setUint8(4, info.flags)
	v.setUint8(5, info.numLeds)
	v.setUint16(6, info.loopHz, true)
	for (let i = 0; i < Global.COUNT; i++) v.setFloat32(8 + i * 4, info.globals[i] ?? 0, true)
	return buf
}

export function decodeInfo(payload: Uint8Array): Info | null {
	if (payload.length < 8) return null
	const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
	const globals: number[] = []
	for (let o = 8; o + 4 <= payload.length; o += 4) globals.push(v.getFloat32(o, true))
	return {
		protocolVersion: v.getUint8(0),
		hardware: v.getUint8(1),
		fwMajor: v.getUint8(2),
		fwMinor: v.getUint8(3),
		flags: v.getUint8(4),
		numLeds: v.getUint8(5),
		loopHz: v.getUint16(6, true),
		globals,
	}
}

export function decodeAck(payload: Uint8Array): Ack | null {
	if (payload.length < 2) return null
	return {nonce: payload[0], status: payload[1]}
}

/** What the knob measures of its supply. Not every board can: then none arrives. */
export interface Power {
	/** The CC pin that is connected, V. Its level is what the host says it can supply. */
	cc: number
	/** The current the host says it can supply, A. 0: it says nothing (an A to C cable has it say the least). */
	supply: 0 | 0.5 | 1.5 | 3
	/** Current into the motor supply, A, mean over the last quarter second. */
	motor: number
}
export function decodePower(payload: Uint8Array): Power | null {
	if (payload.length < 6) return null
	const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
	const cc = Math.max(v.getUint16(0, true), v.getUint16(2, true)) / 1000
	return {cc, supply: cc < 0.2 ? 0 : cc < 0.66 ? 0.5 : cc < 1.23 ? 1.5 : 3, motor: v.getUint16(4, true) / 1000}
}

export function decodeLog(payload: Uint8Array): string {
	return new TextDecoder().decode(payload)
}

// ------------------------------------------------------- host -> device frames

export function frameSetProfile(p: WireProfile, nonce: number, version = PROTOCOL_VERSION): Uint8Array {
	return buildFrame(Msg.SET_PROFILE, encodeProfile(p, nonce, version))
}

export function frameGetInfo(): Uint8Array {
	return buildFrame(Msg.GET_INFO)
}

export function frameSetStream(rateHz: number): Uint8Array {
	const b = new Uint8Array(2)
	new DataView(b.buffer).setUint16(0, Math.max(0, Math.min(MAX_STREAM_HZ, Math.round(rateHz))), true)
	return buildFrame(Msg.SET_STREAM, b)
}

/** A torque added to the feel; it eases back to 0 unless renewed within `holdMs` (default 100, at most 2000). */
export function frameSetForce(torque: number, holdMs?: number): Uint8Array {
	const b = new Uint8Array(holdMs === undefined ? 4 : 8)
	const v = new DataView(b.buffer)
	v.setFloat32(0, torque, true)
	if (holdMs !== undefined) v.setFloat32(4, holdMs, true)
	return buildFrame(Msg.SET_FORCE, b)
}

export function encodeTriggers(list: readonly Trigger[]): Uint8Array {
	const n = Math.min(list.length, MAX_TRIGGERS)
	const b = new Uint8Array(1 + n * TRIGGER_SIZE)
	const v = new DataView(b.buffer)
	b[0] = n
	for (let i = 0; i < n; i++) {
		const o = 1 + i * TRIGGER_SIZE
		v.setFloat32(o, list[i].angle, true)
		v.setFloat32(o + 4, list[i].period ?? 0, true)
		v.setFloat32(o + 8, list[i].amplitude, true)
		v.setFloat32(o + 12, list[i].durationMs, true)
		b[o + 16] = (list[i].flags ?? 0) & 0xff
	}
	return b
}

export function decodeTriggers(payload: Uint8Array): Trigger[] {
	if (payload.length < 1) return []
	const v = new DataView(payload.buffer, payload.byteOffset, payload.byteLength)
	const n = Math.min(payload[0], MAX_TRIGGERS, Math.floor((payload.length - 1) / TRIGGER_SIZE))
	const out: Trigger[] = []
	for (let i = 0; i < n; i++) {
		const o = 1 + i * TRIGGER_SIZE
		out.push({
			angle: v.getFloat32(o, true),
			period: v.getFloat32(o + 4, true),
			amplitude: v.getFloat32(o + 8, true),
			durationMs: v.getFloat32(o + 12, true),
			flags: payload[o + 16],
		})
	}
	return out
}

/** Replace the device's angle triggers (an empty list clears them). At most MAX_TRIGGERS. */
export function frameSetTriggers(list: readonly Trigger[]): Uint8Array {
	return buildFrame(Msg.SET_TRIGGERS, encodeTriggers(list))
}

/** `oneSided`: amplitude throughout instead of +amp then -amp (protocol 3; older firmware ignores it). */
export function framePulse(amplitude: number, durationMs: number, oneSided = false): Uint8Array {
	const b = new Uint8Array(oneSided ? 9 : 8)
	if (oneSided) b[8] = 1
	const v = new DataView(b.buffer)
	v.setFloat32(0, amplitude, true)
	v.setFloat32(4, durationMs, true)
	return buildFrame(Msg.PULSE, b)
}

export type RGB = [number, number, number]

export function frameSetLeds(colors: RGB[]): Uint8Array {
	const b = new Uint8Array(1 + colors.length * 3)
	b[0] = colors.length
	colors.forEach((c, i) => {
		b[1 + i * 3] = c[0]
		b[2 + i * 3] = c[1]
		b[3 + i * 3] = c[2]
	})
	return buildFrame(Msg.SET_LEDS, b)
}

const ASCII_FOLD: Record<string, string> = {
	'°': ' deg', '…': '...', '→': '->', '←': '<-', '↑': '^', '↓': 'v', '↔': '<->',
	'–': '-', '—': '-', '−': '-', '×': 'x', '÷': '/', '·': '.', '•': '*', '±': '+/-',
	'µ': 'u', 'μ': 'u', 'Ω': 'ohm', '∞': 'inf', '≤': '<=', '≥': '>=', '≈': '~',
	'‘': "'", '’': "'", '“': '"', '”': '"', '²': '2', '³': '3', '½': '1/2', '¼': '1/4',
}

/**
 * Text for the device's display: printable ASCII only (its fonts have nothing
 * else), at most 31 characters. Common symbols are spelled out ("180°" becomes
 * "180 deg"), accents are dropped, anything else becomes "?".
 */
export function asciiLabel(text: string): string {
	let out = ''
	for (const ch of text) {
		const folded = ASCII_FOLD[ch] ?? ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
		for (const c of folded) {
			const code = c.charCodeAt(0)
			out += code >= 0x20 && code < 0x7f ? c : code < 0x20 ? ' ' : '?'
		}
	}
	return out.replace(/ +/g, ' ').trim().slice(0, MAX_LABEL)
}

/** kind: Label.NAME (feel name) or Label.VALUE (value readout). No ack. */
export function frameSetLabel(kind: number, text: string): Uint8Array {
	const t = asciiLabel(text)
	const b = new Uint8Array(1 + t.length)
	b[0] = kind
	for (let i = 0; i < t.length; i++) b[1 + i] = t.charCodeAt(i)
	return buildFrame(Msg.SET_LABEL, b)
}

export function frameCalibrate(what: number): Uint8Array {
	return buildFrame(Msg.CALIBRATE, new Uint8Array([what]))
}

export function framePersist(nonce: number): Uint8Array {
	return buildFrame(Msg.PERSIST, new Uint8Array([nonce & 0xff]))
}

export function frameSetGlobal(nonce: number, id: number, value: number): Uint8Array {
	const b = new Uint8Array(6)
	const v = new DataView(b.buffer)
	v.setUint8(0, nonce & 0xff)
	v.setUint8(1, id)
	v.setFloat32(2, value, true)
	return buildFrame(Msg.SET_GLOBAL, b)
}

/**
 * How hard a finger is trying to stop the knob: the hand torque that opposes
 * the motion, 0..1 against `fullScale` (output torque units; 0.1 is a firm
 * finger on a turntable). `direction` is the sign of the motion that counts as
 * forward; by default the sign of the velocity. Give the drive direction for a
 * motor driven feel, so that a platter held to a stop still reads.
 */
export function brakingForce(s: Pick<State, 'hand' | 'velocity'>, fullScale = 0.1, direction = 0): number {
	const dir = direction !== 0 ? Math.sign(direction) : Math.sign(s.velocity)
	if (dir === 0 || !(fullScale > 0)) return 0
	const f = (-s.hand * dir) / fullScale
	return f < 0 ? 0 : f > 1 ? 1 : f
}
