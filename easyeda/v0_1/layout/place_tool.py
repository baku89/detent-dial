"""Manual placement helper (the Copilot auto-placer crashes on this machine).
Coordinates: native EasyEDA frame, mm, y-up, origin = board center. Bottom side transform: mirror local y, then rotate CCW.
Usage: python place_tool.py comps.json  -> place_check.png, place_apply.js"""
import json, math, sys
from shapely.geometry import box, Point, Polygon, LineString
from shapely import affinity
from shapely.ops import unary_union
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from placements import P, SIZE, OFFSET, EXTRA_PADS

H = 33.0; MIL = 0.0254
comps = {c["d"]: c for c in json.load(open(sys.argv[1]))["result"]}

def xf(lx, ly, x, y, r, layer):
    if layer == "B": ly = -ly
    a = math.radians(r); c, s = math.cos(a), math.sin(a)
    return (x + lx * c - ly * s, y + lx * s + ly * c)

def body(d):
    x, y, r, layer = P[d]
    w, h = SIZE[d]; ox, oy = OFFSET.get(d, (0, 0))
    b = box(ox - w / 2, oy - h / 2, ox + w / 2, oy + h / 2)
    if layer == "B": b = affinity.scale(b, 1, -1, origin=(0, 0))
    b = affinity.rotate(b, r, origin=(0, 0))
    return affinity.translate(b, x, y)

def pads(d):
    x, y, r, layer = P[d]
    out = []
    for num, lx, ly, net in comps[d]["pins"]:
        out.append((num, net, xf(lx * MIL, ly * MIL, x, y, r, layer)))
    return out

# keepouts
board = box(-H + 1.5, -H + 1.5, H - 1.5, H - 1.5).buffer(1.5, quad_segs=16)
island = Point(0, 0).buffer(16.5)
bands = []
for deg in (45, 135, 225, 315):
    bands.append(affinity.rotate(box(14.5, -4.0, 28.0, 4.0), deg, origin=(0, 0)))
HOLE_KEEPOUT = 3.5  # M3 corner screws: head (ISO7380 5.7, socket cap 5.5) or nut (6.35 across corners) + margin, both sides
holes = [Point(x, y).buffer(HOLE_KEEPOUT) for x in (-29.5, 29.5) for y in (-29.5, 29.5)]
antenna = box(10.4, 16.6, 17.5, 33)
ISLAND_OK = {"R21", "R23", "R25", "R27", "U8", "C26"}
BAND_OK = {"R20", "R21", "R22", "R23", "R24", "R25", "R26", "R27", "LED1", "LED2", "LED3", "LED4"}  # LEDs sit past the slit tips; resistor clearance is checked as overlap

problems = []
bodies = {d: body(d) for d in P}
inner = board.buffer(-0.3)
for d, b in bodies.items():
    if not inner.contains(b) and d not in ("J1", "SW1"): problems.append(f"{d} outside board/edge")
    if d not in ISLAND_OK and b.intersects(island): problems.append(f"{d} on island/ring")
    if d not in BAND_OK and any(b.intersects(k) for k in bands): problems.append(f"{d} on beam band")
    if any(b.intersects(k) for k in holes): problems.append(f"{d} hits M3 screw keepout")
    if d != "U6" and b.intersects(antenna): problems.append(f"{d} in antenna keepout")
names = list(P)
CL = 0.2
for i, a in enumerate(names):
    for b_ in names[i + 1:]:
        if P[a][3] != P[b_][3]: continue
        if bodies[a].buffer(CL / 2).intersects(bodies[b_].buffer(CL / 2)):
            problems.append(f"overlap {a}-{b_}")
for name, (pts, dia) in EXTRA_PADS.items():
    for (x, y, net) in pts:
        c = (Point(x, y).buffer(dia / 2) if not isinstance(dia, tuple) else box(x - dia[0] / 2, y - dia[1] / 2, x + dia[0] / 2, y + dia[1] / 2)).buffer(0.2)
        for d, b in bodies.items():
            side = "T" if name.endswith("_T") else "B"
            if (P[d][3] == side or name == "MM") and c.intersects(b): problems.append(f"pad {name}/{net} hits {d}")

# ratsnest (per net MST over pads), skip GND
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

fig, ax = plt.subplots(figsize=(11, 11))
def draw(g, **kw):
    x, y = g.exterior.xy; ax.fill(x, y, **kw)
draw(board, fc="#eeeeee", ec="k")
draw(island, fc="#f8f8f8", ec="r", lw=.6)
draw(box(7, -3.5, 10.5, 3.5), fc="white", ec="r")
for k in bands: draw(k, fc="#ffeeee", ec="r", lw=.4)
for k in holes: draw(k, fc="#cccccc", ec="k")
draw(antenna, fc="#e0ffe0", ec="g", lw=.5)
for d, b in bodies.items():
    col = "#9fd09f" if d == "U6" else ("#6a9ee0" if P[d][3] == "T" else "#c8cde6")
    draw(b, fc=col, ec="k", lw=.5, alpha=.9)
    ax.text(b.centroid.x, b.centroid.y, d, ha="center", va="center", fontsize=5.5)
    for num, net, (px, py) in pads(d):
        ax.plot(px, py, ".", ms=2, color="#b05000" if net != "GND" else "#555")
for name, (pts, dia) in EXTRA_PADS.items():
    for (x, y, net) in pts:
        draw(Point(x, y).buffer(dia / 2) if not isinstance(dia, tuple) else box(x - dia[0] / 2, y - dia[1] / 2, x + dia[0] / 2, y + dia[1] / 2), fc="#e0b050", ec="k", lw=.4)
for net, a, b in lines:
    ax.plot([a[0], b[0]], [a[1], b[1]], "-", lw=.35, color="#3060ff" if net not in ("VSYS", "3V3", "VMOT") else "#ff3030")
ax.set_aspect("equal"); ax.set_xlim(-34, 34); ax.set_ylim(-34, 34)
ax.set_title(f"bottom view from top (x-ray). ratsnest {total:.0f} mm, problems {len(problems)}")
fig.savefig("place_check.png", dpi=130, bbox_inches="tight")
print("ratsnest total %.0f mm" % total)
print("\n".join(problems) if problems else "no problems")

# apply js
items = [{"d": d, "x": round(P[d][0] / MIL, 3), "y": round(P[d][1] / MIL, 3), "r": P[d][2], "L": 1 if P[d][3] == "T" else 2} for d in P]
js = f"""const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const items = {json.dumps(items)};
const all = await eda.pcb_PrimitiveComponent.getAll();
const byD = Object.fromEntries(all.map(c => [c.getState_Designator(), c]));
const missing = [];
for (const it of items) {{
  const c = byD[it.d]; if (!c) {{ missing.push(it.d); continue; }}
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), {{ layer: it.L, x: it.x, y: it.y, rotation: it.r }});
}}
return {{ moved: items.length - missing.length, missing }};"""
open("place_apply.js", "w").write(js)
