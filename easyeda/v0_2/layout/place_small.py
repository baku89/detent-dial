"""v0.2 small board: placement table and checker (mm, native EasyEDA frame, y-up, origin = board center, x-ray view from the top).
Bottom side transform: mirror local y, then rotate CCW.
Usage: python3 place_small.py  -> place_small.png, place_small_apply.js, place_small.json"""
import json, math, os, sys
from shapely.geometry import box, Point
from shapely import affinity
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
H = 27.0            # half size (54 mm square)
HOLE = H - 3.5      # M3 corner screws, concentric with the R3.5 corners
MIL = 0.0254
comps = json.load(open(os.path.join(HERE, "comps_local.json")))

C0402 = (1.848, 1.048); R0402 = (1.939, 1.048); C0805 = (2.78, 1.42); C1206 = (3.927, 1.858)
SIZE = {
 **{c: C0402 for c in "C2 C3 C5 C6 C7 C8 C11 C14 C15 C16 C17 C18 C20 C21 C22 C26 C28 C29 C30 C33 C34 C35 C36 C38 C40 C41 C42 C43 C44 C45 C46".split()},
 **{r: R0402 for r in "R1 R2 R3 R4 R5 R7 R9 R10 R11 R12 R13 R14 R16 R17".split()},
 **{r: (7.923, 3.964) for r in "R20 R21 R22 R23 R24 R25 R26 R27".split()},
 **{c: C0805 for c in "C1 C4 C12 C13 C27".split()},
 **{c: C1206 for c in "C9 C10 C19".split()},
 "U8": (5.75, 7.971), "U9": (5.75, 7.971), "LED1": (6.4, 3.0),
 "D1": (4.978, 2.005), "D2": (4.978, 2.005), "FB1": (2.848, 1.372), "J1": (10.358, 8.472),
 "R6": (4.673, 2.209), "SW1": (5.658, 4.094), "U1": (3.358, 3.878), "U2": (3.418, 4.213),
 "U3": (4.308, 3.328), "U4": (3.327, 3.981), "U5": (4.119, 3.908), "U6": (7.9, 7.9), "U7": (4.014, 3.028),
 "X1": (3.5, 2.8), "J2": (10.6, 5.0),
}
# footprint models for the new parts (verified against the library after import)
def qfn56():
    pins = []
    for i in range(14):
        t = 2.6 - 0.4 * i
        pins.append([str(1 + i), -3.45, t, ""])        # left, top -> bottom
        pins.append([str(15 + i), -t, -3.45, ""])      # bottom, left -> right
        pins.append([str(29 + i), 3.45, -t, ""])       # right, bottom -> top
        pins.append([str(43 + i), t, 3.45, ""])        # top, right -> left
    pins.append(["57", 0, 0, "GND"])
    return pins
comps["U6"] = {"pins": qfn56()}
comps["X1"] = {"pins": [["1", -1.1, -0.8, "XTAL_P"], ["2", 1.1, -0.8, "GND"], ["3", 1.1, 0.8, "XTAL_N"], ["4", -1.1, 0.8, "GND"]]}
for d, (a, b) in {"C42": ("3V3", "GND"), "C43": ("3V3", "GND"), "C44": ("VDD_SPI", "GND"), "C45": ("XTAL_P", "GND"), "C46": ("XTAL_N", "GND")}.items():
    comps[d] = {"pins": [["1", -0.42, 0, a], ["2", 0.42, 0, b]]}

