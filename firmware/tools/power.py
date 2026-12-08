#!/usr/bin/env python3
"""Checks whether the USB port feeds the knob well enough. The motor runs straight from
the 5 V of the USB port, so a weak port, a thin cable or an unpowered hub shows up as
low torque and trembling. The knob turns by itself for about 10 s: keep hands off.

Usage: power.py [port]     (close the browser demo first, it holds the serial port)

Reference values of a healthy view_base unit on a good port (2026-12-08):
  hold 33 rpm            torque about 0.04
  kick 0.5 for 100 ms    peak speed 33 to 40 rad/s
  at rest on a detent    velocity rms 0, torque rms under 0.005, resting flag set
A rotor with another cap or motor changes the first two; compare ports with the same knob."""
import sys, math, glob, time
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import dd, hil

REF_HOLD, REF_KICK = 0.042, 33.0

def rms(x):
    return math.sqrt(sum(v * v for v in x) / len(x))

def main():
    ports = glob.glob('/dev/cu.usbserial*') + glob.glob('/dev/cu.wchusbserial*') + glob.glob('/dev/cu.usbmodem*') + glob.glob('/dev/ttyUSB*')
    port = sys.argv[1] if len(sys.argv) > 1 else next(iter(ports), None)
    if not port:
        sys.exit('No serial port found')
    d = dd.Dial(port)
    end = time.time() + 2.5  # opening the port resets the board: show what it says while booting
    while time.time() < end:
        for t, p in d.poll():
            if t == dd.MSG['LOG']:
                print('[boot]', p.decode(errors='replace').strip())

    ack, rows = hil.run(d, secs=3, table='none', strength=0, drive_speed=3.49, drive_torque=0.2, fly_coupling=0.1)
    tail = rows[len(rows) // 2:]
    if not tail or not (tail[-1][7] & 8):
        sys.exit('The motor is not calibrated (or no state arrives): run "dd.py calibrate motor" first')
    speed = sum(r[3] for r in tail) / len(tail)
    hold = sum(r[4] for r in tail) / len(tail)
    print('hold 33 rpm:          speed %.2f rad/s (target 3.49), torque needed %.3f (reference %.3f)' % (speed, hold, REF_HOLD))

    ack, rows = hil.run(d, kick=0.5, kick_ms=100, push=1, secs=1.0, hz=400, table='none', strength=0)
    kick = max(abs(r[3]) for r in rows)
    print('kick 0.5 for 100 ms:  peak speed %.1f rad/s (reference %.0f to 40)' % (kick, REF_KICK))

    ack, rows = hil.run(d, secs=3, hz=400, table='sine', strength=0.5, period=math.radians(15))
    tail = rows[-600:]
    v, tq = rms([r[3] for r in tail]), rms([r[4] for r in tail])
    resting = bool(tail[-1][7] & 0x80)
    hand = rms([r[11] for r in tail])  # torque the motion needs that the motor did not give: a hand
    print('at rest on a detent:  velocity rms %.3f, torque rms %.4f, raw spread %.3f deg, resting %s' %
          (v, tq, math.degrees(max(r[2] for r in tail) - min(r[2] for r in tail)), resting))
    hil.run(d, secs=0.2, table='none', strength=0)

    if not resting and hand > 0.03:
        print('\nRESULT: not valid. Something turned the knob during the rest check (hand estimate rms %.3f). Keep hands off and run it again.' % hand)
        return
    weak = kick < 0.75 * REF_KICK or hold > 1.4 * REF_HOLD or abs(speed - 3.49) > 0.3
    shaky = not resting or tq > 0.01
    if weak or shaky:
        print('\nRESULT: %s. Try a short thick cable, the computer\'s own port or a powered hub, and mains power.' %
              ' and '.join(x for x, on in (('torque is low', weak), ('it does not come to rest', shaky)) if on))
    else:
        print('\nRESULT: this port feeds the knob well.')

if __name__ == '__main__':
    main()
