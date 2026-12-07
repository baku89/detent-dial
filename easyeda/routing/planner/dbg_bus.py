"""Debug bus (2026-12-07): UART_TX, UART_RX, EN, 3V3 and BOOT from the ESP32 to the debug pad column on the right edge.
Hand-designed like nw_bus.py. Width 0.2, lane pitch 0.6 (vias sit next to the neighbour lane). Output prims (mm, y-up).

- R12/C18 (EN pull-up and RC) move next to the EN pin (east of U6, bottom), standing on the EN lane at 45 deg.
- 3V3 (from U6.3) and BOOT (U6.4) leave the south pin row through vias under the module, run east on TOP south of the
  motor trunk, drop to the bottom in the pocket between U6 and MID_N, go north on the bottom, and hop over MID_N on TOP
  (45 deg NE). The 3V3 TOP line goes on to a via next to R12.1.
- UART_TX/RX: bottom stub south to vias under the module (y=30.3, like nw_bus), TOP east, vias down onto the diagonal.
- EN: bottom, north of its pin along the board edge, then down the diagonal past R12 and C18.
- All five run SE on the bottom parallel to MID_N (x+y=34.43), turn east, pass under the NE M3 hole (MH2), and split:
  BOOT and 3V3 turn south west of the pad column and enter their pads from the west; TX, RX, EN go round the east side
  and enter from the east. BOOT stops at its pad (SW1 is not decided yet).
Usage: dbg_bus.py out.json  (also writes out.parts.json: component moves)"""
import json, math, sys
W = 0.2
pr = []
def rnd(p): return [round(p[0], 4), round(p[1], 4)]
def L(n, ly, a, b, w=W): pr.append(['L', n, ly, rnd(a), rnd(b), w])
def V(n, p): pr.append(['V', n, rnd(p)])
def path(n, ly, pts, radii):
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
        pr.append(['A', n, ly, rnd(a), rnd(b), round(math.degrees(th) * (1 if cr > 0 else -1), 4), W])
        cur = b
    L(n, ly, cur, pts[-1])

S2 = math.sqrt(2); P = 0.6
C0 = 34.43                                   # MID_N diagonal x+y=C0 (bottom)
ORDER = ['BOOT', '3V3', 'UART_TX', 'UART_RX', 'EN']      # SW -> NE on the diagonal, south -> north on the east run
D = {n: 0.6 + P * i for i, n in enumerate(ORDER)}         # offset from MID_N
C = {n: C0 + D[n] * S2 for n in ORDER}                    # lane line x+y=C
YE = {n: 23.85 + P * i for i, n in enumerate(ORDER)}      # east-run level (EN 26.25 clears MH2)
RD = {n: 1.0 + P * (4 - i) for i, n in enumerate(ORDER)}  # diagonal->east left turn, EN inner
def corner_de(n): return (C[n] - YE[n], YE[n])

# --- 3V3 and BOOT: south pin row -> TOP -> pocket -> TOP over MID_N
L('3V3', 'BOTTOM', (1.801, 17.681), (1.8, 18.7)); V('3V3', (1.8, 18.7))
L('3V3', 'TOP', (1.8, 18.7), (5.9, 18.7)); V('3V3', (5.9, 18.7))
L('3V3', 'BOTTOM', (5.9, 18.7), (5.9, 25.9)); V('3V3', (5.9, 25.9))
L('BOOT', 'BOTTOM', (0.95, 17.681), (0.95, 18.7)); V('BOOT', (0.95, 18.7))
path('BOOT', 'TOP', [(0.95, 18.7), (1.55, 18.1), (6.7, 18.1)], [0.4]); V('BOOT', (6.7, 18.1))
L('BOOT', 'BOTTOM', (6.7, 18.1), (6.7, 25.9)); V('BOOT', (6.7, 25.9))
# TOP 45 deg NE along x-y=const onto the lane lines, vias there
def on_line_xmy(k, c): return ((c + k) / 2, (c - k) / 2)      # x-y=k meets x+y=c
VB = on_line_xmy(6.7 - 25.9, C['BOOT']); V('BOOT', VB); L('BOOT', 'TOP', (6.7, 25.9), VB)
V3a = on_line_xmy(-20.0, C['3V3']); V('3V3', V3a)
V3b = (10.6, 30.6); V('3V3', V3b)
L('3V3', 'TOP', (5.9, 25.9), V3a); L('3V3', 'TOP', V3a, V3b)

