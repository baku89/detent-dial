"""smooth_fixed.py board fixed_prims.json maze_items.json out_prims.json : smooth maze items with fixed prims as obstacles."""
import json, sys
from maze import Board, LAYERS
from smooth import smooth, prim_geom
B = Board(sys.argv[1])
fixed = []
for f in sys.argv[2].split(','):
    for p in json.load(open(f)):
        p = [tuple(x) if isinstance(x, list) else x for x in p]; fixed.append(p)
        n, g, Ls = prim_geom(p)
        for L in Ls: B.cop[L].setdefault(n, []).append(g)
items = json.load(open(sys.argv[3]))
prims, viol = smooth(B, items, rmax=float(sys.argv[5]) if len(sys.argv) > 5 else 2.0)
print('prims', len(prims), 'arcs', sum(p[0] == 'A' for p in prims), 'viol', viol)
json.dump(prims, open(sys.argv[4], 'w'))
