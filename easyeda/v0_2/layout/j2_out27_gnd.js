// 2026-12-28: after j2_out27.js. C9.2 and C10.2 lost their path to GND, so give each its own vias to the Inner1 plane. Native coordinates, y up.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, out = { v: [], l: [], p: [] };
const V = [[-25.1, -7.0, -25.2, -5.9], [-21.4, -4.8, -20.9, -5.9]];
for (const [x, y] of V) out.v.push(!!(await eda.pcb_PrimitiveVia.create('GND', x * M, y * M, 0.3 * M, 0.5 * M)));
for (const [x, y, a, b] of V) out.l.push(!!(await eda.pcb_PrimitiveLine.create('GND', 2, x * M, y * M, a * M, b * M, 0.3 * M)));
for (const p of await eda.pcb_PrimitivePour.getAll()) out.p.push(!!(await p.rebuildCopperRegion()));
return out;
