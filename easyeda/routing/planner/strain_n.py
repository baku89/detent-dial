"""North and east strain lines (2026-12-07).
EXC_P east link: the NE beam's EXC_P end -> via -> TOP straight down x=20.2 (between the motor pads and the LED_D4 /
IMOT_SENSE lines) -> 45 deg into the SE EXC_P via of the south bus. Joins the NE beam to the south EXC_P.
MID_N: from the NE beam's MID_N track on BOTTOM, 45 deg NW under the motor bundle to a via at (5.5, 27), TOP straight
west over the MCU (on the bottom) at y=27, 45 deg down past the NW corner, south on x=-22.3 to a via under the U9 body,
bottom into U9.11. Corners filleted. Output: prims (mm, y-up). Usage: python strain_n.py out.json"""
import json, math, sys
pr = []
def L(n, ly, a, b, w): pr.append(['L', n, ly, [round(a[0], 4), round(a[1], 4)], [round(b[0], 4), round(b[1], 4)], w])
def V(n, p): pr.append(['V', n, [round(p[0], 4), round(p[1], 4)]])
def path(n, ly, pts, r, w):
    """Polyline with fillets of radius r at the inner corners."""
    segs = []; cur = pts[0]
    for i in range(1, len(pts) - 1):
        p0, p, p1 = pts[i - 1], pts[i], pts[i + 1]
        d1 = ((p[0] - p0[0]), (p[1] - p0[1])); l1 = math.hypot(*d1); d1 = (d1[0] / l1, d1[1] / l1)
        d2 = ((p1[0] - p[0]), (p1[1] - p[1])); l2 = math.hypot(*d2); d2 = (d2[0] / l2, d2[1] / l2)
        cr = d1[0] * d2[1] - d1[1] * d2[0]; th = math.acos(max(-1, min(1, d1[0] * d2[0] + d1[1] * d2[1])))
        t = r * math.tan(th / 2)
        a = (p[0] - d1[0] * t, p[1] - d1[1] * t); b = (p[0] + d2[0] * t, p[1] + d2[1] * t)
        L(n, ly, cur, a, w)
        pr.append(['A', n, ly, [round(a[0], 4), round(a[1], 4)], [round(b[0], 4), round(b[1], 4)], round(math.degrees(th) * (1 if cr > 0 else -1), 4), w])
        cur = b
    L(n, ly, cur, pts[-1], w)
# EXC_P east link
WE = 0.25
L('EXC_P', 'BOTTOM', (19.3, 16.48), (19.78, 16.0), WE); L('EXC_P', 'BOTTOM', (19.78, 16.0), (20.2, 16.0), WE)
V('EXC_P', (20.2, 16.0))
path('EXC_P', 'TOP', [(20.2, 16.0), (20.2, -19.55 + 3.72), (16.48, -19.55)], 2.0, WE)
# MID_N
WM = 0.2; y0 = 18.63
path('MID_N', 'BOTTOM', [(15.8, y0), (15.8 - (27.0 - y0), 27.0), (5.5, 27.0)], 1.0, WM)
V('MID_N', (5.5, 27.0))
xw, yb = -22.3, 3.9
yd = 27.0 - (-14.0 - xw)   # 45-deg leg from (-14.0, 27) to x=xw
path('MID_N', 'TOP', [(5.5, 27.0), (-14.0, 27.0), (xw, yd), (xw, yb)], 3.0, WM)
V('MID_N', (xw, yb))
L('MID_N', 'BOTTOM', (xw, yb), (xw, 1.1), WM); L('MID_N', 'BOTTOM', (xw, 1.1), (-21.52, 0.32), WM); L('MID_N', 'BOTTOM', (-21.52, 0.32), (-21.52, -0.46), WM)
json.dump(pr, open(sys.argv[1], 'w')); print(len(pr), 'prims')
