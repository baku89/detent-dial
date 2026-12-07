"""Board outline and flexure cutouts (mm, origin = board center, +y = north/up in top view).
Writes outline.json (mm) and outline_easyeda.js (execute_js body, mil)."""
import json, math
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from shapely import affinity

H = 33.0          # half size (66 mm square)
R_CORNER = 3.5    # corner radius, concentric with the M3 corner screws at (+-29.5, +-29.5)
CH = 0.0          # no chamfer (user prefers a plain rounded square)
RING_C = 15.5     # ring slit centerline radius (slit r15..16)
SLIT_W = 1.0
ROT = -45.0       # flexure rotation (deg, CCW+). Beams point to the corners
ROT_MOTOR = 0.0   # wire slot + M1.6 motor mount holes (original orientation, slot toward +x / J2)
T = 3.0           # radial slit centerline offset from beam axis (beam width 5)
R_END = 23.29     # radial slit centerline end (slit tip at 23.79)

# outer outline: square with rounded corners, NE corner chamfered
sq = box(-H + R_CORNER, -H + R_CORNER, H - R_CORNER, H - R_CORNER).buffer(R_CORNER, quad_segs=16)
outline = sq

# flexure slits: per quadrant one connected shape
a0 = math.degrees(math.asin(T / RING_C))
slits = []
for q in range(4):
    base = 90 * q
    arc = [(RING_C * math.cos(math.radians(a)), RING_C * math.sin(math.radians(a)))
           for a in [base + a0 + (90 - 2 * a0) * i / 64 for i in range(65)]]
    def radial(angle_deg, side):
        c, s = math.cos(math.radians(angle_deg)), math.sin(math.radians(angle_deg))
        r0 = math.sqrt(RING_C ** 2 - T ** 2)
        return LineString([(r0 * c - side * T * s, r0 * s + side * T * c),
                           (R_END * c - side * T * s, R_END * s + side * T * c)])
    geom = unary_union([LineString(arc), radial(base, +1), radial(base + 90, -1)])
    slits.append(geom.buffer(SLIT_W / 2, quad_segs=12))

# motor wire slot on the island (3.5 x 7 mm, R0.75), centered (8.75, 0)
slot = box(8.75 - 1.75 + 0.75, -3.5 + 0.75, 8.75 + 1.75 - 0.75, 3.5 - 0.75).buffer(0.75, quad_segs=8)
cutouts = [affinity.rotate(g, ROT, origin=(0, 0)) for g in slits] + [affinity.rotate(slot, ROT_MOTOR, origin=(0, 0))]

def ring(p):
    return [(round(x, 4), round(y, 4)) for x, y in list(p.exterior.coords)[:-1]]

data = {"outline": ring(outline), "cutouts": [ring(c) for c in cutouts],
        "holes_m3": [(-29.5, 29.5), (29.5, 29.5), (-29.5, -29.5), (29.5, -29.5)],
        "holes_m16": [tuple(round(v, 3) for v in affinity.rotate(Point(x, y), ROT_MOTOR, origin=(0, 0)).coords[0])
                      for x, y in [(-10.25, 0), (5.125, 8.877), (5.125, -8.877)]],
        "slot_center": tuple(round(v, 3) for v in affinity.rotate(Point(8.75, 0), ROT_MOTOR, origin=(0, 0)).coords[0])}
json.dump(data, open("outline.json", "w"), indent=0)

MIL = 1 / 0.0254
def src(pts):
    flat = []
    for i, (x, y) in enumerate(pts):
        if i == 1: flat.append('L')
        flat += [round(x * MIL, 2), round(y * MIL, 2)]
    flat += [round(pts[0][0] * MIL, 2), round(pts[0][1] * MIL, 2)]
    return flat
js = "const OX = inputs.ox ? Number(inputs.ox) : 0, OY = 0;\n"
js = f"""const shapes = {json.dumps([src(data['outline'])] + [src(c) for c in data['cutouts']])};
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document ' + JSON.stringify(info));
const existing = await eda.pcb_PrimitivePolyline.getAll(undefined, 11);
const ids = [];
for (const s of shapes) {{
  const poly = eda.pcb_MathPolygon.createPolygon(s);
  const p = await eda.pcb_PrimitivePolyline.create('', 11, poly, 5, false);
  ids.push(p ? p.getState_PrimitiveId() : null);
}}
return {{ existingOutlineCount: existing.length, created: ids }};
"""
open("outline_easyeda.js", "w").write(js)
print("outline pts", len(data["outline"]), "cutouts", [len(c) for c in data["cutouts"]])
print("beam width check at r=20:", 2 * (T - SLIT_W / 2))
