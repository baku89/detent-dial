"""plan2 trunk + hand-designed east ends (SO peel to C15-17, INH over U5 to vias north of the top row, INL_EN wrap)."""
import json, math, sys
from plan2 import *
DROP = [((-11.319, -30.033), (-10.119, -28.833)), ((-10.119, -28.833), (-7.119, -28.833)), ((-7.119, -28.833), (-5.919, -30.033))]
def obs(): return Obs(OBSF, drop_segs=DROP)
def full_chain(net, extra, a_end):
    return [(net, 'TOP', p) for p in chain([C[k] for k in FULL] + extra, OFF[net], a_start=None, a_end=a_end)]
def body_full(net, extra, a_end, S):
    return [(net, 'TOP', p) for p in chain([C[k] for k in FULL] + extra, OFF[net], a_start=S['start'][net], a_end=a_end)]
def arc(net, c, R, a1, sw): return (net, 'TOP', ('A', c[0], c[1], R, a1, sw))
def ln(net, p, q, layer='TOP'): return (net, layer, ('L', p, q))
def east(S):
    it = []
    F = (26.9, -15.4, 3.96, -1); rs = .4
    for net, xv, yv, pad in (('SOA', 28.0, -15.35, (28.3, -12.47)), ('SOB', 29.55, -15.0, (29.55, -12.47)), ('SOC', 30.8, -14.7, (30.8, -12.47))):
        it += body_full(net, [F], 90.0, S)
        y = F[1] + F[2] - OFF[net]
        it += [ln(net, (F[0], y), (xv - rs, y)), arc(net, (xv - rs, y - rs), rs, 90.0, -90.0), ln(net, (xv, y - rs), (xv, yv)),
               (net, 'VIA', (xv, yv)), ln(net, (xv, yv), pad, 'BOTTOM')]
    rho = 3.0
    for net, xv, via, pin in (('INHA', 28.1, (28.1, -2.85), (27.9, -3.54)), ('INHB', 27.35, (27.35, -2.7), (27.5, -3.54)),
                              ('INHC', 26.6, (26.6, -3.0), (27.1, -3.54)), ('INL_EN', 25.9, None, None)):
        R = RE + OFF[net]; cx = xv - rho; cy = -math.sqrt((R - rho) ** 2 - cx ** 2); th = math.degrees(math.atan2(cy, cx))
        it += body_full(net, [], th % 360, S) + [arc(net, (cx, cy), rho, th, -th)]
        if via:
            y1 = max(pin[1] + .25, via[1] - abs(via[0] - pin[0]))
            it += [ln(net, (xv, cy), via), (net, 'VIA', via), ln(net, via, (pin[0], y1), 'BOTTOM'), ln(net, (pin[0], y1), pin, 'BOTTOM')]
        else:
            Yt, r2, vx, vy = S.get('inl_y', -1.9), .5, 29.75, -2.75
            it += [ln(net, (xv, cy), (xv, Yt - r2)), arc(net, (xv + r2, Yt - r2), r2, 180.0, -90.0), ln(net, (xv + r2, Yt), (vx - r2, Yt)),
                   arc(net, (vx - r2, Yt - r2), r2, 90.0, -90.0), ln(net, (vx, Yt - r2), (vx, vy)), (net, 'VIA', (vx, vy)),
                   ln(net, (vx, vy), (29.5, -3.3), 'BOTTOM'), ln(net, (29.5, -3.3), (29.5, -3.54), 'BOTTOM'), ln(net, (vx, vy), (30.3, -2.03), 'BOTTOM')]
    return it
def build3(S):
    S = dict(S); S['east'] = {}
    it = build(S)          # trunk, entries, USB, CC, BOOT, IMOT open end
    for net, pin in (('USB_DP', (-9.47, 25.53)), ('USB_DN', (-9.47, 24.68))):
        v = lp(net, 'W', S['usb_' + net[-2:].lower()]); k = (v[0] + pin[1] - v[1], pin[1])
        it += [ln(net, v, k, 'BOTTOM'), ln(net, k, pin, 'BOTTOM')]
    for net, a, circ, pad in (('CC2', S['CC2'], 'S', (-3.2, -24.03)), ('CC1', S['CC1'], 'S', (3.2, -24.03))):
        it.append(ln(net, lp(net, circ, a), pad, 'BOTTOM'))
    bv = lp('BOOT', 'W', S['boot'])
    it += [ln('BOOT', bv, (-12.1, -28.98), 'BOTTOM'), ln('BOOT', (-12.1, -28.98), (-8.97, -28.98), 'BOTTOM'), ln('BOOT', (-8.97, -28.98), (-8.62, -29.4), 'BOTTOM')]
    e = lp('IMOT_SENSE', 'TSE', 270.0); r = .2; v = (e[0] + r, -26.6)
    it += [arc('IMOT_SENSE', (e[0], e[1] - r), r, 90.0, -90.0), ln('IMOT_SENSE', (e[0] + r, e[1] - r), v), ('IMOT_SENSE', 'VIA', v),
           ln('IMOT_SENSE', v, (e[0] + r, -27.45), 'BOTTOM'), ln('IMOT_SENSE', (e[0] + r, -27.45), (14.65, -27.45), 'BOTTOM')]
    a, b = (-11.319, -30.033), (-5.919, -30.033)   # 3V3 hop over SW1 moved to TOP so BOOT can reach SW1.2 on the bottom
    it += [('3V3', 'VIA', a), ('3V3', 'VIA', b), ('3V3', 'TOP', ('L', a, b))]
    return it + east(S)
if __name__ == '__main__':
    O = obs()
    it = build3(dict(S0, usb_dp=122.4, usb_dn=120.5, imot=('TSE', 270.0)))
    for x in violations(it, O): print(x)
    json.dump(it, open('plan3.json', 'w'))
