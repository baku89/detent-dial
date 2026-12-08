"""Small 2-layer grid router (A*, 8 directions, turn and via costs) for the nets the autorouter left open.
Coordinates mm, y-up. Output items in the trunk2_apply.js format (mil)."""
import json, math, heapq, sys, os
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from obs import pad_geom

H = 0.1; X0, Y0 = -33.0, -33.0; N = 661
CLR = 0.152; MARG = 0.025
VIA_D, VIA_H = 0.61, 0.305
LAYERS = ('TOP', 'BOTTOM')
gx = X0 + H * np.arange(N); GX, GY = np.meshgrid(gx, gx, indexing='ij')   # [i, j] -> (x, y)

def raster(geom, dist=0.0):
    """Boolean grid of points within dist of geom."""
    m = np.zeros((N, N), bool)
    if geom is None or geom.is_empty: return m
    g = geom.buffer(dist, 8) if dist > 0 else (geom.buffer(dist, 8) if dist < 0 else geom)
    if g.is_empty: return m
    x0, y0, x1, y1 = g.bounds
    i0, i1 = max(0, int((x0 - X0) / H) - 1), min(N, int((x1 - X0) / H) + 2)
    j0, j1 = max(0, int((y0 - Y0) / H) - 1), min(N, int((y1 - Y0) / H) + 2)
    if i0 >= i1 or j0 >= j1: return m
    shapely.prepare(g)
    m[i0:i1, j0:j1] = shapely.contains_xy(g, GX[i0:i1, j0:j1], GY[i0:i1, j0:j1])
    return m

class Board:
    def __init__(self, fn):
        b = json.load(open(fn))['board']; self.b = b
        self.cop = {L: {} for L in LAYERS}       # net -> list of geoms
        def add(L, n, g): self.cop[L].setdefault(n or '', []).append(g)
        self.pads = []; self.vias = []
        for p in b['pads']:
            g = pad_geom(p); Ls = p['layers'] if not p.get('hole') else list(LAYERS)
            for L in Ls:
                if L in LAYERS: add(L, p.get('net'), g)
            self.pads.append((p.get('component', '') + '.' + str(p['number']), p.get('net') or '', Ls, g))
        for grp in ('fixed', 'editable'):
            for t in b['copper'][grp].get('tracks', []):
                add(t['layer'], t['net'], LineString([(q['x'], -q['y']) for q in t['points']]).buffer(t['widthMm'] / 2, 8))
            for v in b['copper'][grp].get('vias', []):
                g = Point(v['at']['x'], -v['at']['y']).buffer(v.get('diameterMm', .61) / 2, 16)
                for L in LAYERS: add(L, v.get('net'), g)
                self.vias.append((v.get('net') or '', g))
        holes = [Point(h['at']['x'], -h['at']['y']).buffer(h.get('diameterMm', 1) / 2, 16) for h in b.get('holes', []) if 'at' in h]
        self.cuts = unary_union([Polygon([(p['x'], -p['y']) for p in c]).buffer(0) for c in b['cutouts']] + holes)
        self.kos = unary_union([Polygon([(p['x'], -p['y']) for p in k['polygon']['outer']]).buffer(0) for k in b['keepouts']])
        self.outline = Polygon([(q['x'], -q['y']) for q in b['outline']])
        self.new = []   # (net, layer, geom) added by this router
    def net_geom(self, L, net):
        return unary_union(self.cop[L].get(net, []) + [g for n, l, g in self.new if n == net and l in (L, 'VIA')])
    def other_geom(self, L, net):
        gs = [g for n, lst in self.cop[L].items() if n != net for g in lst]
        gs += [g for n, l, g in self.new if n != net and l in (L, 'VIA')]
        return unary_union(gs)

def build_masks(B, net, w):
    """free[L] for track centres, viaok for via centres, own[L] for own-net copper."""
    d_trk = w / 2 + CLR + MARG; d_via = VIA_D / 2 + CLR + MARG
    edge = B.outline.exterior
    free, viaok, own = {}, None, {}
    hard_t = raster(B.cuts, w / 2 + 0.3 + MARG) | raster(edge, w / 2 + 0.3 + MARG) | raster(B.kos, w / 2 + MARG) | ~raster(B.outline)
    hard_v = raster(B.cuts, VIA_D / 2 + 0.3 + MARG) | raster(edge, VIA_D / 2 + 0.3 + MARG) | raster(B.kos, VIA_D / 2 + MARG) | ~raster(B.outline)
    vb = hard_v.copy()
    for L in LAYERS:
        og = B.other_geom(L, net)
        blk = raster(og, d_trk) | hard_t
        vb |= raster(og, d_via)
        mine = B.net_geom(L, net)
        own[L] = raster(mine)
        inside = raster(mine, -w / 2) if not mine.is_empty else np.zeros((N, N), bool)
        free[L] = (~blk) | (inside & ~hard_t)
    viaok = ~vb
    return free, viaok, own

