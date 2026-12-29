#!/usr/bin/env python3
"""Hardware-in-the-loop checks: sends a profile, kicks the knob with a pulse and records the response.
Usage: hil.py NAME key=value ...   (keys are dd.profile arguments; angles in rad; kick=amp kick_ms=ms secs=N)"""
import sys, time, math, struct
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import dd

def run(d, kick=0.0, kick_ms=30, secs=1.5, hz=200, table='sine', n=64, push=0, **kw):
    for k in [k for k in kw if k.startswith('g_')]:
        d.send(dd.MSG['SET_GLOBAL'], struct.pack('<BBf', 9, dd.GLOBALS.index(k[2:]), kw.pop(k)))
        d.wait(dd.MSG['ACK'], 0.5)
    if table == 'sine':
        kw['table'] = [round(-127 * math.sin(2 * math.pi * i / n)) for i in range(n)]
    elif isinstance(table, list):
        kw['table'] = table
    d.send(dd.MSG['SET_PROFILE'], dd.profile(nonce=int(time.time() * 10) & 0xFF, **kw))
    ack = d.wait(dd.MSG['ACK'], 1)
    d.send(dd.MSG['SET_STREAM'], struct.pack('<H', hz))
    time.sleep(0.3)
    list(d.poll())
    if kick:
        if push:
            d.send(dd.MSG['PULSE'], struct.pack('<ffB', kick, kick_ms, 1))  # one-sided push
        else:
            d.send(dd.MSG['PULSE'], struct.pack('<ff', kick, kick_ms * 2))  # biphasic: use the first half as the kick
    rows, end = [], time.time() + secs
    while time.time() < end:
        for t, p in d.poll():
            if t == dd.MSG['STATE']:
                rows.append(struct.unpack('<I5fiBBBBf', p[:36]))
    d.send(dd.MSG['SET_STREAM'], struct.pack('<H', 0))
    return ack, rows

def summarize(rows):
    ang = [math.degrees(r[1]) for r in rows]; raw = [math.degrees(r[2]) for r in rows]
    vel = [r[3] for r in rows]; tq = [r[4] for r in rows]
    tail = rows[len(rows) * 2 // 3:]
    tv = [r[3] for r in tail]; tt = [r[4] for r in tail]
    rms = lambda x: math.sqrt(sum(v * v for v in x) / max(1, len(x)))
    # zero crossings of velocity in the tail = buzz frequency estimate
    zc = sum(1 for a, b in zip(tv, tv[1:]) if a * b < 0)
    dur = (tail[-1][0] - tail[0][0]) / 1000 if len(tail) > 1 else 1
    return ('n=%d raw[%.1f..%.1f] end=%.2fdeg idx=%d | tail: vel_rms=%.3f torque_rms=%.3f torque_mean=%+.3f osc=%.0fHz flags=%s' %
            (len(rows), min(raw), max(raw), ang[-1], rows[-1][6], rms(tv), rms(tt), sum(tt) / len(tt), zc / 2 / dur, format(rows[-1][7], '06b')))

if __name__ == '__main__':
    kw = {}
    for a in sys.argv[1:]:
        k, v = a.split('=')
        kw[k] = v if k == 'table' else (int(v) if k in ('flags', 'n', 'hz') else float(v))
    d = dd.Dial(dd.glob.glob('/dev/cu.usbserial*')[0])
    ack, rows = run(d, **kw)
    print('ack', list(ack) if ack else None, summarize(rows))
