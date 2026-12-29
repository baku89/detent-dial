// Text on the BOTTOM silkscreen of v0.2 (2026-12-28). Same rules as v0.1 (HANDOFF.md): Geist Regular 50 mil (1.27 mm, stem about 0.11 mm), nothing on the top side.
// Every text reads upright, seen from below, when the edge it belongs to is held at the bottom (letter tops face inward): top (USB, +y) rot 180, bottom rot 0,
// x > 0 rot 270 (same order as the holes), x < 0 rot 90. EasyEDA mirrors the text itself.
// BOOT is 40 mil like the part numbers and sits right above its two pads, framed by a rounded rule broken by the word.
// This script deletes the part numbers too: run silk_refs.js after it.
// Deletes every string on the silk layers first, so it can be run again. Coordinates in mm, y UP.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const MM = 1 / 0.0254, G = 'Geist', out = {};
await eda.sys_FontManager.addFont(G);
const old = (await eda.pcb_PrimitiveString.getAll()).filter(s => [3, 4].includes(s.getState_Layer())).map(s => s.getState_PrimitiveId());
if (old.length) await eda.pcb_PrimitiveString.delete(old);
const T = [                                       // edge texts: centre line 1.5 mm from the board edge (+-28.5) on all four sides, top, bottom and left centred at 13.25 (halfway from the centre line to the M3 holes); right 2 mm clear of each end of the port row, which sits 1.27 above centre
  ['Detent Dial', -13.25, 28.5, 180], ['v0.2', 13.25, 28.5, 180],
  ['baku89.com/detent-dial', -13.25, -28.5, 0], ['BOOT', 0, -27.9, 0, 1.016], ['CERN-OHL-S-2.0', 13.25, -28.5, 0],
  ['Based on SmartKnob', -28.5, -13.25, 90], ['by Scott Bezek', -28.5, 13.25, 90],           // J2 splits the line in two
  ['GND • 3V3 • TX', 28.5, 14.8, 270], ['RX • IO1 • IO2', 28.5, -11.7, 270],             // above and below the port, same order as the holes
].map(([t, x, y, r, size = 1.27]) => [t, x, y, r, G, size, 0.153]);
for (const [t, x, yy, r, font, size, lw] of T) {
  const s = await eda.pcb_PrimitiveString.create(4, x * MM, yy * MM, t, font, size * MM, lw * MM, 5, r, false, 0, false, false);
  if (!s) { out[t] = 'FAILED'; continue; }
  const b = await eda.pcb_Primitive.getPrimitivesBBox([s.getState_PrimitiveId()]);
  out[t] = [s.getState_FontFamily(), ...[b.minX, b.minY, b.maxX, b.maxY].map(v => +(v / MM).toFixed(2))];
}
// frame around the BOOT pads: starts beside the word, rounds the corner, runs down past the pads
const X0 = 1.6, X1 = 2.5, Y0 = -27.9, Y1 = -29.5, RR = 0.6, W = 0.15; out.frame = [];
for (const a of await eda.pcb_PrimitivePolyline.getAll()) {
  if (a.getState_Layer() !== 4) continue;
  const id = a.getState_PrimitiveId(), b = await eda.pcb_Primitive.getPrimitivesBBox([id]);
  if (b && b.minX > -3.4 * MM && b.maxX < 3.4 * MM && b.maxY < -27.4 * MM) await eda.pcb_PrimitivePolyline.delete([id]);
}
for (const s of [1, -1]) {
  const P = [[X0, Y0]];
  for (let k = 0; k <= 12; k++) { const t = k / 12 * Math.PI / 2; P.push([X1 - RR + RR * Math.sin(t), Y0 - RR + RR * Math.cos(t)]); }
  P.push([X1, Y1]);
  const q = P.map(([x, yy]) => [s * x * MM, yy * MM]);
  const l = await eda.pcb_PrimitivePolyline.create('', 4, eda.pcb_MathPolygon.createPolygon([...q[0], 'L', ...q.slice(1).flat()]), W * MM, false);
  const b = l && await eda.pcb_Primitive.getPrimitivesBBox([l.getState_PrimitiveId()]);
  out.frame.push(b && [b.minX, b.minY, b.maxX, b.maxY].map(v => +(v / MM).toFixed(2)));
}
out.silkPolylines = (await eda.pcb_PrimitivePolyline.getAll()).filter(a => [3, 4].includes(a.getState_Layer())).length;
return out;
