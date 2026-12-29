#!/usr/bin/env python3
"""Detent Dial command line tool for bring-up and debugging over serial.
Copyright 2026 Baku Hashimoto. MIT.

  dd.py [--port P] info | watch [seconds] | log [seconds]
  dd.py profile sine --period-deg 10 --strength 0.6 [--click 0.3] [--min-deg 0 --max-deg 270] ...
  dd.py pulse 0.5 6 | leds R G B | global ID VALUE | persist | calibrate motor|tare|press | raw
"""
import argparse, math, struct, sys, time, glob
import serial

BAUD = 230400  # the macOS CH340 driver corrupts data at 460800 and above
MSG = dict(STATE=1, ACK=2, LOG=3, INFO=4, SET_PROFILE=0x10, GET_INFO=0x11, SET_STREAM=0x12, PULSE=0x14, SET_FORCE=0x19, SET_TRIGGERS=0x1A,
           SET_LEDS=0x15, CALIBRATE=0x16, SET_GLOBAL=0x17)
GLOBALS = ['torque_limit', 'max_slope', 'delay_comp', 'press_threshold', 'strain_twist', 'led_brightness', 'idle_correction', 'brake_derate', 'rotor_inertia', 'rotor_drag', 'rotor_drag_speed', 'supply_rms', 'tilt_gain']
PF_BOUNDED, PF_END_SOFT, PF_TABLE_SPAN = 1, 2, 4


def crc16(data):
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def cobs_encode(data):
    out, block = bytearray(), bytearray()
    for b in data:
        if b == 0:
            out.append(len(block) + 1); out += block; block = bytearray()
        else:
            block.append(b)
            if len(block) == 254:
                out.append(255); out += block; block = bytearray()
    out.append(len(block) + 1); out += block
    return bytes(out)


def cobs_decode(data):
    out, i = bytearray(), 0
    while i < len(data):
        code = data[i]; i += 1
        if code == 0 or i + code - 1 > len(data):
            return None
        out += data[i:i + code - 1]; i += code - 1
        if code != 255 and i < len(data):
            out.append(0)
    return bytes(out)


def frame(mtype, payload=b''):
    body = bytes([mtype]) + payload
    return cobs_encode(body + struct.pack('<H', crc16(body))) + b'\0'


def profile(nonce=1, flags=0, table=(), initial=math.nan, period=0, strength=0, viscous=0, coulomb=0, inertia=0,
            backlash=0, click_amp=0, click_ms=4, min_angle=0, max_angle=0, end_stiffness=6, end_damping=0.05,
            end_impact=0.03, clutch=0, warn_range=0, warn_gain=0, press_click=0, pid=0,
            fly_engage=0, fly_coupling=0, fly_decay=0, fade_speed=0, buzz_amp=0, buzz_hz=0, drive_speed=0, drive_torque=0,
            jog_gain=0, jog_speed=0, assist=0, fade_curve_speed=0, fade_curve=(255,) * 32, press_click_ms=6, release_click=0, release_click_ms=6):
    head = struct.pack('<BBH18fB3x12f32B3f', nonce, flags, len(table), initial, period, strength, viscous, coulomb, inertia,
                       backlash, click_amp, click_ms, min_angle, max_angle, end_stiffness, end_damping, end_impact,
                       clutch, warn_range, warn_gain, press_click, pid, fly_engage, fly_coupling, fly_decay, fade_speed, buzz_amp, buzz_hz, drive_speed, drive_torque,
                       jog_gain, jog_speed, assist, fade_curve_speed, *fade_curve,
                       press_click_ms, release_click, release_click_ms)
    assert len(head) == 172
    return head + struct.pack('<%db' % len(table), *table)


class Dial:
    def __init__(self, port):
        self.s = serial.Serial()
        self.s.port, self.s.baudrate, self.s.timeout = port, BAUD, 0.02
        if 'usbmodem' not in port:  # view_base: do not reset the ESP32 into the bootloader
            self.s.dtr = False
            self.s.rts = False
        self.s.open()
        self.buf = b''
        # Opening the port pulses DTR/RTS on macOS and resets the ESP32: wait until it answers.
        end = time.time() + 4
        while time.time() < end:
            self.send(MSG['GET_INFO'])
            p = self.wait(MSG['INFO'], 0.3, show_logs=False)
            if p and p[4] & 0x08:  # motor task is up (calibrated flag is published)
                break

    def send(self, mtype, payload=b''):
        self.s.write(frame(mtype, payload))

    def poll(self):
        """Yields (type, payload) for every valid frame received."""
        self.buf += self.s.read(4096)
        *frames, self.buf = self.buf.split(b'\0')
        for f in frames:
            d = cobs_decode(f) if len(f) >= 4 else None
            if d and len(d) >= 3 and struct.unpack('<H', d[-2:])[0] == crc16(d[:-2]):
                yield d[0], d[1:-2]

    def wait(self, mtype, timeout=1.0, show_logs=True):
        end = time.time() + timeout
        while time.time() < end:
            for t, p in self.poll():
                if t == MSG['LOG'] and show_logs:
                    print('[log]', p.decode('utf8', 'replace'))
                if t == mtype:
                    return p
        return None