DIRS = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
def astar(free, viaok, src, dst, turn45=1.5, turn90=6.0, via_cost=25.0, pref=None, vpref=None):
    """src/dst: {L: bool mask}. Returns list of (L, i, j)."""
    Li = {L: k for k, L in enumerate(LAYERS)}
    tgt = np.stack([dst[L] for L in LAYERS])
    ti = np.argwhere(tgt)
    if not len(ti): return None
    tc = ti[:, 1:].mean(0)
    def h(i, j):   # admissible-ish: octile distance to target centroid minus spread
        dx, dy = abs(i - tc[0]), abs(j - tc[1])
        return 0.9 * (max(dx, dy) + 0.414 * min(dx, dy)) - spread
    spread = float(np.max(np.hypot(ti[:, 1] - tc[0], ti[:, 2] - tc[1])))
    fr = np.stack([free[L] for L in LAYERS])
    g = np.full((2, 8, N, N), np.inf, np.float32)
    par = {}
    pq = []
    for k, L in enumerate(LAYERS):
        for i, j in np.argwhere(src[L] & free[L]):
            for d in range(8):
                g[k, d, i, j] = 0; heapq.heappush(pq, (h(i, j), 0.0, k, d, int(i), int(j)))
    while pq:
        f, c, k, d, i, j = heapq.heappop(pq)
        if c > g[k, d, i, j]: continue
        if tgt[k, i, j]:
            path = [(LAYERS[k], i, j)]; s = (k, d, i, j)
            while s in par:
                s = par[s]; path.append((LAYERS[s[0]], s[2], s[3]))
            return path[::-1]
        for nd in range(8):
            dd = (nd - d) % 8; dd = min(dd, 8 - dd)
            if dd > 2: continue
            di, dj = DIRS[nd]; ni, nj = i + di, j + dj
            if not (0 <= ni < N and 0 <= nj < N) or not fr[k, ni, nj]: continue
            if di and dj and not (fr[k, i + di, j] and fr[k, i, j + dj]): continue
            step = 1.414 if di and dj else 1.0
            nc = c + step + (0 if dd == 0 else turn45 if dd == 1 else turn90)
            if pref is not None: nc += pref[k, ni, nj]
            if nc < g[k, nd, ni, nj]:
                g[k, nd, ni, nj] = nc; par[(k, nd, ni, nj)] = (k, d, i, j)
                heapq.heappush(pq, (nc + h(ni, nj), nc, k, nd, ni, nj))
        if viaok[i, j]:
            ok = 1 - k
            if fr[ok, i, j]:
                nc = c + via_cost + (vpref[i, j] if vpref is not None else 0)
                if nc < g[ok, d, i, j]:
                    g[ok, d, i, j] = nc; par[(ok, d, i, j)] = (k, d, i, j)
                    heapq.heappush(pq, (nc + h(i, j), nc, ok, d, i, j))
    return None

def xy(i, j): return (round(X0 + H * i, 4), round(Y0 + H * j, 4))

def path_to_items(path, net, w):
    """Collapse to segments per layer; vias at layer changes. Returns list of ('L', layer, [pts]) and ('V', (x,y))."""
    out = []; cur = [path[0]]
    for p in path[1:]:
        if p[0] != cur[-1][0]:
            out.append(('T', cur[0][0], [xy(q[1], q[2]) for q in cur])); out.append(('V', xy(p[1], p[2]))); cur = [p]
        else: cur.append(p)
    out.append(('T', cur[0][0], [xy(q[1], q[2]) for q in cur]))
    res = []
    for it in out:
        if it[0] == 'V': res.append(it); continue
        pts = it[2]
        # keep corners only
        cs = [pts[0]]
        for a, b2, c in zip(pts, pts[1:], pts[2:]):
            if (round(b2[0] - a[0], 3), round(b2[1] - a[1], 3)) != (round(c[0] - b2[0], 3), round(c[1] - b2[1], 3)): cs.append(b2)
        cs.append(pts[-1])
        if len(cs) >= 2 and cs[0] != cs[-1]: res.append(('T', it[1], cs))
    return res
