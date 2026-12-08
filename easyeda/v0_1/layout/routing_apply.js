// Apply the concentric (polar) routing produced by the scratch router (inputs.routing = JSON list, mil units):
//   ['L', net, layer, x1, y1, x2, y2, width] / ['A', net, layer, sx, sy, ex, ey, arcAngleDeg(+ = CCW), width] / ['V', net, x, y, hole, dia]
// inputs.mode: 'clear' deletes every track, arc and via first (the board has no hand routing to keep);
// inputs.from / inputs.to slice the list so large sets can be applied in several calls within the 60 s budget.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const items = JSON.parse(inputs.routing);
const from = Number(inputs.from || 0), to = Math.min(items.length, Number(inputs.to || items.length));
let removed = 0;
if (inputs.mode === 'clear') {
  const ls = (await eda.pcb_PrimitiveLine.getAll()).map(p => p.getState_PrimitiveId());
  const as = (await eda.pcb_PrimitiveArc.getAll()).map(p => p.getState_PrimitiveId());
  const vs = (await eda.pcb_PrimitiveVia.getAll()).map(p => p.getState_PrimitiveId());
  if (ls.length) await eda.pcb_PrimitiveLine.delete(ls);
  if (as.length) await eda.pcb_PrimitiveArc.delete(as);
  if (vs.length) await eda.pcb_PrimitiveVia.delete(vs);
  removed = ls.length + as.length + vs.length;
}
let n = 0, fails = [];
for (let i = from; i < to; i++) {
  const it = items[i];
  let r;
  if (it[0] === 'L') r = await eda.pcb_PrimitiveLine.create(it[1], it[2], it[3], it[4], it[5], it[6], it[7]);
  else if (it[0] === 'A') r = await eda.pcb_PrimitiveArc.create(it[1], it[2], it[3], it[4], it[5], it[6], it[7], it[8]);
  else r = await eda.pcb_PrimitiveVia.create(it[1], it[2], it[3], it[4], it[5]);
  if (r) n++; else fails.push(i);
}
return { removed, created: n, range: [from, to], total: items.length, fails: fails.slice(0, 20) };
