"""Post-process maze routes: any-angle string pulling, arc fillets, exact clearance check.
Input: board export + newitems json [(net, layer, pts, w) | (net, 'V', (x,y))].
Output: prims json [('L', net, layer, p, q, w) | ('A', net, layer, s, e, sweep, w) | ('V', net, (x,y))]."""
import json, math, sys
import numpy as np
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree
from maze import Board, LAYERS, CLR, VIA_D

EDGE = 0.3
class Checker:
    def __init__(self, B, items):
        self.B = B
        self.geo = {L: [] for L in LAYERS}
        for L in LAYERS:
            for n, lst in B.cop[L].items():
                for g in lst: self.geo[L].append((n, g))
        self.tree = {L: STRtree([g for n, g in self.geo[L]]) for L in LAYERS}
        self.extra = {L: [] for L in LAYERS}   # (net, geom) of new routes, mutable
        self.edge = B.outline.exterior
    def set_extra(self, prims, skip=None):
        self.extra = {L: [] for L in LAYERS}
        for k, p in enumerate(prims):
            if k == skip: continue
            n, g, Ls = prim_geom(p)
            for L in Ls: self.extra[L].append((n, g))
    def bad(self, net, Ls, g, clr=CLR):
        for L in Ls:
            for idx in self.tree[L].query(g.buffer(clr + .001)):
                n, og = self.geo[L][idx]
                if n != net and g.distance(og) < clr - 1e-4: return (L, n)
            for n, og in self.extra[L]:
                if n != net and g.distance(og) < clr - 1e-4: return (L, n, 'new')
        if g.distance(self.B.cuts) < EDGE - 1e-4: return 'cut'
        if g.distance(self.edge) < EDGE - 1e-4: return 'edge'
        if g.intersects(self.B.kos): return 'keepout'
        return None

def arc_pts(c, r, a0, sweep, n=None):
    n = n or max(4, int(abs(sweep) / 6))
    return [(c[0] + r * math.cos(math.radians(a0 + sweep * k / n)), c[1] + r * math.sin(math.radians(a0 + sweep * k / n))) for k in range(n + 1)]

def prim_geom(p):
    if p[0] == 'V': return p[1], Point(*p[2]).buffer(VIA_D / 2, 16), LAYERS
    if p[0] == 'L': return p[1], LineString([p[3], p[4]]).buffer(p[5] / 2, 8), (p[2],)
    s, e, sw, w = p[3], p[4], p[5], p[6]
    return p[1], LineString(arc_poly(s, e, sw)).buffer(w / 2, 8), (p[2],)

def arc_poly(s, e, sweep):
    # centre from chord and sweep (CCW positive)
    th = math.radians(sweep); ch = math.dist(s, e); r = ch / 2 / math.sin(abs(th) / 2)
    mx, my = (s[0] + e[0]) / 2, (s[1] + e[1]) / 2
    d = math.sqrt(max(r * r - ch * ch / 4, 0)); ux, uy = (e[0] - s[0]) / ch, (e[1] - s[1]) / ch
    sgn = 1 if (sweep > 0) == (abs(sweep) < 180) else -1
    c = (mx - uy * d * sgn, my + ux * d * sgn)
    a0 = math.degrees(math.atan2(s[1] - c[1], s[0] - c[0]))
    return arc_pts(c, r, a0, sweep)

def pull(C, net, L, w, pts):
    out = [pts[0]]; i = 0
    while i < len(pts) - 1:
        j = len(pts) - 1
        while j > i + 1:
            g = LineString([pts[i], pts[j]]).buffer(w / 2, 8)
            if C.bad(net, (L,), g) is None: break
            j -= 1
        out.append(pts[j]); i = j
    return out

RADII = (3.0, 2.0, 1.5, 1.0, 0.7, 0.5, 0.3)
def fillet(C, net, L, w, pts, rmax=3.0):
    """Returns prims for a polyline with arc fillets at inner corners."""
    if len(pts) < 3:
        return [('L', net, L, pts[0], pts[-1], w)]
    segs = list(zip(pts, pts[1:]))
    budget = [math.dist(a, b) for a, b in segs]
    # each inner corner may use at most half of each adjacent segment (full at the route ends)
    prims = []; cur = pts[0]
    for k in range(1, len(pts) - 1):
        A, P, Cc = pts[k - 1], pts[k], pts[k + 1]
        u = np.subtract(P, A); u = u / np.linalg.norm(u); v = np.subtract(Cc, P); v = v / np.linalg.norm(v)
        cr = u[0] * v[1] - u[1] * v[0]; dot = float(np.clip(u @ v, -1, 1)); th = math.acos(dot)
        if th < math.radians(2):
            continue
        lim_in = budget[k - 1] * (1.0 if k == 1 else 0.5); lim_out = budget[k] * (1.0 if k == len(pts) - 2 else 0.5)
        lim_in = min(lim_in, math.dist(cur, P))
        done = False
        for r in RADII:
            if r > rmax: continue
            t = r * math.tan(th / 2)
            if t > lim_in - 1e-6 or t > lim_out - 1e-6: continue
            T1 = tuple(np.subtract(P, u * t)); T2 = tuple(np.add(P, v * t))
            sweep = math.degrees(th) * (1 if cr > 0 else -1)
            ap = arc_pts(None, 0, 0, 0) if False else None
            a = ('A', net, L, T1, T2, sweep, w)
            n_, g, _ = prim_geom(a)
            if C.bad(net, (L,), g) is None:
                if math.dist(cur, T1) > 1e-4: prims.append(('L', net, L, cur, T1, w))
                prims.append(a); cur = T2; done = True; break
        if not done:
            prims.append(('L', net, L, cur, P, w)); cur = P
    prims.append(('L', net, L, cur, pts[-1], w))
    return prims

def smooth(B, items, rmax=3.0, dopull=True):
    C = Checker(B, items)
    # raw prims first, so that every route sees the others
    raw = []
    for it in items:
        if it[1] == 'V': raw.append(('V', it[0], tuple(it[2])))
        else: raw.append(('P', it[0], it[1], [tuple(p) for p in it[2]], it[3]))
    def as_prims(lst):
        out = []
        for p in lst:
            if p[0] == 'P':
                for a, b in zip(p[3], p[3][1:]): out.append(('L', p[1], p[2], a, b, p[4]))
            elif isinstance(p, list): out.extend(p)
            else: out.append(p)
        return out
    cur = list(raw)
    for k, p in enumerate(cur):
        if p[0] != 'P': continue
        others = as_prims(cur[:k] + cur[k + 1:])
        C.set_extra(others)
        _, net, L, pts, w = p
        if dopull: pts = pull(C, net, L, w, pts)
        cur[k] = fillet(C, net, L, w, pts, rmax)
    prims = as_prims(cur)
    # final exact check
    viol = []
    for k, p in enumerate(prims):
        C.set_extra(prims, skip=k)
        n, g, Ls = prim_geom(p)
        b = C.bad(n, Ls, g)
        if b: viol.append((k, p[0], n, b))
    return prims, viol

if __name__ == '__main__':
    B = Board(sys.argv[1]); items = json.load(open(sys.argv[2]))
    prims, viol = smooth(B, items, rmax=float(sys.argv[4]) if len(sys.argv) > 4 else 3.0)
    print('prims', len(prims), 'arcs', sum(p[0] == 'A' for p in prims), 'viol', viol)
    json.dump(prims, open(sys.argv[3], 'w'))
