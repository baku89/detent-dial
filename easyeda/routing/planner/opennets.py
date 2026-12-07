import json, sys
from maze import Board
from route_open import groups
B = Board(sys.argv[1])
nets = sorted({p.get('net') for p in B.b['pads'] if p.get('net')})
for n in nets:
    if n == 'GND': continue
    gs = groups(B, n)
    if len(gs) > 1:
        pads = [f"{c}" for c, nn, Ls, g in B.pads if nn == n]
        print(n, len(gs), ' '.join(pads))
