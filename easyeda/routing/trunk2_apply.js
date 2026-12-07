// Arc trunk v2: same trunk as trunk_apply.js, plus hand-routed ends (driver U5, USB at the MCU, CC, BOOT, IMOT) from planner/plan3.py.
// inputs.routing = trunk2_arcs.json (mil), inputs.del = trunk2_delete.json (ids of the v1 trunk copper and the 3V3 bottom hop over SW1,
// which moves to TOP so BOOT can reach SW1.2 on the bottom).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const del = JSON.parse(inputs.del);
const ids = new Set(del.tracks);
const lines = (await eda.pcb_PrimitiveLine.getAll()).map(p => p.getState_PrimitiveId()).filter(i => ids.has(i));
const arcs = (await eda.pcb_PrimitiveArc.getAll()).map(p => p.getState_PrimitiveId()).filter(i => ids.has(i));
const vset = new Set(del.vias);
const vias = (await eda.pcb_PrimitiveVia.getAll()).map(p => p.getState_PrimitiveId()).filter(i => vset.has(i));
if (lines.length) await eda.pcb_PrimitiveLine.delete(lines);
if (arcs.length) await eda.pcb_PrimitiveArc.delete(arcs);
if (vias.length) await eda.pcb_PrimitiveVia.delete(vias);
const items = JSON.parse(inputs.routing);
let n = 0; const fails = [];
for (const [i, it] of items.entries()) {
  let r;
  if (it[0] === 'L') r = await eda.pcb_PrimitiveLine.create(it[1], it[2], it[3], it[4], it[5], it[6], it[7]);
  else if (it[0] === 'A') r = await eda.pcb_PrimitiveArc.create(it[1], it[2], it[3], it[4], it[5], it[6], it[7], it[8]);
  else r = await eda.pcb_PrimitiveVia.create(it[1], it[2], it[3], it[4], it[5]);
  if (r) n++; else fails.push(i);
}
return { deleted: { lines: lines.length, arcs: arcs.length, vias: vias.length, wanted: del.tracks.length + del.vias.length }, created: n, fails };
