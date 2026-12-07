"""G1 lane geometry: chains of circles (center, base radius, s=+1 CCW / -1 CW) joined by tangent lines.
Lane offset d is to the right of travel; lane radius on a circle = r0 + s*d."""
import math
def rightv(a): return (math.sin(a), -math.cos(a))
def tangent(c1, c2, d):
    (x1, y1, r1, s1), (x2, y2, r2, s2) = c1, c2
    R1, R2 = r1 + s1 * d, r2 + s2 * d
    Dx, Dy = x2 - x1, y2 - y1; L = math.hypot(Dx, Dy); beta = math.atan2(Dy, Dx)
    k = s2 * R2 - s1 * R1
    if abs(k) > L + 1e-6: raise ValueError('no tangent')
    a = beta - math.asin(max(-1, min(1, k / L)))
    rv = rightv(a)
    P1 = (x1 + s1 * R1 * rv[0], y1 + s1 * R1 * rv[1]); P2 = (x2 + s2 * R2 * rv[0], y2 + s2 * R2 * rv[1])
    lam = (P2[0] - P1[0]) * math.cos(a) + (P2[1] - P1[1]) * math.sin(a)
    return P1, P2, lam
def ang(c, p): return math.degrees(math.atan2(p[1] - c[1], p[0] - c[0]))
def sweep(a1, a2, s):
    """signed sweep from a1 to a2 going in direction s (deg)"""
    d = (a2 - a1) % 360
    return d if s > 0 else -((a1 - a2) % 360)
def pt(c, R, a): return (c[0] + R * math.cos(math.radians(a)), c[1] + R * math.sin(math.radians(a)))
def chain(circles, d, a_start=None, a_end=None):
    """Lane d through circles; returns list of primitives ('A', cx, cy, R, a1, sweep) / ('L', p1, p2).
    a_start: start angle on first circle; a_end: end angle on last circle."""
    prims = []
    tans = [tangent(circles[i], circles[i + 1], d) for i in range(len(circles) - 1)]
    for i, c in enumerate(circles):
        R = c[2] + c[3] * d
        a_in = a_start if i == 0 else ang(c, tans[i - 1][1])
        a_out = a_end if i == len(circles) - 1 else ang(c, tans[i][0])
        if a_in is not None and a_out is not None:
            sw = sweep(a_in, a_out, c[3])
            if abs(sw) > 1e-6 and abs(abs(sw) - 360) > 1e-6: prims.append(('A', c[0], c[1], R, a_in, sw))
        if i < len(circles) - 1:
            P1, P2, lam = tans[i]
            if lam < -1e-6: raise ValueError(f'negative tangent between {i} and {i+1} for d={d}: {lam:.3f}')
            if lam > 1e-6: prims.append(('L', P1, P2))
    return prims
def prim_pts(p, step=0.25):
    if p[0] == 'L': return [p[1], p[2]]
    _, cx, cy, R, a1, sw = p
    n = max(2, int(abs(math.radians(sw)) * R / step) + 2)
    return [pt((cx, cy), R, a1 + sw * i / (n - 1)) for i in range(n)]
def poly(prims):
    out = []
    for p in prims:
        q = prim_pts(p)
        out += q if not out else q[1:]
    return out