# ESP32-S3FN8 pin -> net (see docs in HANDOFF.md)
U6_NETS = {
 2: "3V3", 3: "3V3", 4: "EN", 5: "BOOT",
 9: "CC2_SENSE", 10: "CC1_SENSE", 11: "IMOT_SENSE", 12: "SOC", 13: "SOB", 14: "SOA",   # GPIO4..9 (ADC1)
 15: "MOT_FAULT", 16: "MOT_EN", 17: "INL_EN", 18: "INHA", 19: "INHB", 20: "3V3", 21: "INHC",
 25: "USB_DN", 26: "USB_DP", 29: "VDD_SPI",
 38: "ADC_DRDY1", 39: "ADC_MISO", 40: "ADC_MOSI", 41: "ADC_SCLK", 42: "ADC_CS1",   # GPIO33..37
 6: "GPIO1", 7: "GPIO2", 27: "GPIO21", 36: "GPIO48", 37: "LED_DATA", 43: "ENC_CS", 44: "ENC_SCK", 45: "ENC_MOSI", 46: "3V3", 47: "ENC_MISO", 48: "ENC_CAL_EN",
 49: "UART_TX", 50: "UART_RX", 53: "XTAL_N", 54: "XTAL_P", 55: "3V3", 56: "3V3", 57: "GND",
}
for p in comps["U6"]["pins"]:
    p[3] = U6_NETS.get(int(p[0]), "")

P = {}
def keep(d):
    c = comps[d]; P[d] = (c["x"], c["y"], c["r"], "T" if c["L"] == 1 else "B")
# island and beams: unchanged
for d in "R20 R21 R22 R23 R24 R25 R26 R27 U8 C26 LED1 C22".split(): keep(d)

exec(open(os.path.join(HERE, "place_small_table.py")).read())

EXTRA_PADS = {
  "MOTPAD": ([(-18.0, 1.4, "MOT_A"), (-18.0, 0.0, "MOT_B"), (-18.0, -1.4, "MOT_C")], (3.0, 1.0)),
  "MM": ([(10.25, 0, ""), (-5.125, -8.877, ""), (-5.125, 8.877, "")], 3.0),
  "DBG": (DBG, 1.5),
  "GPIO": (GPIO, 1.7),
}

def xf(lx, ly, x, y, r, layer):
    if layer == "B": ly = -ly
    a = math.radians(r); c, s = math.cos(a), math.sin(a)
    return (x + lx * c - ly * s, y + lx * s + ly * c)

def body(d):
    x, y, r, layer = P[d]
    w, h = SIZE[d]
    b = box(-w / 2, -h / 2, w / 2, h / 2)
    if layer == "B": b = affinity.scale(b, 1, -1, origin=(0, 0))
    return affinity.translate(affinity.rotate(b, r, origin=(0, 0)), x, y)

def pads(d):
    x, y, r, layer = P[d]
    return [(num, net, xf(lx, ly, x, y, r, layer)) for num, lx, ly, net in comps[d]["pins"]]

board = box(-H + 3.5, -H + 3.5, H - 3.5, H - 3.5).buffer(3.5, quad_segs=16)
island = Point(0, 0).buffer(16.5)
bands = [affinity.rotate(box(14.5, -3.7, 24.5, 3.7), deg, origin=(0, 0)) for deg in (45, 135, 225, 315)]  # beam + radial slits (tips at r 24.3)
holes = [Point(x, y).buffer(3.5) for x in (-HOLE, HOLE) for y in (-HOLE, HOLE)]
ISLAND_OK = {"R21", "R23", "R25", "R27", "U8", "C26", "LED1", "C22"}
BAND_OK = {"R20", "R21", "R22", "R23", "R24", "R25", "R26", "R27"}

