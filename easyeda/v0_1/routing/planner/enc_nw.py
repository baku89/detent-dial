"""ENC bundle (ENC_CS/SCK/MOSI/MISO/CAL_EN) + island 3V3 over the NW beam, all bends concentric.
U8 (encoder, TOP, island centre) south pins -> TOP down -> via staircase A (order swap: the pin order is the reverse
of the U6 pin order) -> BOTTOM west -> vias at the corners of a 90deg turn -> TOP north -> concentric 45deg -> NW up
the beam -> concentric CW 90deg around the NE slit tip -> NE -> concentric CW 90deg -> vias next to the U6 pads.
ENC_CAL_EN stays on TOP the whole way and drops to BOTTOM before its pad (USB_DN/DP sit between). 3V3 is the inner lane
around the slit tip and lands on the BOTTOM 3V3 track at y 21.47."""
import json, math, os, sys
import numpy as np
from trunk_ne2 import poly
S2 = math.sqrt(2)
TIP = (-14.35, 18.59)                      # centre of the round end of the slit NE of the NW beam
NC = 3.0                                   # that slit's centre line, offset from the beam axis (x+y=0)
R3 = 1.041                                 # 3V3 radius around the tip: puts the 3V3 lane through (-1.98, 4.75)
NAMES = ['3V3', 'ENC_CS', 'ENC_SCK', 'ENC_MOSI', 'ENC_MISO', 'ENC_CAL_EN']
R = [R3] + [R3 + 0.65 + 0.6 * i for i in range(5)]
D = [S2 * (NC - r) for r in R]             # beam lines x+y=D
C = [TIP[0] - TIP[1] - S2 * r for r in R]  # NE lines x-y=C
PIN_X = {'ENC_CS': 2.28, 'ENC_SCK': 1.63, 'ENC_MOSI': 0.98, 'ENC_MISO': 0.33, 'ENC_CAL_EN': -0.33}
PAD_Y = {'ENC_CS': 21.28, 'ENC_SCK': 22.13, 'ENC_MOSI': 22.98, 'ENC_MISO': 23.83, 'ENC_CAL_EN': 26.38}
PIN_Y = -2.87; ROW0 = -4.3; E0 = -3.0; VX = -10.25; RQ = 0.5; RN = 1.0
def Q(i): return ((D[i] + C[i]) / 2, (D[i] - C[i]) / 2)
def build():
    P = []
    # 3V3: east end on the island (existing TOP track to C26 continues from (0.42, 4.75)), up the beam, round the tip
    w = 0.3; v3 = (C[0] + 21.47, 21.47)
    P += poly('3V3', 'TOP', w, [(0.42, 4.75), (D[0] - 4.75, 4.75), Q(0), v3], [0, 1.0, R[0], 0]) + [('V', '3V3', v3)]
    for i in range(1, 6):
        n = NAMES[i]; w = 0.18; k = i - 1
        px = PIN_X[n]; yr = ROW0 - 0.6 * k; e = E0 - 0.6 * k
        cn = (e, D[i] - e)                                   # N -> NW corner
        rn = RN + 0.6 * (4 - k)                              # CCW, CAL_EN inner
        if n != 'ENC_CAL_EN':
            va, vb = (px, yr), (e, yr)
            P += [('L', n, 'TOP', (px, PIN_Y), va, w), ('V', n, va), ('L', n, 'BOTTOM', va, vb, w), ('V', n, vb)]
            s = VX + PAD_Y[n]; pc = ((s + C[i]) / 2, (s - C[i]) / 2)
            vu = (VX, PAD_Y[n])
            P += poly(n, 'TOP', w, [vb, cn, Q(i), pc, vu], [0, rn, R[i], RQ + 0.6 * k, 0])
            P += [('V', n, vu), ('L', n, 'BOTTOM', vu, (-9.45, PAD_Y[n]), w)]
        else:
            vc = (C[i] + PAD_Y[n], PAD_Y[n])
            P += poly(n, 'TOP', w, [(px, PIN_Y), (px, yr), (e, yr), cn, Q(i), vc], [0, 0.6, 0.6, rn, R[i], 0])
            P += [('V', n, vc), ('L', n, 'BOTTOM', vc, (-9.45, PAD_Y[n]), w)]
    # ENC_CS pull-up R13: via on the CS NE leg, BOTTOM to R13.2
    vr = (C[1] + 22.3, 22.3)
    P += [('V', 'ENC_CS', vr), ('L', 'ENC_CS', 'BOTTOM', vr, (-14.6, 22.33), 0.18)]
    # R27 (island side of the NW beam) GND via moved off the bundle
    P += [('L', 'GND', 'BOTTOM', (-8.86, 8.86), (-9.9, 7.4), 0.4), ('V', 'GND', (-9.9, 7.4))]
    return P
DEL = {'lines': ['15e683bfaca2c5ec', '0a5fa849c25fda26', 'e7e0529afafb935a', 'b86f17c3036d1af6', 'f3a0226d0406429c', '3658b4a16e777eb2'],
       'vias': ['b0939944bd5b68b4', 'f44e5d3a716eee96', 'f52b5f229591d6fd', '92bdd58993cb8ff2']}
if __name__ == '__main__':
    from maze import Board
    from smooth import Checker, prim_geom
    rb = sys.argv[1] if len(sys.argv) > 1 else 'rb14.json'
    b = json.load(open(rb)); dl = set(DEL['lines']); dv = set(DEL['vias'])
    for g in ('fixed', 'editable'):
        c = b['board']['copper'][g]; c['tracks'] = [t for t in c.get('tracks', []) if t['id'] not in dl]; c['vias'] = [v for v in c.get('vias', []) if v['id'] not in dv]
    json.dump(b, open('rb_enc_base.json', 'w'))
    B = Board('rb_enc_base.json'); prims = build(); Ck = Checker(B, [])
    bad = []
    for k, p in enumerate(prims):
        Ck.set_extra(prims, skip=k); n, g, Ls = prim_geom(p); e = Ck.bad(n, Ls, g)
        if e: bad.append((k, p[0], p[1], p[2] if p[0] != 'V' else '', [tuple(round(c, 2) for c in q) for q in p[2 if p[0] == 'V' else 3:][:2] if isinstance(q, tuple)], e))
    print('prims', len(prims), 'arcs', sum(p[0] == 'A' for p in prims), 'vias', sum(p[0] == 'V' for p in prims))
    for x in bad: print(x)
    json.dump(prims, open('p_enc.json', 'w')); json.dump(DEL, open('del_enc.json', 'w'))
