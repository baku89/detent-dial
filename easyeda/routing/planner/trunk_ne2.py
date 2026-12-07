"""NE motor trunk, full: U6 -> under-module staircase -> east -> CW arc around the LED_D4 via -> corridor south ->
hand-made ends at U5 (vias at the old INH/INL_EN stub heads, SO vias just below R9..R11), IMOT open end towards U4."""
import json, math, os, sys
import numpy as np
from maze import Board
from smooth import Checker, prim_geom, arc_poly
Y_PIN, VY, P = 17.68, 18.75, 0.45
CX, CY, R0 = 21.01, 19.12, 0.58
Y0 = CY + R0
FIL = 0.8
LANES = [('IMOT_SENSE', -2.45), ('SOA', -3.3), ('SOB', -4.15), ('SOC', -5.0), ('INHA', -5.85), ('INHB', -6.7),
         ('INHC', -7.55), ('INL_EN', -8.4), ('MOT_EN', None), ('MOT_FAULT', None)]
MOTVIA = {'MOT_EN': (-8.45, 19.55), 'MOT_FAULT': (-8.45, 20.4)}
def W(n): return 0.25 if n.startswith('SO') else 0.18
def X(k): return CX + R0 + P * k
# corridor end paths: list of (point, radius at that corner); first point is the corridor top (X(k), CY)
ENDS = {
 'IMOT_SENSE': [((21.59, -17.19), 2.0), ((18.78, -20.0), 0)],
 'SOA':  [((X(1), -9.8), 2.4), ((28.15, -9.8), 0.4), ((28.15, -10.6), 0)],
 'SOB':  [((X(2), -9.35), 1.95), ((29.4, -9.35), 0.4), ((29.4, -10.6), 0)],
 'SOC':  [((X(3), -8.9), 1.5), ((30.65, -8.9), 0.4), ((30.65, -10.6), 0)],
 'INHA': [((X(4), -4.1), 1.0), ((28.1, -4.1), 0.4), ((28.1, -2.85), 0)],
 'INHB': [((X(5), -3.55), 1.0), ((27.05, -3.55), 0.3), ((27.35, -2.7), 0)],
 'INHC': [((X(6), -3.0), 1.0), ((26.6, -3.0), 0)],
 'INL_EN': [((X(7), -2.1), 1.0), ((29.75, -2.1), 0.3), ((29.75, -2.75), 0)],
 'MOT_EN': [((X(8), -1.55), 1.0), ((31.85, -1.55), 0.8), ((31.85, -6.1), 0.56), ((30.13, -6.1), 0)],
 'MOT_FAULT': [((X(9), -1.0), 1.0), ((32.3, -1.0), 1.25), ((32.3, -6.88), 0.5), ((31.74, -7.44), 0)],
}
END_VIA = {'SOA': (28.15, -10.6), 'SOB': (29.4, -10.6), 'SOC': (30.65, -10.6), 'INHA': (28.1, -2.85), 'INHB': (27.35, -2.7),
           'INHC': (26.6, -3.0), 'INL_EN': (29.75, -2.75)}
END_STUB = {'SOA': ((28.15, -10.6), (28.15, -10.0)), 'SOB': ((29.4, -10.6), (29.4, -10.0)), 'SOC': ((30.65, -10.6), (30.65, -10.0))}
def poly(n, L, w, pts, rad):
    """polyline with per-corner fillet radius"""
    out = []; cur = pts[0]
    for i in range(1, len(pts) - 1):
        A, Pc, C = np.array(pts[i - 1]), np.array(pts[i]), np.array(pts[i + 1])
        u = (Pc - A) / np.linalg.norm(Pc - A); v = (C - Pc) / np.linalg.norm(C - Pc)
        th = math.acos(float(np.clip(u @ v, -1, 1))); r = rad[i]
        if th < 1e-6 or r <= 0:
            out.append(('L', n, L, tuple(cur), tuple(Pc), w)); cur = Pc; continue
        t = r * math.tan(th / 2); T1 = Pc - u * t; T2 = Pc + v * t
        cr = u[0] * v[1] - u[1] * v[0]
        if np.linalg.norm(T1 - np.array(cur)) > 1e-6: out.append(('L', n, L, tuple(map(float, cur)), tuple(map(float, T1)), w))
        out.append(('A', n, L, tuple(map(float, T1)), tuple(map(float, T2)), math.degrees(th) * (1 if cr > 0 else -1), w)); cur = T2
    out.append(('L', n, L, tuple(map(float, cur)), tuple(pts[-1]), w))
    return out
def build():
    prims = []
    for k, (n, px) in enumerate(LANES):
        w = W(n); y = Y0 + k * P; r = y - CY
        if px is not None:
            v = (px, VY); prims += [('L', n, 'BOTTOM', (px, Y_PIN), v, w)]
        else:
            v = MOTVIA[n]; pad = (-9.45, {'MOT_EN': 18.73, 'MOT_FAULT': 19.58}[n]); k1 = (-9.27, pad[1])
            prims += [('L', n, 'BOTTOM', pad, k1, w), ('L', n, 'BOTTOM', k1, v, w)]
        prims.append(('V', n, v))
        cx = v[0] + (y - v[1])
        t = FIL * math.tan(math.radians(22.5))
        a = (cx - t / math.sqrt(2), y - t / math.sqrt(2)); b = (cx + t, y)
        prims += [('L', n, 'TOP', v, a, w), ('A', n, 'TOP', a, b, -45.0, w), ('L', n, 'TOP', b, (CX, y), w),
                  ('A', n, 'TOP', (CX, y), (CX + r, CY), -90.0, w)]
        pts = [(CX + r, CY)] + [p for p, _ in ENDS[n]]; rad = [0] + [rr for _, rr in ENDS[n]]
        prims += poly(n, 'TOP', w, pts, rad)
        if n in END_VIA: prims.append(('V', n, END_VIA[n]))
        if n in END_STUB: prims.append(('L', n, 'BOTTOM', END_STUB[n][0], END_STUB[n][1], w))
    return prims
def to_items(prims):
    out = []
    for p in prims:
        if p[0] == 'V': out.append((p[1], 'V', list(p[2])))
        elif p[0] == 'L': out.append((p[1], p[2], [list(p[3]), list(p[4])], p[5]))
        else: out.append((p[1], p[2], [list(q) for q in arc_poly(p[3], p[4], p[5])], p[6]))
    return out
if __name__ == '__main__':
    B = Board(os.environ.get('RB', 'rb12.json')); prims = build(); C = Checker(B, [])
    bad = []
    for k, p in enumerate(prims):
        C.set_extra(prims, skip=k); n, g, Ls = prim_geom(p); e = C.bad(n, Ls, g)
        if e: bad.append((k, p[0], p[1], p[2], [tuple(round(c, 2) for c in q) if isinstance(q, tuple) else q for q in p[3:5]], e))
    print('prims', len(prims), 'arcs', sum(p[0] == 'A' for p in prims))
    for b_ in bad: print(b_)
    json.dump(prims, open('p_trunkne2.json', 'w')); json.dump(to_items(prims), open('i_trunkne2.json', 'w'))
