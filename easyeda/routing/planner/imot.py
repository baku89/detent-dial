import json, copy
from plan3 import *
O = Obs(OBSF)
base = build3(dict(S0, usb_dp=122.4, usb_dn=120.5))
base = [x for x in base if x[0] != 'IMOT_SENSE']
G0 = geoms(base)
def ok(items):
    for net, Ls, g, p in geoms(items):
        if O.viol(net, Ls, g, own_extra=False): return False
        for n2, L2, g2, p2 in G0:
            if n2 != net and set(Ls) & set(L2) and g.distance(g2) < .152: return False
    return True
pad = (14.65, -27.45); res = []
for a in range(240, 300, 2):
    S = dict(S0, usb_dp=122.4, usb_dn=120.5, imot=('TSE', float(a)))
    body = [x for x in build(S) if x[0] == 'IMOT_SENSE']
    end = lp('IMOT_SENSE', 'TSE', a)
    for i in range(-12, 13):
        for j in range(-4, 16):
            v = (round(pad[0] + i * .1, 2), round(pad[1] + .45 + j * .1, 2))
            it = body + [('IMOT_SENSE', 'TOP', ('L', end, v)), ('IMOT_SENSE', 'VIA', v), ('IMOT_SENSE', 'BOTTOM', ('L', v, pad))]
            if ok(it[-3:]) and ok(body):
                res.append((round(math.dist(end, v) + math.dist(v, pad), 2), a, v))
res.sort(); print(res[:10])
