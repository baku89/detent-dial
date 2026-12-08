import json, sys
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as MP, Circle
from shapely.geometry import Polygon, LineString
from obs import pad_geom
fn = sys.argv[1]; out = sys.argv[2]
xl = [float(v) for v in sys.argv[3:7]] if len(sys.argv) > 6 else [-33, 33, -33, 33]
hl = set(sys.argv[7].split(',')) if len(sys.argv) > 7 else set()
b = json.load(open(fn))['board']
fig, ax = plt.subplots(figsize=(16, 16 * (xl[3]-xl[2]) / (xl[1]-xl[0]))); ax.set_aspect('equal')
for c in b['cutouts']: ax.add_patch(MP([(p['x'], -p['y']) for p in c], fc='#999', ec='none'))
for i, k in enumerate(b['keepouts']):
    ax.add_patch(MP([(p['x'], -p['y']) for p in k['polygon']['outer']], fc='none', ec='#f0a', hatch='//', lw=.4))
ax.plot([q['x'] for q in b['outline']], [-q['y'] for q in b['outline']], 'k', lw=.6)
for p in b['pads']:
    g = pad_geom(p); col = '#9bb6e8' if p['layers'] == ['BOTTOM'] else ('#e8a0a0' if p['layers'] == ['TOP'] else '#c9a')
    if g.geom_type == 'Polygon':
        ax.add_patch(MP(list(g.exterior.coords), fc=col, ec='k' if p.get('net') in hl else 'none', lw=1.2, alpha=.8))
        c = g.centroid
        ax.text(c.x, c.y, f"{p.get('component','')}.{p['number']}\n{p.get('net') or ''}", fontsize=3.5, ha='center', va='center', clip_on=True,
                color='r' if p.get('net') in hl else 'k')
cop = b['copper']['fixed']
for t in cop['tracks'] + b['copper']['editable'].get('tracks', []):
    pts = [(q['x'], -q['y']) for q in t['points']]
    ax.plot([q[0] for q in pts], [q[1] for q in pts], color='#d02020' if t['layer'] == 'TOP' else '#2050d0',
            lw=max(.5, t['widthMm'] * 6), alpha=.55, solid_capstyle='round')
    if len(sys.argv) > 8:
        m = pts[len(pts)//2]; ax.text(m[0], m[1], t['net'], fontsize=3, color='k', clip_on=True)
for v in cop['vias'] + b['copper']['editable'].get('vias', []):
    ax.add_patch(Circle((v['at']['x'], -v['at']['y']), v.get('diameterMm', .6)/2, fc='#555', ec='none'))
# ratsnest for highlighted nets: nearest pads chain
for n in hl:
    P = [(p['at']['x'], -p['at']['y']) for p in b['pads'] if p.get('net') == n]
    if len(P) > 1:
        done = [P[0]]; rest = P[1:]
        while rest:
            d, a, c = min((((x[0]-y[0])**2 + (x[1]-y[1])**2), x, y) for x in done for y in rest)
            ax.plot([a[0], c[0]], [a[1], c[1]], 'g:', lw=.8); done.append(c); rest.remove(c)
import os
for fnn in filter(None, os.environ.get('NEW', '').split(',')):
    for it in json.load(open(fnn)):
        if it[1] == 'V': ax.add_patch(Circle(it[2], .305, fc='k', ec='y', lw=1)); continue
        if it[1] == 'A':
            pts = it[2]
        else: pts = it[2]
        ax.plot([q[0] for q in pts], [q[1] for q in pts], color='#ff2000' if it[1] == 'TOP' else '#0030ff', lw=it[3] * 9, solid_capstyle='round', alpha=.9)
for fnn in filter(None, os.environ.get('PRIMS', '').split(',')):
    from smooth import arc_poly
    for p in json.load(open(fnn)):
        if p[0] == 'V': ax.add_patch(Circle(p[2], .305, fc='k', ec='y', lw=1)); continue
        pts = [p[3], p[4]] if p[0] == 'L' else arc_poly(p[3], p[4], p[5])
        w = p[5] if p[0] == 'L' else p[6]
        ax.plot([q[0] for q in pts], [q[1] for q in pts], color=('#ff2000' if p[2] == 'TOP' else '#0030ff') if p[0] == 'L' else ('#ff9000' if p[2] == 'TOP' else '#00b0ff'), lw=w * 9, solid_capstyle='round', alpha=.9)
ax.set_xlim(xl[0], xl[1]); ax.set_ylim(xl[2], xl[3]); ax.grid(alpha=.2)
plt.savefig(out, dpi=int(sys.argv[9]) if len(sys.argv) > 9 else 90, bbox_inches='tight')
