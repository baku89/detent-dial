// After the ADC block went 3.6 mm down (adc_shift.js, adc_shift2.js), the VSYS bend east of the block ran into the tip
// of the SW slit (cut-out centred near (-18.6, -14.4) mm). Fix (2026-12-07): R15 1.2 mm and C28 0.8 mm to the west, and VSYS
// climbs at 45 deg between them and the slit: x=-20.91 up to y=-15.11, then x-y=-5.8 to (-18.51, -12.71), then north as before.
// Also redraws the 3V3 stub to R15.1 and the ADC_CS2 link R15.2 to U10.2. mm, y-up.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254;
const MOVE = { R15: -1.2, C28: -0.8 };
for (const c of await eda.pcb_PrimitiveComponent.getAll()) {
  const d = c.getState_Designator();
  if (d in MOVE) await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: c.getState_X() + MOVE[d] * M });
}
// clear the old VSYS bend, the R15 stubs and anything the move dragged
const P = l => [[l.getState_StartX() / M, l.getState_StartY() / M], [l.getState_EndX() / M, l.getState_EndY() / M]];
const del = [];
for (const l of await eda.pcb_PrimitiveLine.getAll()) {
  if (l.getState_Layer() !== 2) continue;
  const n = l.getState_Net(), p = P(l);
  const inR = (q, x0, x1, y0, y1) => q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1;
  if (n === 'VSYS' && p.every(q => inR(q, -21.0, -18.4, -18.2, -2.0))) del.push(l.getState_PrimitiveId());
  if (n === '3V3' && p.every(q => inR(q, -23.3, -19.5, -14.5, -14.3))) del.push(l.getState_PrimitiveId());
  if (n === 'ADC_CS2' && p.every(q => inR(q, -22.5, -19.5, -15.0, -12.0))) del.push(l.getState_PrimitiveId());
}
if (del.length) await eda.pcb_PrimitiveLine.delete(del);
const S = [
  ['VSYS', 0.4, [-20.91, -18.11], [-20.91, -15.11]],
  ['VSYS', 0.4, [-20.91, -15.11], [-18.51, -12.71]],
  ['VSYS', 0.4, [-18.51, -12.71], [-18.51, -2.11]],
  ['3V3', 0.3, [-23.2, -14.4], [-22.234, -14.4]],
  ['ADC_CS2', 0.254, [-21.368, -14.4], [-21.368, -14.0]],
  ['ADC_CS2', 0.254, [-21.368, -14.0], [-20.874, -13.506]],
  ['ADC_CS2', 0.254, [-20.874, -13.506], [-20.874, -12.466]],
];
let made = 0;
for (const [n, w, a, b] of S) if (await eda.pcb_PrimitiveLine.create(n, 2, a[0] * M, a[1] * M, b[0] * M, b[1] * M, w * M)) made++;
return { deleted: del.length, made };
