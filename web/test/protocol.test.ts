import {describe, expect, it} from 'vitest'
import {
	FrameReader,
	Global,
	INFO_SIZE,
	Msg,
	PF,
	PROFILE_HEADER_SIZE,
	buildFrame,
	cobsDecode,
	cobsEncode,
	crc16,
	decodeInfo,
	decodeProfile,
	brakingForce,
	decodeState,
	encodeInfo,
	encodeProfile,
	encodeState,
	asciiLabel,
	frameSetGlobal,
	frameSetLabel,
	frameSetLeds,
	frameSetStream,
} from '../src/lib/protocol'
import {emptyWireProfile} from '../src/lib/engine'

const bytes = (...b: number[]) => new Uint8Array(b)

describe('labels for a board with a display', () => {
	it('folds text to printable ASCII, 31 characters at most', () => {
		expect(asciiLabel('180°')).toBe('180 deg')
		expect(asciiLabel('-35 dB')).toBe('-35 dB')
		expect(asciiLabel('f/5.6')).toBe('f/5.6')
		expect(asciiLabel('Café → naïve…')).toBe('Cafe -> naive...')
		expect(asciiLabel('音量 50%')).toBe('?? 50%')
		expect(asciiLabel('a\tb\n')).toBe('a b')
		expect(asciiLabel('x'.repeat(40))).toHaveLength(31)
	})
	it('frames kind + ASCII text as message 0x18', () => {
		const reader = new FrameReader()
		const [f] = reader.push(frameSetLabel(1, '90°'))
		expect(f.type).toBe(Msg.SET_LABEL)
		expect([...f.payload]).toEqual([1, ...new TextEncoder().encode('90 deg')])
	})
})

describe('crc16', () => {
	it('matches CRC-16/CCITT-FALSE check value', () => {
		expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1)
	})
	it('is 0xFFFF for empty input', () => {
		expect(crc16(bytes())).toBe(0xffff)
	})
})

describe('cobs', () => {
	const cases: [number[], number[]][] = [
		[[], [0x01]],
		[[0x00], [0x01, 0x01]],
		[[0x00, 0x00], [0x01, 0x01, 0x01]],
		[[0x11, 0x22, 0x00, 0x33], [0x03, 0x11, 0x22, 0x02, 0x33]],
		[[0x11, 0x22, 0x33, 0x44], [0x05, 0x11, 0x22, 0x33, 0x44]],
		[[0x11, 0x00, 0x00, 0x00], [0x02, 0x11, 0x01, 0x01, 0x01]],
	]
	it('encodes the reference vectors', () => {
		for (const [src, enc] of cases) expect([...cobsEncode(bytes(...src))]).toEqual(enc)
	})
	it('decodes the reference vectors', () => {
		for (const [src, enc] of cases) expect([...cobsDecode(bytes(...enc))!]).toEqual(src)
	})
	it('round-trips long runs without zeros', () => {
		for (const n of [253, 254, 255, 256, 300, 508, 509, 600]) {
			const src = new Uint8Array(n).map((_, i) => (i % 255) + 1)
			const enc = cobsEncode(src)
			expect(enc.includes(0)).toBe(false)
			expect([...cobsDecode(enc)!]).toEqual([...src])
		}
	})
	it('encodes 254 non-zero bytes as FF + data + 01', () => {
		const enc = cobsEncode(new Uint8Array(254).fill(7))
		expect(enc.length).toBe(256)
		expect(enc[0]).toBe(0xff)
		expect(enc[255]).toBe(0x01)
	})
	it('round-trips random data with zeros', () => {
		let seed = 1
		const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
		for (let t = 0; t < 200; t++) {
			const src = new Uint8Array(Math.floor(rnd() * 380)).map(() => (rnd() < 0.3 ? 0 : Math.floor(rnd() * 256)))
			expect([...cobsDecode(cobsEncode(src))!]).toEqual([...src])
		}
	})
	it('rejects malformed input', () => {
		expect(cobsDecode(bytes(0x05, 0x11))).toBeNull()
		expect(cobsDecode(bytes(0x02, 0x11, 0x00))).toBeNull()
	})
})

