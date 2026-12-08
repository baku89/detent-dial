"""South strain bus (2026-12-07): MID_E and EXC_P along the south of the slit ring on TOP, concentric 90-deg turn at the
SW beam root where MID_S (and the SW beam's EXC_P) join, then north along the west to the ADCs.
Order at the SW corner, inside to outside: MID_S (R0), EXC_P (R0+P), MID_E (R0+2P), centre C=(CX, CY).
U9 pins 9/10 are reached through vias under the U9 body, the filter caps (C35 MID_S, C34 MID_E) through vias next to
them, U10.11 through a via under the U10 body. Output: prims (mm, y-up) for prims_apply.js.
Usage: python strain_s.py out.json"""
import json, math, sys
P = 0.6; R0 = 3.0
CX = -16.55; CY = -15.95          # south lines y = CY - R, west lines x = CX - R
WM, WE = 0.2, 0.25                # MID_*, EXC_P widths
R = {'MID_S': R0, 'EXC_P': R0 + P, 'MID_E': R0 + 2 * P}
W = {'MID_S': WM, 'EXC_P': WE, 'MID_E': WM}
def on_arc(r, deg): return (round(CX + r * math.cos(math.radians(deg)), 4), round(CY + r * math.sin(math.radians(deg)), 4))
pr = []
L = lambda n, ly, a, b: pr.append(['L', n, ly, list(a), list(b), W[n]])
A = lambda n, a, b, sw: pr.append(['A', n, 'TOP', list(a), list(b), sw, W[n]])
V = lambda n, p: pr.append(['V', n, list(p)])
# --- SE end. EXC_P: down from the beam's EXC_P end to a via on the inner line. MID_E: bottom from the R22.2 pad, under
# the EXC_P via, to a via on the outer line (the LED_D4 track on TOP leaves no room for a via east of the EXC_P via).
ye, ym = CY - R['EXC_P'], CY - R['MID_E']
L('EXC_P', 'BOTTOM', (16.48, -19.3), (16.48, ye)); V('EXC_P', (16.48, ye))
L('MID_E', 'BOTTOM', (17.8, -20.0), (17.65, ym)); L('MID_E', 'BOTTOM', (17.65, ym), (15.6, ym)); V('MID_E', (15.6, ym))
L('EXC_P', 'TOP', (16.48, ye), (CX, ye)); L('MID_E', 'TOP', (15.6, ym), (CX, ym))
# --- SW corner: concentric quarter turns
for n in ('EXC_P', 'MID_E'):
    A(n, (CX, CY - R[n]), (CX - R[n], CY), -90)
# MID_S starts at a via beside the R24.2 pad (on its own arc), bottom stub into the pad
vs = on_arc(R['MID_S'], 255); V('MID_S', vs); L('MID_S', 'BOTTOM', vs, (-17.82, -19.33))
A('MID_S', vs, (CX - R['MID_S'], CY), -75)
# SW beam EXC_P end (-19.3, -16.48): bottom stub under the MID_S arc to a via on the EXC_P arc
th = math.degrees(math.atan2(-16.64 - CY, -math.sqrt(R['EXC_P'] ** 2 - (-16.64 - CY) ** 2)))
ve = on_arc(R['EXC_P'], th); V('EXC_P', ve); L('EXC_P', 'BOTTOM', (-19.3, -16.48), ve)
# --- west lines
xs, xe, xm = (CX - R[n] for n in ('MID_S', 'EXC_P', 'MID_E'))
# MID_S: north to y=1.8, T: east to the via beside C35.1, west to the via above U9.10
L('MID_S', 'TOP', (xs, CY), (xs, 1.8))
L('MID_S', 'TOP', (xs, 1.8), (-18.4, 1.8)); V('MID_S', (-18.4, 1.8)); L('MID_S', 'BOTTOM', (-18.4, 1.8), (-18.4, 2.58))
L('MID_S', 'TOP', (xs, 1.8), (-20.87, 1.8)); V('MID_S', (-20.87, 1.8)); L('MID_S', 'BOTTOM', (-20.87, 1.8), (-20.87, -0.46))
# EXC_P: north to a via under the U9 body, bottom into U9.9
L('EXC_P', 'TOP', (xe, CY), (xe, 1.0)); V('EXC_P', (xe, 1.0))
L('EXC_P', 'BOTTOM', (xe, 1.0), (-20.23, 0.6)); L('EXC_P', 'BOTTOM', (-20.23, 0.6), (-20.23, -0.46))
# MID_E: north, turn west (R 1.0) at y=-8.3, via under the U10 body into U10.11, on to the via beside C34.1
yt, rf = -8.3, 1.0
L('MID_E', 'TOP', (xm, CY), (xm, yt - rf)); A('MID_E', (xm, yt - rf), (xm - rf, yt), 90)
L('MID_E', 'TOP', (xm - rf, yt), (-23.47, yt)); V('MID_E', (-23.47, yt)); L('MID_E', 'BOTTOM', (-23.47, yt), (-23.47, -6.73))
L('MID_E', 'TOP', (-23.47, yt), (-27.3, yt)); V('MID_E', (-27.3, yt)); L('MID_E', 'BOTTOM', (-27.3, yt), (-26.5, -8.02))
json.dump(pr, open(sys.argv[1], 'w'))
print(len(pr), 'prims')
