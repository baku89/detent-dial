import json, sys
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as MP, Circle
from obs2 import Obs
import os; OBSF = os.environ.get('OBS', 'rb5.json')
from geom import prim_pts
O = Obs(OBSF)
it = json.load(open(os.environ.get('PLAN', 'plan.json'))); LBL = len(sys.argv) > 5
fig, ax = plt.subplots(figsize=(14, 14)); ax.set_aspect('equal')
for c in O.cuts: ax.add_patch(MP(list(c.exterior.coords), fc='#bbb', ec='none'))
for k in O.kos: ax.add_patch(MP(list(k.exterior.coords), fc='none', ec='#f0a', hatch='//', lw=.4))
ax.plot(*O.outline.xy, 'k', lw=.6)
for L, col in (('BOTTOM', '#9bb6e8'), ('TOP', '#e8a0a0')):
    for n, g, tag in O.L[L]:
        if g.geom_type == 'Polygon': ax.add_patch(MP(list(g.exterior.coords), fc=col, ec='none', alpha=.6))
        if tag not in ('trk', 'via') and L == 'BOTTOM' and LBL: c = g.centroid; ax.text(c.x, c.y, f'{tag}\n{n}', fontsize=4, ha='center', va='center', clip_on=True)
for net, layer, p in it:
    if layer == 'VIA': ax.add_patch(Circle(p, .305, fc='k')); continue
    pts = [p[1], p[2]] if p[0] == 'L' else prim_pts(p, .1)
    ax.plot([q[0] for q in pts], [q[1] for q in pts], color='#d02020' if layer == 'TOP' else '#2040d0', lw=1.1)
xl = [float(v) for v in sys.argv[2:6]] if len(sys.argv) > 5 else [-33, 33, -33, 33]
ax.set_xlim(xl[0], xl[1]); ax.set_ylim(xl[2], xl[3]); ax.grid(alpha=.2)
plt.savefig(sys.argv[1], dpi=75, bbox_inches='tight')
