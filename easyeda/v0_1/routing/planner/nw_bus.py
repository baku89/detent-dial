"""NW bus (2026-12-07): ADC SPI/DRDY (7) and spare GPIO33-36 (4) from the ESP32 to the left edge, by hand.
U6 top-row pins (GPIO35, GPIO36, SCLK, MOSI, MISO, CS1, CS2): bottom stub south to a via under the module body
(y=30.3), TOP out to the west (GPIO35/36 north-then-west, the ADC five south-then-west, nested).
U6 west-column pins: DRDY2 via just west of its pin, TOP down to its level; GPIO34, GPIO33, DRDY1 west on the bottom,
45 deg up to vias on a NE-SW diagonal, then TOP.
TOP run west along y 27.4..32.4, one concentric left turn east of the NW M3 hole (MH1), down to y=26.4.
GPIO (outer) S-turns west under MH1, turns south on the far side of the GPIO pad column and enters each pad from
the west. ADC (inner) jogs 45 deg west into the channel between the pad column and MID_N and runs south to y=9;
the last bit to U9/U10 is left to the maze router. Width 0.2. Output prims (mm, y-up). Usage: nw_bus.py out.json"""
import json, math, sys
W = 0.2
pr = []
def L(n, ly, a, b): pr.append(['L', n, ly, [round(a[0], 4), round(a[1], 4)], [round(b[0], 4), round(b[1], 4)], W])
def V(n, p): pr.append(['V', n, [round(p[0], 4), round(p[1], 4)]])
def path(n, ly, pts, radii):
    """Polyline; corner i (1..n-2) filleted with radii[i-1] (0 = sharp)."""
    cur = pts[0]
    for i in range(1, len(pts) - 1):
        p0, p, p1 = pts[i - 1], pts[i], pts[i + 1]
        r = radii[i - 1]
        d1 = (p[0] - p0[0], p[1] - p0[1]); l1 = math.hypot(*d1); d1 = (d1[0] / l1, d1[1] / l1)
        d2 = (p1[0] - p[0], p1[1] - p[1]); l2 = math.hypot(*d2); d2 = (d2[0] / l2, d2[1] / l2)
        cr = d1[0] * d2[1] - d1[1] * d2[0]; th = math.acos(max(-1, min(1, d1[0] * d2[0] + d1[1] * d2[1])))
        if r <= 0 or th < 1e-6:
            L(n, ly, cur, p); cur = p; continue
        t = r * math.tan(th / 2)
        a = (p[0] - d1[0] * t, p[1] - d1[1] * t); b = (p[0] + d2[0] * t, p[1] + d2[1] * t)
        if math.hypot(a[0] - cur[0], a[1] - cur[1]) > 1e-4: L(n, ly, cur, a)
        pr.append(['A', n, ly, [round(a[0], 4), round(a[1], 4)], [round(b[0], 4), round(b[1], 4)], round(math.degrees(th) * (1 if cr > 0 else -1), 4), W])
        cur = b
    L(n, ly, cur, pts[-1])

# TOP run levels (y) west of x=-15.2, north to south. GPIO outer (north), ADC inner.
LV = {'GPIO36': 32.4, 'GPIO35': 32.0, 'GPIO34': 31.4, 'GPIO33': 30.8, 'ADC_DRDY1': 30.2, 'ADC_DRDY2': 29.6,
      'ADC_SCLK': 29.0, 'ADC_MOSI': 28.6, 'ADC_MISO': 28.2, 'ADC_CS1': 27.8, 'ADC_CS2': 27.4}
Y0 = 27.4                       # innermost level (CS2)
XT, RT = -21.2, 1.0             # turn 1: CS2 corner x and radius; centre (XT+RT, Y0-RT) = (-20.2, 26.4)
YS = Y0 - RT                    # all lines leave turn 1 at y=26.4
def xd(n): return XT - (LV[n] - Y0)   # descent x after turn 1

# U6 top row: pin x, via under the body at y=30.3
YV = 30.3
TOPROW = {'GPIO35': -8.4, 'GPIO36': -7.55, 'ADC_SCLK': -5.85, 'ADC_MOSI': -5.0, 'ADC_MISO': -4.15, 'ADC_CS1': -3.3, 'ADC_CS2': -2.45}
start = {}                      # net -> list of TOP points before the turn-1 corner
for n, x in TOPROW.items():
    L(n, 'BOTTOM', (x, 31.68), (x, YV)); V(n, (x, YV))
    start[n] = [(x, YV), (x, LV[n])]
# DRDY2: via west of its pin, TOP 45 deg down to its level
L('ADC_DRDY2', 'BOTTOM', (-9.45, 30.63), (-10.25, 30.63)); V('ADC_DRDY2', (-10.25, 30.63))
start['ADC_DRDY2'] = [(-10.25, 30.63), (-10.25 - (30.63 - LV['ADC_DRDY2']), LV['ADC_DRDY2'])]
# GPIO34, GPIO33, DRDY1: bottom west, 45 deg up to vias on a NE-SW diagonal
VX = {'GPIO34': -14.0, 'GPIO33': -14.6, 'ADC_DRDY1': -15.2}
PIN = {'GPIO34': 29.78, 'GPIO33': 28.93, 'ADC_DRDY1': 28.08}
for n in VX:
    vx, vy, py = VX[n], LV[n], PIN[n]
    path(n, 'BOTTOM', [(-9.45, py), (vx + (vy - py), py), (vx, vy)], [0.8])
    V(n, (vx, vy)); start[n] = [(vx, vy)]

for n in LV:
    s = start[n]; d = LV[n] - Y0
    corner = (XT - d, LV[n])
    pts = s + [corner]
    rad = [0.3] * (len(s) - 1) + [RT + d]
    if n.startswith('GPIO'):
        # turn 2 (right, centre (-27.2, 26.4)), turn 3 (left, centre (-27.4, 22.8)), then south to the pad row, east into the pad
        c2x, c3x, c3y = -27.2, -27.4, 22.8
        r2 = xd(n) - c2x; yw = YS - r2           # heading-west level
        r3 = yw - c3y; xs = c3x - r3              # heading-south x on the far side of the pads
        pad = {'GPIO33': (-26.87, 16.47), 'GPIO34': (-27.13, 13.93), 'GPIO35': (-26.87, 11.39), 'GPIO36': (-27.13, 8.85)}[n]
        pts += [(xd(n), yw), (xs, yw), (xs, pad[1]), pad]
        rad += [r2, r3, 0.6]
    else:
        # 45 deg jog west by 1.7 into the channel, then south to y=9
        J = 1.7; e = XT - xd(n)                  # e = offset to the west of CS2
        k = math.tan(math.radians(22.5))
        ya = 23.6 + e * k                        # corners of a parallel 45 deg jog sit on the bisectors
        yb = 23.6 - J + e * k
        pts += [(xd(n), ya), (xd(n) - J, yb), (xd(n) - J, 9.0)]
        rad += [0.5 + (2.8 - e), 0.5 + e]
    path(n, 'TOP', pts, rad)
json.dump(pr, open(sys.argv[1], 'w')); print(len(pr), 'prims')