# --- UART: bottom stubs to vias under the module, TOP east, vias onto the diagonal
L('UART_TX', 'BOTTOM', (-1.6, 31.679), (-1.6, 30.3)); V('UART_TX', (-1.6, 30.3))
L('UART_RX', 'BOTTOM', (-0.749, 31.679), (-0.75, 30.3)); V('UART_RX', (-0.75, 30.3))
VTX = (C['UART_TX'] - 29.45, 29.45); VRX = (C['UART_RX'] - 30.3, 30.3)
path('UART_TX', 'TOP', [(-1.6, 30.3), (-0.75, 29.45), VTX], [0.5]); V('UART_TX', VTX)
L('UART_RX', 'TOP', (-0.75, 30.3), VRX); V('UART_RX', VRX)

# --- EN start: pin north along the edge, onto its diagonal
EN0 = (C['EN'] - 32.4, 32.4)
START = {'BOOT': [VB], '3V3': [V3a], 'UART_TX': [VTX], 'UART_RX': [VRX],
         'EN': [(3.5, 31.679), (3.5, 32.4), EN0]}
SRAD = {'EN': [0.3, 0.6]}

# --- R12 / C18 on the EN lane (pads along NE, the EN pad on the lane)
u = (1 / S2, 1 / S2); dse = (1 / S2, -1 / S2)
E1 = (9.0, C['EN'] - 9.0)
E2 = (E1[0] + 1.1 * dse[0], E1[1] + 1.1 * dse[1])
R12_1 = (E1[0] + 0.866 * u[0], E1[1] + 0.866 * u[1])
C18_2 = (E2[0] + 0.84 * u[0], E2[1] + 0.84 * u[1])
parts = {'R12': {'x': E1[0] + 0.433 * u[0], 'y': E1[1] + 0.433 * u[1], 'rot': 225, 'pads': {'2': E1, '1': R12_1}},
         'C18': {'x': E2[0] + 0.42 * u[0], 'y': E2[1] + 0.42 * u[1], 'rot': 45, 'pads': {'1': E2, '2': C18_2}}}
L('3V3', 'BOTTOM', R12_1, V3b)
VG = (11.0, 28.95); L('GND', 'BOTTOM', C18_2, VG); V('GND', VG)

# --- the bundle: diagonal -> east run -> split at the pad column
PAD = {'3V3': (27.127, 19.009), 'UART_TX': (26.873, 16.469), 'UART_RX': (27.127, 13.929), 'EN': (26.873, 11.389), 'BOOT': (27.127, 8.849)}
XW = {'BOOT': 24.8, '3V3': 25.4}                 # west group descends here
XE = {'UART_TX': 28.3, 'UART_RX': 28.9, 'EN': 29.5}
RW = {'BOOT': 1.0, '3V3': 1.6}; RE = {'UART_TX': 1.4, 'UART_RX': 2.0, 'EN': 2.6}
for n in ORDER:
    pts = list(START[n]); rad = list(SRAD.get(n, []))
    pts += [corner_de(n)]; rad += [RD[n]]
    if n in XW:
        pts += [(XW[n], YE[n]), (XW[n], PAD[n][1]), PAD[n]]; rad += [RW[n], 0.6]
    else:
        pts += [(XE[n], YE[n]), (XE[n], PAD[n][1]), PAD[n]]; rad += [RE[n], 0.6]
    path(n, 'BOTTOM', pts, rad)

out = sys.argv[1]
json.dump(pr, open(out, 'w'))
json.dump(parts, open(out.replace('.json', '.parts.json'), 'w'), indent=1)
print(len(pr), 'prims', {k: (round(v['x'], 3), round(v['y'], 3)) for k, v in parts.items()})