describe('frames', () => {
	it('builds GET_INFO exactly', () => {
		// Same bytes as firmware/tools/dd.py: crc16([0x11]) = 0xE3E0 -> 11 e0 e3 -> COBS 04 11 e0 e3, then 00
		expect(crc16(bytes(0x11))).toBe(0xe3e0)
		expect([...buildFrame(Msg.GET_INFO)]).toEqual([0x04, 0x11, 0xe0, 0xe3, 0x00])
	})
	it('builds SET_STREAM payload little-endian', () => {
		const f = frameSetStream(100)
		const d = cobsDecode(f.subarray(0, f.length - 1))!
		expect([...d.subarray(0, 3)]).toEqual([0x12, 100, 0])
	})
	it('reads frames split across chunks and skips garbage', () => {
		const r = new FrameReader()
		const a = buildFrame(Msg.LOG, new TextEncoder().encode('hello'))
		const b = frameSetGlobal(9, Global.MAX_SLOPE, 12.5)
		const junk = bytes(0x45, 0x53, 0x50, 0x00, 0x01, 0x02, 0x03, 0x04, 0x00)
		const all = new Uint8Array([...junk, ...a, ...b])
		const out = [...r.push(all.subarray(0, 7)), ...r.push(all.subarray(7, 15)), ...r.push(all.subarray(15))]
		expect(out.map(f => f.type)).toEqual([Msg.LOG, Msg.SET_GLOBAL])
		expect(new TextDecoder().decode(out[0].payload)).toBe('hello')
		const v = new DataView(out[1].payload.buffer, out[1].payload.byteOffset)
		expect(out[1].payload.length).toBe(6)
		expect(v.getUint8(0)).toBe(9)
		expect(v.getUint8(1)).toBe(Global.MAX_SLOPE)
		expect(v.getFloat32(2, true)).toBe(12.5)
	})
	it('rejects a corrupted frame', () => {
		const f = buildFrame(Msg.LOG, new TextEncoder().encode('hello'))
		f[3] ^= 0x10
		expect(new FrameReader().push(f)).toEqual([])
	})
	it('encodes LEDs as count + rgb triples', () => {
		const f = frameSetLeds([
			[1, 2, 3],
			[4, 5, 6],
		])
		const d = cobsDecode(f.subarray(0, f.length - 1))!
		expect([...d.subarray(0, 8)]).toEqual([0x15, 2, 1, 2, 3, 4, 5, 6])
	})
})

