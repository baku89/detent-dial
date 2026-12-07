"""Negotiated-congestion (PathFinder-style) routing of a set of nets on top of the fixed board."""
import json, sys, os, time, pickle
import numpy as np
from shapely.geometry import LineString, Point
from shapely.ops import unary_union
from maze import *
from route_open import groups

WO = 0.2   # assumed half-footprint of other tracks: their half width (~0.1)
def footprint(geom_list, d):
    m = np.zeros((N, N), bool)
    for g in geom_list: m |= raster(g, d)
    return m

def route_one(B, net, w, fixed, pref, vpref, via_cost):
    """Route all groups of net (fixed copper + nothing new). Returns items list or None."""
    free, viaok = fixed
    items = []; newg = []
    saved = B.new
    while True:
        B.new = saved + newg
        gs = groups(B, net)
        B.new = saved
        if len(gs) < 2: return items
        gs.sort(key=lambda d: sum(d[L].area for L in LAYERS), reverse=True)
        src = {L: raster(gs[0][L]) & free[L] for L in LAYERS}
        dst = {L: np.zeros((N, N), bool) for L in LAYERS}
        for d in gs[1:]:
            for L in LAYERS: dst[L] |= raster(d[L]) & free[L]
        path = astar(free, viaok, src, dst, via_cost=via_cost, pref=pref, vpref=vpref)
        if path is None: return None
        for it in path_to_items(path, net, w):
            if it[0] == 'V':
                items.append((net, 'V', it[1])); newg.append((net, 'VIA', Point(*it[1]).buffer(VIA_D / 2, 16)))
            else:
                items.append((net, it[1], it[2], w)); newg.append((net, it[1], LineString(it[2]).buffer(w / 2, 8)))

def fp_of(items):
    """footprints: track-centre blocking per layer and via-centre blocking."""
    t = {L: np.zeros((N, N), bool) for L in LAYERS}; v = np.zeros((N, N), bool)
    for it in items:
        if it[1] == 'V':
            g = Point(*it[2]).buffer(VIA_D / 2, 16)
            for L in LAYERS: t[L] |= raster(g, CLR + WO / 2 + MARG)
            v |= raster(g, CLR + VIA_D / 2 + MARG)
        else:
            g = LineString(it[2]).buffer(it[3] / 2, 8)
            t[it[1]] |= raster(g, CLR + WO / 2 + MARG); v |= raster(g, CLR + VIA_D / 2 + MARG)
    return t, v

def centre(items):
    t = {L: np.zeros((N, N), bool) for L in LAYERS}; v = np.zeros((N, N), bool)
    for it in items:
        if it[1] == 'V': v |= raster(Point(*it[2]).buffer(0.06))
        else: t[it[1]] |= raster(LineString(it[2]).buffer(0.04))
    return t, v

if __name__ == '__main__':
    B = Board(sys.argv[1]); out = sys.argv[3]
    specs = [s.partition(':') for s in sys.argv[2].split(',')]
    nets = [(n, float(w or 0.18)) for n, _, w in specs]
    VIAC = float(os.environ.get('VIAC', 40)); ITER = int(os.environ.get('ITER', 12))
    cache = 'fixed_' + os.path.basename(sys.argv[1]) + '.pkl'
    allm = pickle.load(open(cache, 'rb')) if os.path.exists(cache) else {}
    fixed = {}; dirty = False
    for n, w in nets:
        k = (n, w)
        if k not in allm: allm[k] = build_masks(B, n, w)[:2]; dirty = True
        fixed[n] = allm[k]
    if dirty: pickle.dump(allm, open(cache, 'wb'))
    print('masks ready', flush=True)
    hist = np.zeros((2, N, N), np.float32); hv = np.zeros((N, N), np.float32)
    sol = {}; fps = {}; ctr = {}
    pres = 2.0
    for it in range(ITER):
        t0 = time.time(); todo = [n for n, w in nets] if it == 0 else bad
        for n, w in nets:
            if n not in todo: continue
            occ = np.zeros((2, N, N), np.float32); occv = np.zeros((N, N), np.float32)
            for m, (t, v) in fps.items():
                if m == n: continue
                occ[0] += t['TOP']; occ[1] += t['BOTTOM']; occv += v
            pref = pres * occ * 3 + hist
            vpref = pres * occv * 3 * 3 + hv
            r = route_one(B, n, w, fixed[n], pref, vpref, VIAC)
            if r is None: print('FAIL', n, flush=True); continue
            sol[n] = r; fps[n] = fp_of(r); ctr[n] = centre(r)
        # conflicts: centre of one net inside footprint of another
        bad = set(); nconf = 0
        for n in sol:
            ct, cv = ctr[n]
            for m in sol:
                if m == n: continue
                ft, fv = fps[m]
                c = [ct[L] & ft[L] for L in LAYERS]; cvv = cv & fv
                k = sum(int(x.sum()) for x in c) + int(cvv.sum())
                if k:
                    bad.add(n); bad.add(m); nconf += k
                    hist[0] += c[0]; hist[1] += c[1]; hv += cvv * 3
        print(f'iter {it} conflicts {nconf} nets {sorted(bad)} t={time.time()-t0:.0f}s', flush=True)
        json.dump([x for n in sol for x in sol[n]], open(out, 'w'))
        if not bad: break
        pres *= 1.6
