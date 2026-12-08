import itertools, math
from shapely.geometry import LineString, Point
from obs2 import Obs
O = Obs('rb5.json')
PINS = {'INHC': (27.1, -3.54), 'INHB': (27.5, -3.54), 'INHA': (27.9, -3.54)}
def stub(p, v):
    y1 = max(p[1] + .25, v[1] - abs(v[0] - p[0]))
    return [p, (p[0], y1), v] if y1 < v[1] - 1e-6 else [p, v]
cand = {}
for net, p in PINS.items():
    out = []
    for i in range(-36, 25):
        for j in range(0, 60):
            v = (round(p[0] + i * .05, 3), round(-3.0 + j * .05, 3))
            vg = Point(v).buffer(.305, 16); sg = LineString(stub(p, v)).buffer(.075, 8)
            if O.viol(net, ['BOTTOM'], vg) or O.viol(net, ['BOTTOM'], sg): continue
            out.append((LineString(stub(p, v)).length, v, vg, sg))
    out.sort(key=lambda t: t[0]); cand[net] = out[:400]; print(net, len(out))
best = []
for a in cand['INHA'][:150]:
    for b in cand['INHB'][:250]:
        if b[2].distance(a[2]) < .152 or b[3].distance(a[2]) < .152 or a[3].distance(b[2]) < .152 or a[3].distance(b[3]) < .152: continue
        for c in cand['INHC'][:300]:
            if any(c[2].distance(x) < .152 for x in (a[2], a[3], b[2], b[3])) or any(c[3].distance(x) < .152 for x in (a[2], a[3], b[2], b[3])): continue
            s = a[0] + b[0] + c[0]
            best.append((round(s,2), a[1], b[1], c[1]))
best.sort()
for x in best[:15]: print(x)
