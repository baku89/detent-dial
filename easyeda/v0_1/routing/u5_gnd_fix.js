// U5 area GND fix (2026-12-07, plan A agreed with the user). The GND pads of C15-C17 sat inside the U-turns of SOA-SOC,
// and C8/C11 inside the west loop of VMOT, so the pour could not reach them.
// C15-C17 turn 180 deg (SOx pad up, GND pad down) and line up under the SOx vias; SOx drops straight from the via.
// VMOT: the west loop round C8/C11 goes; U5 now takes VMOT from the C8/C7 row straight up between C8 and C7.
// inputs.fix = u5_gnd_fix.json {del, prims, parts}
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, LY = { TOP: 1, BOTTOM: 2 };
const F = JSON.parse(inputs.fix);
const out = { moved: [], deleted: 0, created: 0 };
for (const c of await eda.pcb_PrimitiveComponent.getAll()) {
  const p = F.parts[c.getState_Designator()];
  if (!p) continue;
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: p[0] * M, y: p[1] * M, rotation: p[2] });
  out.moved.push(c.getState_Designator());
}
for (const [k, api] of [['lines', eda.pcb_PrimitiveLine], ['arcs', eda.pcb_PrimitiveArc]]) {
  const want = new Set(F.del[k] || []);
  const ids = (await api.getAll()).map(p => p.getState_PrimitiveId()).filter(i => want.has(i));
  if (ids.length) { await api.delete(ids); out.deleted += ids.length; }
}
for (const p of F.prims) {
  if (p[0] === 'L') { await eda.pcb_PrimitiveLine.create(p[1], LY[p[2]], p[3][0] * M, p[3][1] * M, p[4][0] * M, p[4][1] * M, p[5] * M); out.created++; }
}
return out;
