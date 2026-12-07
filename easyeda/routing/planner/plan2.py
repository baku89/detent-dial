import json, math, sys
from geom import *
from obs2 import Obs, prim_geom, via_geom
import os; OBSF = os.environ.get('OBS', 'rb5.json')
TN = (-14.452, 18.761); TSW = (-14.452, -18.761); TSE = (14.452, -18.761); RT = math.hypot(*TSW)
RW, RS = 26.9, 19.5
rho = RW - RT; RE = RT + rho
RR, PHI = 5.8, 255.0
OFF = {'USB_DN': 0, 'USB_DP': .56, 'INL_EN': 1.12, 'INHC': 1.46, 'INHB': 1.80, 'INHA': 2.14,
       'SOC': 2.48, 'SOB': 2.82, 'SOA': 3.16, 'IMOT_SENSE': 3.50, 'CC2': 4.06, 'CC1': 4.62, 'BOOT': 4.96}
def P(r, a): return (r * math.cos(math.radians(a)), r * math.sin(math.radians(a)))
CR1 = P(RS + RR, PHI); CR2 = P(RS + RR, 540 - PHI)
C = {'W': (0, 0, RW, 1), 'TSW': (*TSW, rho, 1), 'R1': (*CR1, RR, -1), 'S': (0, 0, RS, 1),
     'R2': (*CR2, RR, -1), 'TSE': (*TSE, rho, 1), 'E': (0, 0, RE, 1)}
FULL = ['W', 'TSW', 'R1', 'S', 'R2', 'TSE', 'E']
def width(net, layer='TOP'):
    if layer == 'BOTTOM' and net in ('INHA', 'INHB', 'INHC', 'INL_EN'): return 0.15
    if net == '3V3': return 0.3
    return 0.2 if net.startswith('USB') else 0.18
PINX = {'INL_EN': -8.4, 'INHC': -7.55, 'INHB': -6.7, 'INHA': -5.85, 'SOC': -5.0, 'SOB': -4.15, 'SOA': -3.3,
        'IMOT_SENSE': -2.45, 'CC2': -0.75, 'CC1': 0.1, 'BOOT': 0.95}
VY = 18.75; FIL = 1.0
def entry(net):
    d = OFF[net]; R = RW + d; v = (PINX[net], VY)
    t = (-math.sqrt(.5), math.sqrt(.5)); lf = (-t[1], t[0])
    q0 = (v[0] + FIL * lf[0], v[1] + FIL * lf[1])
    bq = 2 * (q0[0] * t[0] + q0[1] * t[1]); cq = q0[0] ** 2 + q0[1] ** 2 - (R - FIL) ** 2
    s = (-bq + math.sqrt(bq * bq - 4 * cq)) / 2
    X = (q0[0] + s * t[0], q0[1] + s * t[1]); T1 = (v[0] + s * t[0], v[1] + s * t[1])
    aX = math.degrees(math.atan2(X[1], X[0])); a_from = math.degrees(math.atan2(T1[1] - X[1], T1[0] - X[0]))
    return v, [('L', v, T1), ('A', X[0], X[1], FIL, a_from, sweep(a_from, aX, 1))], aX
def lp(net, circ, a):
    c = C[circ]; return pt(c, c[2] + c[3] * OFF[net], a)
# ------------------------------------------------------------------ build
def build(S):
    """S: dict of parameters -> list of (net, layer, prim)"""
    it = []
    for net in PINX:
        v, pr, a0 = entry(net); S.setdefault('start', {})[net] = a0
        it += [(net, 'VIA', v), (net, 'BOTTOM', ('L', (PINX[net], 17.7), v))] + [(net, 'TOP', p) for p in pr]
    st = S['start']
    st['USB_DP'] = S['usb_dp']; st['USB_DN'] = S['usb_dn']
    it += [('USB_DP', 'VIA', lp('USB_DP', 'W', S['usb_dp'])), ('USB_DN', 'VIA', lp('USB_DN', 'W', S['usb_dn']))]
    def body(net, upto, a1):
        return [(net, 'TOP', p) for p in chain([C[k] for k in FULL[:FULL.index(upto) + 1]], OFF[net], a_start=st[net], a_end=a1)]
    it += body('BOOT', 'W', S['boot']) + [('BOOT', 'VIA', lp('BOOT', 'W', S['boot']))]
    for net, a, pad in (('USB_DP', S['dp_s'], (-0.95, -21.45)), ('USB_DN', S['dn_s'], (0.95, -21.45))):
        q = lp(net, 'S', a); it += body(net, 'S', a) + [(net, 'VIA', q), (net, 'BOTTOM', ('L', q, pad))]
    for net in ('CC2', 'CC1'):
        it += body(net, 'S', S[net]) + [(net, 'VIA', lp(net, 'S', S[net]))]
    circ, a = S['imot']
    it += body('IMOT_SENSE', circ, a)            # open end: the autorouter drops the via to U4
    for net, a in S['east'].items():
        it += body(net, 'E', a)                  # open ends, outer lanes stop first
    return it
def geoms(it):
    out = []
    for net, layer, p in it:
        if layer == 'VIA': out.append((net, ['TOP', 'BOTTOM'], via_geom(p), p))
        else: out.append((net, [layer], prim_geom(p, width(net, layer)), p))
    return out
def violations(it, O, only=None, self_check=True):
    G = geoms(it); bad = []
    for i, (net, Ls, g, p) in enumerate(G):
        if only and net not in only: continue
        v = O.viol(net, Ls, g, own_extra=False)
        if self_check:
            for j, (n2, L2, g2, p2) in enumerate(G):
                if n2 == net or not set(Ls) & set(L2): continue
                d = g.distance(g2)
                if d < .152: v.append(('PLAN', n2, round(d, 3)))
        if v: bad.append((net, p if isinstance(p, tuple) and len(p) == 2 and not isinstance(p[0], str) else p[0], v[:4]))
    return bad
S0 = dict(usb_dp=121.5, usb_dn=126.5, boot=247.0, dp_s=265.0, dn_s=274.5, CC2=259.0, CC1=280.0, imot=('TSE', 265.0),
          east={'SOA': 330.0, 'SOB': 333.0, 'SOC': 336.0, 'INHA': 340.0, 'INHB': 343.0, 'INHC': 346.0, 'INL_EN': 349.0})
if __name__ == '__main__':
    O = Obs(OBSF)
    S = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else S0
    if isinstance(S.get('imot'), list): S['imot'] = tuple(S['imot'])
    it = build(S)
    for x in violations(it, O): print(x)
    json.dump(it, open('plan.json', 'w'))
