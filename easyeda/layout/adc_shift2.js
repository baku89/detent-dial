// Second step of the ADC-block shift (2026-12-07): 1.2 mm further down, 3.6 mm in total from the original place.
// Why: after the 2.4 mm step (adc_shift.js) R14 still sat under the IO36 legend of the spare-GPIO column.
// The VSYS bends at the east of the block (the jogs around C28 and C33) move 3.6 mm with the block, so their
// spacing to the parts is the same as before the shift. Input: inputs.plan = {dy, comps, lines:[[id, oldPts, newPts]]}
// in mm, y-up, computed from the routing-board export.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254;
const plan = JSON.parse(inputs.plan);
const comps = (await eda.pcb_PrimitiveComponent.getAll()).filter(c => plan.comps.includes(c.getState_Designator()));
for (const c of comps) await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { y: c.getState_Y() + plan.dy * M });
// Moving a part can drag its attached track ends, so write every end explicitly.
const fails = []; let n = 0;
for (const [id, , q] of plan.lines) {
  const l = await eda.pcb_PrimitiveLine.get(id);
  if (!l) { fails.push(id); continue; }
  await eda.pcb_PrimitiveLine.modify(id, { startX: q[0][0] * M, startY: q[0][1] * M, endX: q[1][0] * M, endY: q[1][1] * M }); n++;
}
return { comps: comps.length, lines: n, fails };
