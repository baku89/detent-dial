"""Obstacle geometry per layer from a routing-board export (EasyEDA y-up), and clearance checks for candidate tracks."""
import json, math
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from shapely import affinity

def load(fn):
    d = json.load(open(fn)); return d.get('board', d)

def pad_geom(p):
    x, y = p['at']['x'], -p['at']['y']; s = p['shape']; k = s['kind']
    rot = (p.get('rotationDeg') or 0)
    if k == 'circle':
        return Point(x, y).buffer(s.get('diameterMm', 0.6) / 2, 16)
    if k == 'polygon':
        pts = s.get('points') or s.get('polygon', {}).get('outer')
        if pts: return Polygon([(q['x'], -q['y']) for q in pts]).buffer(0)
    w, h = s.get('widthMm', .5), s.get('heightMm', .5)
    if k in ('oval', 'obround'):
        g = LineString([(-(w - h) / 2, 0), ((w - h) / 2, 0)]).buffer(h / 2) if w >= h else LineString([(0, -(h - w) / 2), (0, (h - w) / 2)]).buffer(w / 2)
    else:
        g = box(-w / 2, -h / 2, w / 2, h / 2)
    g = affinity.rotate(g, -rot, origin=(0, 0))   # export frame is y-down: flip rotation
    return affinity.translate(g, x, y)

def obstacles(b, exclude_nets=()):
    """{layer: [(net, geom)]} with geom = copper shape; cutouts listed under 'CUT'."""
    out = {'TOP': [], 'BOTTOM': [], 'CUT': []}
    for c in b['cutouts']: out['CUT'].append(('', Polygon([(p['x'], -p['y']) for p in c]).buffer(0)))
    for p in b['pads']:
        if p.get('net') in exclude_nets: continue
        g = pad_geom(p)
        for L in p['layers']:
            if L in out: out[L].append((p.get('net') or '', g))
        if p.get('hole'): out['TOP'].append((p.get('net') or '', g)); out['BOTTOM'].append((p.get('net') or '', g))
    for grp in ('fixed', 'editable'):
        for t in b['copper'][grp].get('tracks', []):
            if t['net'] in exclude_nets: continue
            g = LineString([(q['x'], -q['y']) for q in t['points']]).buffer(t['widthMm'] / 2, 8)
            if t['layer'] in out: out[t['layer']].append((t['net'], g))
        for v in b['copper'][grp].get('vias', []):
            if v.get('net') in exclude_nets: continue
            g = Point(v['at']['x'], -v['at']['y']).buffer(v.get('diameterMm', .6) / 2, 12)
            out['TOP'].append((v.get('net'), g)); out['BOTTOM'].append((v.get('net'), g))
    return out

def arc_pts(r, a1, a2, step=0.5):
    n = max(2, int(abs(a2 - a1) / step) + 1)
    return [(r * math.cos(math.radians(a1 + (a2 - a1) * i / (n - 1))), r * math.sin(math.radians(a1 + (a2 - a1) * i / (n - 1)))) for i in range(n)]

def check(obs, layer, pts, w, net, clr=0.16, cut_clr=0.32):
    """Return list of (net, distance) violations for a polyline."""
    ls = LineString(pts); bad = []
    for n, g in obs[layer]:
        if n == net: continue
        dd = ls.distance(g) - w / 2
        if dd < clr: bad.append((n, round(dd, 3), [round(v, 2) for v in g.centroid.coords[0]]))
    for n, g in obs['CUT']:
        dd = ls.distance(g) - w / 2
        if dd < cut_clr: bad.append(('CUT', round(dd, 3), [round(v, 2) for v in g.centroid.coords[0]]))
    return bad