if __name__ == "__main__":
    problems = []
    missing = [d for d in comps if d not in P]
    if missing: problems.append("not placed: " + " ".join(sorted(missing)))
    bodies = {d: body(d) for d in P}
    inner = board.buffer(-0.3)
    for d, b in bodies.items():
        if not inner.contains(b) and d not in ("J1", "SW1"): problems.append(f"{d} outside board/edge")
        if d not in ISLAND_OK and b.intersects(island): problems.append(f"{d} on island/ring")
        if d not in BAND_OK and any(b.intersects(k) for k in bands): problems.append(f"{d} on beam band")
        if any(b.intersects(k) for k in holes): problems.append(f"{d} hits M3 screw keepout")
    names = list(P)
    for i, a in enumerate(names):
        for b_ in names[i + 1:]:
            if P[a][3] != P[b_][3]: continue
            if bodies[a].buffer(0.1).intersects(bodies[b_].buffer(0.1)): problems.append(f"overlap {a}-{b_}")
    for name, (pts, dia) in EXTRA_PADS.items():
        for (x, y, net) in pts:
            c = (Point(x, y).buffer(dia / 2) if not isinstance(dia, tuple) else box(x - dia[0] / 2, y - dia[1] / 2, x + dia[0] / 2, y + dia[1] / 2)).buffer(0.2)
            for d, b in bodies.items():
                if c.intersects(b) and (P[d][3] == "B" or name in ("MM", "GPIO")) and not (name == "MOTPAD" and d == "J2"): problems.append(f"pad {name}/{net} hits {d}")
    nets = {}
    for d in P:
        for num, net, (px, py) in pads(d):
            if net: nets.setdefault(net, []).append((px, py, d))
    for name, (pts, dia) in EXTRA_PADS.items():
        for (x, y, net) in pts:
            if net: nets.setdefault(net, []).append((x, y, name))
    total = 0; lines = []
    for net, pts in nets.items():
        if net == "GND" or len(pts) < 2: continue
        used = [pts[0]]; rest = pts[1:]
        while rest:
            best = min(((math.dist(u[:2], r[:2]), u, r) for u in used for r in rest), key=lambda t: t[0])
            lines.append((net, best[1][:2], best[2][:2])); total += best[0]
            used.append(best[2]); rest.remove(best[2])
    fig, ax = plt.subplots(figsize=(13, 13))
    def draw(g, **kw):
        x, y = g.exterior.xy; ax.fill(x, y, **kw)
    draw(board, fc="#eeeeee", ec="k"); draw(island, fc="#f8f8f8", ec="r", lw=.6)
    draw(box(-10.5, -3.5, -7, 3.5), fc="white", ec="r")
    for k in bands: draw(k, fc="#ffeeee", ec="r", lw=.4)
    for k in holes: draw(k, fc="#cccccc", ec="k")
    for d, b in bodies.items():
        col = "#9fd09f" if d == "U6" else ("#6a9ee0" if P[d][3] == "T" else "#c8cde6")
        draw(b, fc=col, ec="k", lw=.5, alpha=.9)
        ax.text(b.centroid.x, b.centroid.y, d, ha="center", va="center", fontsize=6)
        for num, net, (px, py) in pads(d):
            ax.plot(px, py, ".", ms=2.5, color="#b05000" if net != "GND" else "#555")
    for name, (pts, dia) in EXTRA_PADS.items():
        for (x, y, net) in pts:
            draw(Point(x, y).buffer(dia / 2) if not isinstance(dia, tuple) else box(x - dia[0] / 2, y - dia[1] / 2, x + dia[0] / 2, y + dia[1] / 2), fc="#e0b050", ec="k", lw=.4)
    PWR = ("VSYS", "3V3", "VMOT", "VMOT_RAW", "EXC_P")
    for net, a, b in lines:
        ax.plot([a[0], b[0]], [a[1], b[1]], "-", lw=.4, color="#ff3030" if net in PWR else "#3060ff")
    ax.set_aspect("equal"); ax.set_xlim(-H - 1, H + 1); ax.set_ylim(-H - 1, H + 1)
    ax.set_title(f"{2*H:.0f} mm square, x-ray from top. ratsnest {total:.0f} mm, problems {len(problems)}")
    fig.savefig(os.path.join(HERE, "place_small.png"), dpi=110, bbox_inches="tight")
    print("ratsnest total %.0f mm" % total)
    print("\n".join(problems) if problems else "no problems")
    json.dump({"H": H, "HOLE": HOLE, "P": P, "DBG": DBG, "GPIO": GPIO, "U6_NETS": U6_NETS}, open(os.path.join(HERE, "place_small.json"), "w"), indent=0)
