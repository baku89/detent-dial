"""NE motor trunk v3: every bend of the bundle is a set of concentric arcs (0.6 mm pitch under the module, a fan
to 0.45 mm east of it, 0.45 mm from there on).
U6 pins -> vias (y 18.75, under the module) -> 45deg -> concentric CW 45deg bend (centre CS) -> east on TOP ->
concentric CW 90deg bend around the LED_D4 via (moved to x 19.75) -> corridor south -> concentric bends at U5.
LED_D4's TOP run gets a fillet concentric with IMOT_SENSE's bend. The INHC via moves 0.1 mm north for INHB's clearance."""
import json, math, os
import numpy as np
from maze import Board
from smooth import Checker, prim_geom, arc_poly
from trunk_ne2 import poly, to_items
PU = 0.6                                 # pitch under the module (45deg staircase, via pitch 0.85/sqrt2)
P = 0.45                                 # pitch from the taper on
XT0, XT1 = 5.0, 13.0                     # taper (fan) from PU to P
Y_PIN, VY = 17.68, 18.75
R0S = 0.8; Y0 = 19.7
CS = (-1.1686, Y0 - R0S)                 # centre of the 45deg bend under the module
LV = (21.01, 19.12)                      # LED_D4 via = centre of the 90deg bend
R0B = Y0 - LV[1]                         # 0.58
LANES = [('IMOT_SENSE', -2.45), ('SOA', -3.3), ('SOB', -4.15), ('SOC', -5.0), ('INHA', -5.85), ('INHB', -6.7),
         ('INHC', -7.55), ('INL_EN', -8.4), ('MOT_EN', None), ('MOT_FAULT', None)]
def W(n): return 0.25 if n.startswith('SO') else 0.18
RBIG = float(os.environ.get('RBIG', 2.0))  # inner radius of the big NE bend (v3 had 0.58, centred on the LED_D4 via)
CB = (21.59 - RBIG, LV[1])               # its centre: level with the LED_D4 via, which stays inside the inner arc
def X(k): return 21.59 + P * k
ENDS = {
 'IMOT_SENSE': [((X(0), -17.19), 2.0), ((18.78, -20.0), 0)],          # concentric with LED_D4's bend (r 1.42)
 'SOA':  [((X(1), -9.8), 2.4), ((28.15, -9.8), 0.4), ((28.15, -10.6), 0)],
 'SOB':  [((X(2), -9.35), 1.95), ((29.4, -9.35), 0.4), ((29.4, -10.6), 0)],
 'SOC':  [((X(3), -8.9), 1.5), ((30.65, -8.9), 0.4), ((30.65, -10.6), 0)],
 'INHA': [((X(4), -3.9), 1.9), ((28.1, -3.9), 0.4), ((28.1, -2.85), 0)],
 'INHB': [((X(5), -3.45), 1.45), ((27.05, -3.45), 0.3), ((27.35, -2.7), 0)],
 'INHC': [((X(6), -3.0), 1.0), ((26.6, -3.0), 0)],
 'INL_EN': [((X(7), -2.1), 1.5), ((29.75, -2.1), 0.3), ((29.75, -2.75), 0)],
 'MOT_EN': [((X(8), -1.65), 1.05), ((31.85, -1.65), 0.8), ((31.85, -6.1), 0.56), ((30.13, -6.1), 0)],
 'MOT_FAULT': [((X(9), -1.2), 0.6), ((32.3, -1.2), 1.25), ((32.3, -6.88), 0.5), ((31.74, -7.44), 0)],
}
END_VIA = {'SOA': (28.15, -10.6), 'SOB': (29.4, -10.6), 'SOC': (30.65, -10.6), 'INHA': (28.1, -2.85), 'INHB': (27.35, -2.7),
           'INHC': (26.6, -2.9), 'INL_EN': (29.75, -2.75)}
END_STUB = {'SOA': ((28.15, -10.6), (28.15, -10.0)), 'SOB': ((29.4, -10.6), (29.4, -10.0)), 'SOC': ((30.65, -10.6), (30.65, -10.0))}
N45 = np.array([-1.0, 1.0]) / math.sqrt(2)
def build():
    prims = []
    # LED_D4 on TOP: via near LED3 -> diagonal -> north at x 19.75, jog west of the VSYS vias, -> new via next to LED4
    prims += poly('LED_D4', 'TOP', 0.254, [(15.68, -22.28), (21.01, -16.95), LV], [0, 1.42, 0])
    for k, (n, px) in enumerate(LANES):
        w = W(n); rs = R0S + PU * k; yu = CS[1] + rs; y = CB[1] + RBIG + P * k; rb = y - CB[1]
        if px is not None:
            v = (px, VY); prims += [('L', n, 'BOTTOM', (px, Y_PIN), v, w)]
        else:
            vy = rs * math.sqrt(2) + CS[1] - 8.45 - CS[0]; v = (-8.45, vy)
            pad = (-9.45, {'MOT_EN': 18.73, 'MOT_FAULT': 19.58}[n]); k1 = (-9.27, pad[1])
            prims += [('L', n, 'BOTTOM', pad, k1, w), ('L', n, 'BOTTOM', k1, v, w)]
        prims.append(('V', n, v))
        T = tuple(map(float, np.array(CS) + rs * N45)); H = (CS[0], yu)
        prims += [('L', n, 'TOP', v, T, w), ('A', n, 'TOP', T, H, -45.0, w)]
        prims += poly(n, 'TOP', w, [H, (XT0, yu), (XT1, y), (CB[0], y)], [0, 3.0, 3.0, 0])
        prims.append(('A', n, 'TOP', (CB[0], y), (CB[0] + rb, CB[1]), -90.0, w))
        pts = [(CB[0] + rb, CB[1])] + [p for p, _ in ENDS[n]]; rad = [0] + [rr for _, rr in ENDS[n]]
        prims += poly(n, 'TOP', w, pts, rad)
        if n in END_VIA: prims.append(('V', n, END_VIA[n]))
        if n in END_STUB: prims.append(('L', n, 'BOTTOM', END_STUB[n][0], END_STUB[n][1], w))
    return prims
if __name__ == '__main__':
    B = Board(os.environ.get('RB', 'rb15_noNE.json')); prims = build(); C = Checker(B, [])
    bad = []
    for k, p in enumerate(prims):
        C.set_extra(prims, skip=k); n, g, Ls = prim_geom(p); e = C.bad(n, Ls, g)
        if e: bad.append((k, p[0], p[1], p[2], [tuple(round(c, 2) for c in q) if isinstance(q, tuple) else q for q in p[3:5]], e))
    print('prims', len(prims), 'arcs', sum(p[0] == 'A' for p in prims))
    for b_ in bad: print(b_)
    json.dump(prims, open(os.environ.get('OUT', 'p_trunkne4.json'), 'w'))