describe('structs', () => {
	it('lays out the profile header as in dd_protocol.h', () => {
		const p = emptyWireProfile()
		Object.assign(p, {
			flags: PF.BOUNDED | PF.TABLE_SPAN,
			initialAngle: NaN,
			period: 0.5,
			strength: 1,
			pressClickAmp: 0.25,
			pressClickMs: 9,
			releaseClickAmp: 0.5,
			releaseClickMs: 3,
			maxAngle: 2,
			profileId: 7,
			flyEngage: 6,
			flyCoupling: 0.03,
			flyDecay: 0.5,
			fadeSpeed: 6,
			buzzAmp: 0.25,
			buzzHz: 40,
			driveSpeed: 3.5,
			driveTorque: 0.25,
			jogGain: 12,
			jogSpeed: 4,
			assist: 0.75,
			fadeCurveSpeed: 9,
			fadeCurve: Array.from({length: 32}, (_, i) => 255 - i * 8),
			table: Int8Array.from([127, -127, 0]),
		})
		const b = encodeProfile(p, 0xab)
		expect(b.length).toBe(PROFILE_HEADER_SIZE + 3)
		expect(PROFILE_HEADER_SIZE).toBe(172)
		expect([...b.subarray(0, 4)]).toEqual([0xab, 5, 3, 0])
		const v = new DataView(b.buffer)
		expect(Number.isNaN(v.getFloat32(4, true))).toBe(true)
		expect([...b.subarray(8, 12)]).toEqual([0, 0, 0, 0x3f]) // period 0.5
		expect([...b.subarray(12, 16)]).toEqual([0, 0, 0x80, 0x3f]) // strength 1.0
		expect(v.getFloat32(44, true)).toBe(2) // max_angle
		expect(v.getFloat32(72, true)).toBe(0.25) // press_click_amp
		expect(b[76]).toBe(7)
		expect([...b.subarray(77, 80)]).toEqual([0, 0, 0])
		expect(v.getFloat32(80, true)).toBe(6) // fly_engage
		expect(v.getFloat32(84, true)).toBeCloseTo(0.03) // fly_coupling
		expect(v.getFloat32(88, true)).toBe(0.5) // fly_decay
		expect(v.getFloat32(92, true)).toBe(6) // fade_speed
		expect(v.getFloat32(96, true)).toBe(0.25) // buzz_amp
		expect(v.getFloat32(100, true)).toBe(40) // buzz_hz
		expect(v.getFloat32(104, true)).toBe(3.5) // drive_speed
		expect(v.getFloat32(108, true)).toBe(0.25) // drive_torque
		expect(v.getFloat32(112, true)).toBe(12) // jog_gain
		expect(v.getFloat32(116, true)).toBe(4) // jog_speed
		expect(v.getFloat32(120, true)).toBe(0.75) // assist
		expect(v.getFloat32(124, true)).toBe(9) // fade_curve_speed
		expect([...b.subarray(128, 160)]).toEqual(p.fadeCurve) // fade_curve
		expect(v.getFloat32(160, true)).toBe(9) // press_click_ms
		expect(v.getFloat32(164, true)).toBe(0.5) // release_click_amp
		expect(v.getFloat32(168, true)).toBe(3) // release_click_ms
		expect([...b.subarray(172)]).toEqual([127, 129, 0])
		// Protocol 10 to 12 firmware gets the 160-byte header: the release click was 0.4 of the press.
		const v12 = encodeProfile(p, 0xab, 12)
		expect(v12.length).toBe(160 + 3)
		expect(decodeProfile(v12)?.profile.releaseClickAmp).toBeCloseTo(0.1)
		expect(decodeProfile(b)?.profile.fadeCurve).toEqual(p.fadeCurve)
		// Version 9 firmware gets the 124-byte header, no curve.
		const v9 = encodeProfile(p, 0xab, 9)
		expect(v9.length).toBe(124 + 3)
		expect(decodeProfile(v9)?.profile.fadeCurveSpeed).toBe(0)
		expect(decodeProfile(v9)?.profile.assist).toBe(0.75)
		// Version 8 firmware gets the 112-byte header without them.
		const v8 = encodeProfile(p, 0xab, 8)
		expect(v8.length).toBe(112 + 3)
		expect(decodeProfile(v8)?.profile.jogGain).toBe(0)
		expect(decodeProfile(b)?.profile.assist).toBe(0.75)
		// Protocol 1: 80-byte header, same leading layout, no flywheel.
		const old = encodeProfile(p, 0xab, 1)
		expect(old.length).toBe(80 + 3)
		expect([...old.subarray(0, 80)]).toEqual([...b.subarray(0, 80)])
		expect([...old.subarray(80)]).toEqual([127, 129, 0])
		expect(decodeProfile(old)!.profile.flyEngage).toBe(0)
		expect(decodeProfile(old)!.profile.table).toEqual(p.table)
		const d = decodeProfile(b)!
		expect(d.nonce).toBe(0xab)
		expect([...d.profile.table]).toEqual([127, -127, 0])
		expect(d.profile.maxAngle).toBe(2)
	})
	it('fits the largest profile in a frame', () => {
		const p = emptyWireProfile()
		p.table = new Int8Array(256)
		expect(() => buildFrame(Msg.SET_PROFILE, encodeProfile(p, 1))).not.toThrow()
	})
	it('round-trips state', () => {
		const s = {
			millis: 123456,
			angle: 1.5,
			rawAngle: 1.75,
			velocity: -2,
			torque: 0.25,
			press: 0.5,
			index: -3,
			flags: 0x19,
			pressCount: 200,
			profileId: 4,
			triggers: 0x3a,
			hand: -0.0625,
			tiltX: 0.5,
			tiltY: -0.25,
		}
		const b = encodeState(s)
		expect(b.length).toBe(44)
		expect([...b.subarray(0, 4)]).toEqual([0x40, 0xe2, 0x01, 0x00])
		expect([...b.subarray(24, 32)]).toEqual([0xfd, 0xff, 0xff, 0xff, 0x19, 200, 4, 0x3a])
		expect(decodeState(b)).toEqual(s)
		// Protocol 5 and older send 32 bytes: no hand estimate.
		expect(decodeState(b.subarray(0, 32))).toEqual({...s, hand: 0, tiltX: 0, tiltY: 0})
		// Protocol 6 to 11 send 36: no tilt.
		expect(decodeState(b.subarray(0, 36))).toEqual({...s, tiltX: 0, tiltY: 0})
		expect(decodeState(b.subarray(0, 31))).toBeNull()
	})
	it('braking force is the hand torque against the motion, 0..1', () => {
		expect(brakingForce({hand: -0.05, velocity: 3})).toBeCloseTo(0.5, 6)
		expect(brakingForce({hand: 0.05, velocity: -3})).toBeCloseTo(0.5, 6)
		expect(brakingForce({hand: 0.05, velocity: 3})).toBe(0) // pushing it along is not braking
		expect(brakingForce({hand: -0.5, velocity: 3})).toBe(1)
		expect(brakingForce({hand: -0.05, velocity: 3}, 0.2)).toBeCloseTo(0.25, 6)
		// Held to a stop: no velocity to take the direction from, so give the drive's.
		expect(brakingForce({hand: -0.08, velocity: 0})).toBe(0)
		expect(brakingForce({hand: -0.08, velocity: 0}, 0.1, 3.49)).toBeCloseTo(0.8, 6)
		expect(brakingForce({hand: 0.08, velocity: 0}, 0.1, -3)).toBeCloseTo(0.8, 6)
	})
	it('round-trips info', () => {
		expect(INFO_SIZE).toBe(60) // 8 + 13 globals
		const info = {
			protocolVersion: 1,
			hardware: 0,
			fwMajor: 0,
			fwMinor: 1,
			flags: 8,
			numLeds: 8,
			loopHz: 1000,
			globals: [1, 8, 0.5, 1, 0, 0.25, 1, 0.5, 0.0625, 0.03125, 0.00390625, 0.25, 2.5],
		}
		const b = encodeInfo(info)
		expect([...b.subarray(0, 8)]).toEqual([1, 0, 0, 1, 8, 8, 0xe8, 0x03])
		expect(decodeInfo(b)).toEqual(info)
		// Older firmware sends fewer globals: they are parsed by length.
		expect(decodeInfo(b.subarray(0, 36))!.globals).toHaveLength(7)
		expect(decodeInfo(b.subarray(0, 40))!.globals).toHaveLength(8) // protocol 5: no rotor model
	})
})