def show_state(p):
    ms, angle, raw, vel, torque, press, index, flags, pc, pid, trig, hand = struct.unpack('<I5fiBBBBf', p[:36])
    tilt = ' tilt=%+.2f,%+.2f' % struct.unpack('<2f', p[36:44]) if len(p) >= 44 else ''
    return ('t=%7d angle=%8.2fdeg raw=%8.2f vel=%7.2f torque=%+.3f press=%+.2f idx=%4d flags=%s presses=%d pid=%d' %
            (ms, math.degrees(angle), math.degrees(raw), vel, torque, press, index, format(flags, '06b'), pc, pid)) + tilt


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port')
    ap.add_argument('cmd')
    ap.add_argument('args', nargs='*')
    for name in ['period-deg', 'strength', 'click', 'click-ms', 'viscous', 'coulomb', 'inertia', 'backlash-deg', 'min-deg',
                 'max-deg', 'end-stiffness', 'end-damping', 'end-impact', 'clutch-deg', 'warn-deg', 'warn-gain', 'initial-deg']:
        ap.add_argument('--' + name, type=float)
    ap.add_argument('--soft', action='store_true')
    a = ap.parse_args()
    port = a.port or next(iter(glob.glob('/dev/cu.usbserial*') + glob.glob('/dev/cu.wchusbserial*') + glob.glob('/dev/cu.usbmodem*')), None)
    if not port:
        sys.exit('No serial port found')
    d = Dial(port)
    rad = lambda v, default=0.0: math.radians(v) if v is not None else default
    val = lambda v, default=0.0: v if v is not None else default

    if a.cmd == 'raw':  # dump whatever arrives (boot messages etc.)
        end = time.time() + float(a.args[0]) if a.args else time.time() + 3
        while time.time() < end:
            data = d.s.read(4096)
            if data:
                sys.stdout.write(data.decode('latin1')); sys.stdout.flush()
    elif a.cmd == 'info':
        d.send(MSG['GET_INFO'])
        p = d.wait(MSG['INFO'], 2)
        if not p:
            sys.exit('No reply')
        ver, hw, maj, mnr, flags, leds, hz = struct.unpack('<6BH', p[:8])
        g = struct.unpack('<%df' % ((len(p) - 8) // 4), p[8:])
        print('protocol %d hardware %d fw %d.%d flags %s leds %d loop %d Hz' % (ver, hw, maj, mnr, format(flags, '06b'), leds, hz))
        for n, v in zip(GLOBALS, g):
            print('  %-16s %g' % (n, v))
    elif a.cmd in ('watch', 'log'):
        secs = float(a.args[0]) if a.args else 5
        hz = 20 if a.cmd == 'watch' else 0
        d.send(MSG['SET_STREAM'], struct.pack('<H', hz))
        end = time.time() + secs
        while time.time() < end:
            for t, p in d.poll():
                if t == MSG['STATE']:
                    print(show_state(p))
                elif t == MSG['LOG']:
                    print('[log]', p.decode('utf8', 'replace'))
        d.send(MSG['SET_STREAM'], struct.pack('<H', 0))
    elif a.cmd == 'profile':
        kind = a.args[0] if a.args else 'sine'
        n = 64
        if kind == 'sine':
            table = [round(-127 * math.sin(2 * math.pi * i / n)) for i in range(n)]
        elif kind == 'saw':  # ratchet: easy one way, steep the other
            table = [round(127 * (0.25 - i / n * 0.5) if i < n * 0.85 else 127 * (-0.2 + (i - n * 0.85) / (n * 0.15) * 0.45)) for i in range(n)]
        elif kind == 'none':
            table = []
        else:
            sys.exit('unknown table kind')
        flags = 0
        if a.min_deg is not None or a.max_deg is not None:
            flags |= PF_BOUNDED
        if a.soft:
            flags |= PF_END_SOFT
        pl = profile(nonce=int(time.time()) & 0xFF, flags=flags, table=table,
                     initial=rad(a.initial_deg, math.nan), period=rad(a.period_deg, math.radians(10)),
                     strength=val(a.strength, 0.5), viscous=val(a.viscous), coulomb=val(a.coulomb), inertia=val(a.inertia),
                     backlash=rad(a.backlash_deg), click_amp=val(a.click), click_ms=val(a.click_ms, 4),
                     min_angle=rad(a.min_deg), max_angle=rad(a.max_deg), end_stiffness=val(a.end_stiffness, 6),
                     end_damping=val(a.end_damping, 0.05), end_impact=val(a.end_impact, 0.03), clutch=rad(a.clutch_deg),
                     warn_range=rad(a.warn_deg), warn_gain=val(a.warn_gain))
        d.send(MSG['SET_PROFILE'], pl)
        p = d.wait(MSG['ACK'], 1)
        print('ack', list(p) if p else None)
    elif a.cmd == 'pulse':
        d.send(MSG['PULSE'], struct.pack('<ff', float(a.args[0]), float(a.args[1])))
    elif a.cmd == 'leds':
        d.send(MSG['SET_LEDS'], bytes([1] + [int(x) for x in a.args[:3]]))
    elif a.cmd == 'global':
        gid = GLOBALS.index(a.args[0]) if a.args[0] in GLOBALS else int(a.args[0])
        d.send(MSG['SET_GLOBAL'], struct.pack('<BBf', 7, gid, float(a.args[1])))
        p = d.wait(MSG['ACK'], 1)
        print('ack', list(p) if p else None)
    elif a.cmd == 'persist':  # keep the current profile and the globals set so far after power off
        d.send(0x1B, bytes([8]))
        p = d.wait(MSG['ACK'], 3)
        print('ack', list(p) if p else None)
    elif a.cmd == 'calibrate':
        what = {'motor': 0, 'tare': 1, 'press': 2, 'diagnose': 3, 'rotor': 4, 'rotor-save': 5, 'beams': 6}[a.args[0]]
        d.send(MSG['CALIBRATE'], bytes([what]))
        d.wait(0xFF, 40 if what == 0 else (30 if what == 3 else (14 if what == 4 else 2)))  # print logs while it runs
    else:
        sys.exit(__doc__)
    time.sleep(0.05)


if __name__ == '__main__':
    main()
