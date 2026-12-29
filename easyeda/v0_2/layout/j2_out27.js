// 2026-12-28: J2 (motor connector) 3.5 mm further out, to x = -27.0 (the user found it too close to the island to dress the cable).
// Mating face 7.55 mm from the ring slit (4.05 before). Direct-solder pads MA, MB, MC move to x = -21.0.
// The VMOT via that would end up 0.1 mm from the J2 mounting pad moves to (-27.5, -4.6); the motor tracks at J2 are redrawn. Native coordinates, y up.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, out = {};
const near = (a, b) => Math.abs(a - b) < 0.02;
const lines = await eda.pcb_PrimitiveLine.getAll(), vias = await eda.pcb_PrimitiveVia.getAll();
const L = l => ({ id: l.getState_PrimitiveId(), n: l.getState_Net(), ly: l.getState_Layer(), p: [l.getState_StartX(), l.getState_StartY(), l.getState_EndX(), l.getState_EndY()].map(v => v / M) });
const all = lines.map(L);
const inBox = (x, y) => x > -25.3 && x < -18.3 && y > -2.7 && y < 2.7;
const mot = all.filter(l => /^MOT_[ABC]$/.test(l.n) && l.ly === 2 && inBox(l.p[0], l.p[1]) && inBox(l.p[2], l.p[3]));
const vm = all.filter(l => l.n === 'VMOT' && ((near(l.p[0], -26.9) && near(l.p[1], -5.2)) || (near(l.p[2], -26.9) && near(l.p[3], -5.2))));
const via = vias.filter(v => v.getState_Net() === 'VMOT' && near(v.getState_X() / M, -26.9) && near(v.getState_Y() / M, -5.2));
out.found = [mot.length, vm.map(l => [l.ly, ...l.p]), via.length];
if (mot.length !== 17 || vm.length !== 2 || via.length !== 1) throw new Error('unexpected copper ' + JSON.stringify([out.found, mot]));
const j = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
await eda.pcb_PrimitiveLine.delete([...mot, ...vm].map(l => l.id));
await eda.pcb_PrimitiveVia.delete(via.map(v => v.getState_PrimitiveId()));
await eda.pcb_PrimitiveComponent.modify(j.getState_PrimitiveId(), { x: -27 * M });
for (const p of await eda.pcb_PrimitivePad.getAll()) if (/^M[ABC]$/.test(String(p.getState_PadNumber()))) await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: -21 * M });
const v = await eda.pcb_PrimitiveVia.create('VMOT', -27.5 * M, -4.6 * M, 0.3 * M, 0.5 * M);
const T = [
  ['VMOT', 16, 0.5, [[-26.9, 7.3], [-26.9, -4.0], [-27.5, -4.6]]], ['VMOT', 2, 0.4, [[-27.5, -4.6], [-27.2, -5.9]]],
  ['MOT_A', 2, 0.4, [[-28.551, 1.25], [-23.4, 1.25], [-21, 2.5]]], ['MOT_A', 2, 0.4, [[-23.4, 0.7], [-23.4, 1.25]]],
  ['MOT_B', 2, 0.4, [[-28.551, 0], [-21, 0]]], ['MOT_B', 2, 0.4, [[-22.3, -0.6], [-22.3, 0]]],
  ['MOT_C', 2, 0.4, [[-28.551, -1.25], [-23, -1.25], [-21, -2.5]]], ['MOT_C', 2, 0.4, [[-23, -1.9], [-23, -1.25]]]];
out.made = [!!v];
for (const [n, ly, w, P] of T) for (let i = 1; i < P.length; i++) out.made.push(!!(await eda.pcb_PrimitiveLine.create(n, ly, P[i - 1][0] * M, P[i - 1][1] * M, P[i][0] * M, P[i][1] * M, w * M)));
for (const a of await eda.pcb_PrimitiveAttribute.getAll()) if (a.getState_ParentPrimitiveId() === j.getState_PrimitiveId() && (a.getState_ValueVisible() || a.getState_KeyVisible())) await eda.pcb_PrimitiveAttribute.modify(a.getState_PrimitiveId(), { valueVisible: false, keyVisible: false });
out.pins = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(j.getState_PrimitiveId())).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(p.getState_Y() / M).toFixed(2)]);
out.pours = [];
for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
