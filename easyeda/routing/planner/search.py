import json, copy
from plan2 import *
O = Obs('rb3.json', drop_vias=[(-19.43, 25.8)], drop_segs=[((-19.43, 25.8), (-19.43, 29.47))])
S = copy.deepcopy(S0)
def bad_for(S, nets):
    return violations(build(S), O, only=set(nets))
def frange(a, b, s): 
    out = []; x = a
    while (x <= b if s > 0 else x >= b): out.append(round(x, 2)); x += s
    return out
# USB NW vias
found = False
for a in frange(120, 134, .5):
    S['usb_dp'] = a
    for a2 in frange(a + 2.0, 137, .5):
        S['usb_dn'] = a2
        if not bad_for(S, ['USB_DP', 'USB_DN']): found = True; break
    if found: break
print('usb', S['usb_dp'], S['usb_dn'], found)
# IMOT on TSE wrap or at R2
best = None
for circ, rng in (('TSE', frange(200, 300, 1)), ('R2', frange(0, 360, 2))):
    for a in rng:
        S['imot'] = (circ, a)
        try:
            if not bad_for(S, ['IMOT_SENSE']): best = (circ, a); break
        except Exception: pass
    if best: break
print('imot', best); S['imot'] = best or S0['imot']
# east ends: inner first, as close to the destination as possible
pref = {'INL_EN': 356, 'INHC': 353, 'INHB': 350, 'INHA': 347, 'SOC': 343, 'SOB': 340, 'SOA': 337}
lim = 359
for net in ['INL_EN', 'INHC', 'INHB', 'INHA', 'SOC', 'SOB', 'SOA']:
    ok = None
    for a in frange(min(pref[net] + 3, lim), 315, -.5):
        S['east'][net] = a
        try:
            if not bad_for(S, [net]): ok = a; break
        except Exception: pass
    print(net, ok); lim = (ok or lim) - 2.0
json.dump(S, open('S.json', 'w'))
for x in violations(build(S), O): print(x)
