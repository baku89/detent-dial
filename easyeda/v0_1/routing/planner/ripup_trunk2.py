import json, math
b = json.load(open('rb11.json'))['board']
pre = json.load(open('/Users/baku/Dropbox/Works/2026/28_detentdial/easyeda/v0_1/routing/beam_prewire.json'))
MIL = .0254
preseg = [((i[3]*MIL, i[4]*MIL), (i[5]*MIL, i[6]*MIL)) for i in pre if i[0] == 'L']
RIP = set("SOA SOB SOC INHA INHB INHC INL_EN IMOT_SENSE USB_DP USB_DN CC1 CC2 BOOT".split())
KEEP = [(23.5, 33, -14, -1), (-2.5, 4, -33, -20)]   # U5-local, J1/U1-local bottom fanouts
def ispre(pts):
    a, c = pts[0], pts[-1]
    return any((math.dist(a, p) < .03 and math.dist(c, q) < .03) or (math.dist(a, q) < .03 and math.dist(c, p) < .03) for p, q in preseg)
def inkeep(pts): return any(all(x0 <= x <= x1 and y0 <= y <= y1 for x, y in pts) for x0, x1, y0, y1 in KEEP)
tr, vi = [], []
for t in b['copper']['fixed']['tracks'] + b['copper']['editable'].get('tracks', []):
    pts = [(q['x'], -q['y']) for q in t['points']]
    if t['net'] in RIP and not ispre(pts) and not (t['layer'] == 'BOTTOM' and inkeep(pts)): tr.append(t['id'])
for v in b['copper']['fixed']['vias'] + b['copper']['editable'].get('vias', []):
    if v.get('net') in RIP: vi.append(v['id'])
print(len(tr), len(vi))
json.dump({'lines': tr, 'arcs': tr, 'vias': vi}, open('/Users/baku/Dropbox/Works/2026/28_detentdial/easyeda/v0_1/routing/ripup_trunk2.json', 'w'))
# simulate: write rb11r.json without them
for g in ('fixed', 'editable'):
    c = b['copper'][g]
    c['tracks'] = [t for t in c.get('tracks', []) if t['id'] not in set(tr)]
    c['vias'] = [v for v in c.get('vias', []) if v['id'] not in set(vi)]
json.dump({'board': b}, open('rb11r.json', 'w'))
