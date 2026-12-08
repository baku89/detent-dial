import json, sys, time, pickle
import numpy as np
from shapely.geometry import LineString, Point
from shapely.ops import unary_union
from maze import *

def groups(B, net):
    items = []
    for L in LAYERS:
        for g in B.cop[L].get(net, []): items.append(({L}, g))
    for n, g in B.vias:
        if n == net: items.append(({'TOP', 'BOTTOM'}, g))
    for n, l, g in B.new:
        if n == net: items.append(({'TOP', 'BOTTOM'} if l == 'VIA' else {l}, g))
    par = list(range(len(items)))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for i in range(len(items)):
        for j in range(i + 1, len(items)):
            if items[i][0] & items[j][0] and items[i][1].distance(items[j][1]) < 1e-4: par[f(i)] = f(j)
    gs = {}
    for i in range(len(items)): gs.setdefault(f(i), []).append(i)
    out = []
    for idx in gs.values():
        d = {L: unary_union([items[i][1] for i in idx if L in items[i][0]]) for L in LAYERS}
        out.append(d)
    return out

def route_net(B, net, w, **kw):
    log = []
    while True:
        gs = groups(B, net)
        if len(gs) < 2: return log
        free, viaok, own = build_masks(B, net, w)
        # connect the largest group to the nearest other group
        def area(d): return sum(d[L].area for L in LAYERS)
        gs.sort(key=area, reverse=True)
        src = {L: raster(gs[0][L]) & free[L] for L in LAYERS}
        dst = {L: np.zeros((N, N), bool) for L in LAYERS}
        for d in gs[1:]:
            for L in LAYERS: dst[L] |= raster(d[L]) & free[L]
        t = time.time()
        path = astar(free, viaok, src, dst, **kw)
        if path is None:
            log.append((net, 'FAIL', len(gs))); return log
        its = path_to_items(path, net, w)
        for it in its:
            if it[0] == 'V': B.new.append((net, 'VIA', Point(*it[1]).buffer(VIA_D / 2, 16))); B.newitems.append((net, 'V', it[1]))
            else:
                B.new.append((net, it[1], LineString(it[2]).buffer(w / 2, 8))); B.newitems.append((net, it[1], it[2], w))
        log.append((net, 'ok', len(gs), len(path), round(time.time() - t, 1)))
        print(log[-1], flush=True)

if __name__ == '__main__':
    B = Board(sys.argv[1]); B.newitems = []
    import os
    for fnn in filter(None, os.environ.get('PRE', '').split(',')):
        for it in json.load(open(fnn)):
            if it[1] == 'V': B.new.append((it[0], 'VIA', Point(*it[2]).buffer(VIA_D / 2, 16)))
            else: B.new.append((it[0], it[1], LineString(it[2]).buffer(it[3] / 2, 8)))
    nets = sys.argv[2].split(',')
    for spec in nets:
        net, _, w = spec.partition(':'); w = float(w or 0.18)
        print(route_net(B, net, w, via_cost=float(os.environ.get('VIAC', 40))), flush=True)
    json.dump(B.newitems, open(sys.argv[3], 'w'))