describe('protocol 7: host force and angle triggers', () => {
	it('frames', async () => {
		const {FrameReader, frameSetForce, frameSetTriggers, decodeTriggers, Msg, TF, PROTOCOL_VERSION} = await import('../src/lib/protocol')
		expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(7)
		const read = (frame: Uint8Array) => new FrameReader().push(frame)[0]
		const f = read(frameSetForce(-0.25))
		expect(f.type).toBe(0x19)
		expect(f.type).toBe(Msg.SET_FORCE)
		expect(f.payload.length).toBe(4)
		expect(new DataView(f.payload.buffer, f.payload.byteOffset).getFloat32(0, true)).toBe(-0.25)
		const g = read(frameSetForce(0.5, 250))
		expect(g.payload.length).toBe(8)
		expect(new DataView(g.payload.buffer, g.payload.byteOffset).getFloat32(4, true)).toBe(250)
		const list = [
			{angle: 0.5, period: 0.25, amplitude: 0.5, durationMs: 4, flags: TF.AGAINST | TF.CW_ONLY},
			{angle: -2, amplitude: -0.25, durationMs: 8},
		]
		const t = read(frameSetTriggers(list))
		expect(t.type).toBe(0x1a)
		expect(t.payload.length).toBe(1 + 2 * 18)
		expect(t.payload[0]).toBe(2)
		expect(t.payload[17]).toBe(10) // flags of the first
		expect(t.payload[18]).toBe(0) // reserved
		expect(decodeTriggers(t.payload)).toEqual([list[0], {...list[1], period: 0, flags: 0}])
		// At most 16, and an empty list clears.
		expect(read(frameSetTriggers(Array.from({length: 20}, () => list[1]))).payload[0]).toBe(16)
		expect([...read(frameSetTriggers([])).payload]).toEqual([0])
	})
})

describe('protocol 8: body color', () => {
	it('travels in the reserved bytes with PF.COLOR, and is left out for older firmware', async () => {
		const {makeProfile, toWire, parseColor, colorHex} = await import('../src/lib/profile')
		const {encodeProfile, decodeProfile, PF} = await import('../src/lib/protocol')
		expect(parseColor('#f80')).toEqual([255, 136, 0])
		expect(parseColor('203040')).toEqual([32, 48, 64])
		expect(parseColor('red')).toBeNull()
		expect(colorHex([32, 48, 64])).toBe('#203040')
		const w = toWire(makeProfile({color: '#203040'}))
		expect(w.flags & PF.COLOR).toBe(PF.COLOR)
		const b = encodeProfile(w, 1)
		expect([b[77], b[78], b[79]]).toEqual([32, 48, 64])
		expect(decodeProfile(b)!.profile.color).toEqual([32, 48, 64])
		const old = encodeProfile(w, 1, 7)
		expect(old[1] & PF.COLOR).toBe(0)
		expect([old[77], old[78], old[79]]).toEqual([0, 0, 0])
		expect(toWire(makeProfile()).flags & PF.COLOR).toBe(0)
	})
})

describe('protocol 8: persist', () => {
	it('is acked by the simulator', async () => {
		const {DetentDial} = await import('../src/lib/dial')
		const {SimulatorTransport} = await import('../src/lib/simulator')
		const dial = new DetentDial()
		await dial.connect(new SimulatorTransport())
		await expect(dial.persist()).resolves.toBeUndefined()
		await dial.disconnect()
	})
})
