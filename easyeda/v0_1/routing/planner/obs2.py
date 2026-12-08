"""Obstacles for the trunk plan: current board minus pass-2 copper, fence, old USB top/vias, TP pads moved to bottom."""
import json, math
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree
from obs import pad_geom
from geom import prim_pts
MIL = 0.0254
KEEP = {'VSYS', 'VMOT', 'VMOT_RAW', 'MOT_A', 'MOT_B', 'MOT_C', '3V3'}
DROP_3V3 = []   # filled by caller: list of point pairs for 3V3 pieces to be removed
pre = json.load(open('/Users/baku/Dropbox/Works/2026/28_detentdial/easyeda/v0_1/routing/beam_prewire.json'))
preseg = [((i[3]*MIL, i[4]*MIL), (i[5]*MIL, i[6]*MIL)) for i in pre if i[0] == 'L']
previa = [(i[2]*MIL, i[3]*MIL) for i in pre if i[0] == 'V']
def same(pts, segs):
    a, c = pts[0], pts[-1]
    return any((math.dist(a, p) < .03 and math.dist(c, q) < .03) or (math.dist(a, q) < .03 and math.dist(c, p) < .03) for p, q in segs)
class Obs:
    def __init__(self, fn='rb3.json', drop_vias=(), drop_segs=()):
        b = json.load(open(fn))['board']; self.b = b
        self.L = {'TOP': [], 'BOTTOM': []}; self.cuts = []; self.kos = []
        for c in b['cutouts']: self.cuts.append(Polygon([(p['x'], -p['y']) for p in c]).buffer(0))
        for i, k in enumerate(b['keepouts']):
            if 10 <= i <= 14: self.kos.append(Polygon([(p['x'], -p['y']) for p in k['polygon']['outer']]).buffer(0))
        for p in b['pads']:
            g = pad_geom(p); L = p['layers']
            if (p.get('number') or '').startswith('TP_'): L = ['BOTTOM']
            tag = (p.get('component') or '') + '.' + str(p.get('number'))
            for l in L:
                if l in self.L: self.L[l].append((p.get('net') or '', g, tag))
        for t in b['copper']['fixed']['tracks']:
            pts = [(q['x'], -q['y']) for q in t['points']]; n = t['net']
            if n == 'GND' and abs(t['widthMm'] - .5) < 1e-3: continue
            keep = n in KEEP or same(pts, preseg) or (n.startswith('USB') and t['layer'] == 'BOTTOM' and all(y < -23 for x, y in pts))
            if keep and not same(pts, drop_segs):
                self.L[t['layer']].append((n, LineString(pts).buffer(t['widthMm'] / 2, 8), 'trk'))
        for v in b['copper']['fixed']['vias']:
            x, y = v['at']['x'], -v['at']['y']; n = v.get('net')
            if any(math.dist((x, y), q) < .03 for q in drop_vias): continue
            if n in KEEP or any(math.dist((x, y), q) < .03 for q in previa):
                g = Point(x, y).buffer(v.get('diameterMm', .61) / 2, 16)
                self.L['TOP'].append((n, g, 'via')); self.L['BOTTOM'].append((n, g, 'via'))
        self.outline = Polygon([(q['x'], -q['y']) for q in b['outline']]).exterior
        self.extra = {'TOP': [], 'BOTTOM': []}
    def add(self, net, layers, g, tag=''):
        for l in layers: self.extra[l].append((net, g, tag))
    def viol(self, net, layers, g, clr=.152, own_extra=True):
        out = []
        for l in layers:
            for n, og, tag in self.L[l] + (self.extra[l] if own_extra else []):
                if n == net: continue
                d = g.distance(og)
                if d < clr: out.append((l, n, tag, round(d, 3)))
        for cg in self.cuts:
            if g.distance(cg) < .3: out.append(('CUT', round(g.distance(cg), 3)))
        for kg in self.kos:
            if g.distance(kg) < .01: out.append(('KO',))
        if g.distance(self.outline) < .3: out.append(('EDGE',))
        return out
def prim_geom(p, w):
    pts = [tuple(p[1]), tuple(p[2])] if p[0] == 'L' else prim_pts(p, 0.1)
    return LineString(pts).buffer(w / 2, 8)
def via_geom(p): return Point(*p).buffer(0.305, 16)
