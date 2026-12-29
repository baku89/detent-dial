// Polarity marks on the silkscreen (2026-12-09). JLCPCB judges part orientation from the silkscreen; with none, six parts of the
// v0.1 order came out 180 degrees off in their placement picture. The marks sit under the part bodies, so the assembled board stays clean:
//   ICs: a 0.4 mm dot next to pin 1, inside the pad rows. Where that does not fit (small QFN), just outside the pin 1 corner.
//   Diodes: a bar between the pads on the cathode (pad 1) side.
// Positions are computed from the pads, so run this again after moving parts: it deletes every polyline on the silk layers (3, 4) first.
// Also hides any designator that became visible again (moving a component can bring it back).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = 0.2, CLR = 0.2, STEP = 0.05, out = { marks: [], skipped: [], hidden: [] };
const SKIP = /^(J|X|LED|SW)\d/;            // connectors, crystal, and the LED that sits in a cutout
const comps = await eda.pcb_PrimitiveComponent.getAll();
const byId = {};
for (const c of comps) byId[c.getState_PrimitiveId()] = c.getState_Designator();
for (const a of await eda.pcb_PrimitiveAttribute.getAll()) {
  if (a.getState_ValueVisible() || a.getState_KeyVisible()) { await eda.pcb_PrimitiveAttribute.modify(a.getState_PrimitiveId(), { valueVisible: false, keyVisible: false }); out.hidden.push(byId[a.getState_ParentPrimitiveId()]); }
}
const old = (await eda.pcb_PrimitivePolyline.getAll()).filter(a => [3, 4].includes(a.getState_Layer()));
if (old.length) await eda.pcb_PrimitivePolyline.delete(old.map(a => a.getState_PrimitiveId()));
out.removed = old.length;

const box = p => {                          // pad as an axis-aligned box in mm
  const s = p.getState_Pad();
  if (s[0] === 'POLYGON') {                 // polygon pads (USB connector) carry absolute outlines in mil
    const v = s[1].filter(t => typeof t === 'number'), xs = v.filter((t, i) => i % 2 === 0), ys = v.filter((t, i) => i % 2 === 1);
    return { x: p.getState_X() / M, y: p.getState_Y() / M, x0: Math.min(...xs) / M, x1: Math.max(...xs) / M, y0: Math.min(...ys) / M, y1: Math.max(...ys) / M, layer: p.getState_Layer(), n: String(p.getState_PadNumber()) };
  }
  const q = Math.round(((p.getState_Rotation() % 180) + 180) % 180) === 90;
  const w = (q ? s[2] : s[1]) / M, h = (q ? s[1] : s[2]) / M, x = p.getState_X() / M, y = p.getState_Y() / M;
  return { x, y, x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, layer: p.getState_Layer(), n: String(p.getState_PadNumber()) };
};
const parts = [], all = [];
for (const c of comps) {
  const pins = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())).map(box);
  for (const b of pins) all.push(b);
  parts.push({ d: c.getState_Designator(), layer: c.getState_Layer(), pins });
}
for (const p of await eda.pcb_PrimitivePad.getAll()) { try { all.push(box(p)); } catch (e) { } }
const vias = (await eda.pcb_PrimitiveVia.getAll()).map(v => ({ x: v.getState_X() / M, y: v.getState_Y() / M, r: (v.getState_Diameter ? v.getState_Diameter() / M : 0.5) / 2 }));
const hull = pins => ({ x0: Math.min(...pins.map(p => p.x)), x1: Math.max(...pins.map(p => p.x)), y0: Math.min(...pins.map(p => p.y)), y1: Math.max(...pins.map(p => p.y)) });
const dBox = (x, y, b) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
const free = (x, y, r, layer) => all.every(b => (b.layer !== layer && b.layer !== 12) || dBox(x, y, b) >= r + CLR) && vias.every(v => Math.hypot(x - v.x, y - v.y) >= r + v.r + 0.1);
const inside = (x, y, h, m) => x >= h.x0 - m && x <= h.x1 + m && y >= h.y0 - m && y <= h.y1 + m;
const circle = async (layer, x, y) => !!(await eda.pcb_PrimitivePolyline.create('', layer, eda.pcb_MathPolygon.createPolygon(['CIRCLE', x * M, y * M, R / 2 * M]), R * M, false));
const bar = async (layer, x0, y0, x1, y1) => !!(await eda.pcb_PrimitivePolyline.create('', layer, eda.pcb_MathPolygon.createPolygon([x0 * M, y0 * M, 'L', x1 * M, y1 * M]), 0.2 * M, false));

for (const part of parts) {
  const { d, pins } = part, silk = part.layer === 1 ? 3 : 4;
  if (SKIP.test(d) || !/^(U|D|Q)\d/.test(d)) continue;
  const p1 = pins.find(p => p.n === '1'); if (!p1) { out.skipped.push([d, 'no pad 1']); continue; }
  const h = hull(pins);
  if (/^D\d/.test(d) && pins.length === 2) {
    const o = pins.find(p => p.n !== '1'), horiz = Math.abs(o.x - p1.x) > Math.abs(o.y - p1.y), s = horiz ? Math.sign(o.x - p1.x) : Math.sign(o.y - p1.y);
    const edge = horiz ? (s > 0 ? p1.x1 : p1.x0) : (s > 0 ? p1.y1 : p1.y0), pos = edge + s * (CLR + 0.1), L = 0.5;
    const ok = horiz ? await bar(silk, pos, p1.y - L, pos, p1.y + L) : await bar(silk, p1.x - L, pos, p1.x + L, pos);
    out.marks.push([d, 'bar', +(horiz ? pos : p1.x).toFixed(2), +(horiz ? p1.y : pos).toFixed(2), ok]);
    continue;
  }
  let best = null;
  for (const [m, where] of [[0, 'under'], [1.0, 'outside']]) {
    const others = parts.filter(q => q !== part && q.layer === part.layer && q.pins.length).map(q => hull(q.pins));
    for (let x = h.x0 - m; x <= h.x1 + m + 1e-9; x += STEP) for (let y = h.y0 - m; y <= h.y1 + m + 1e-9; y += STEP) {
      if (m && inside(x, y, h, R + 0.05)) continue;                              // the fallback must be clear of the body
      if (m && others.some(o => inside(x, y, o, R))) continue;                    // and not under a neighbour
      const dist = Math.hypot(x - p1.x, y - p1.y);
      if (pins.some(p => p !== p1 && Math.hypot(x - p.x, y - p.y) < dist - 1e-6)) continue;   // must read as pin 1, not its neighbour
      if ((!best || dist < best.dist) && free(x, y, R, part.layer)) best = { x, y, dist, where };
    }
    if (best) break;
  }
  if (!best) { out.skipped.push([d, 'no room']); continue; }
  out.marks.push([d, best.where, +best.x.toFixed(2), +best.y.toFixed(2), +best.dist.toFixed(2), await circle(silk, best.x, best.y)]);
}
return out;
