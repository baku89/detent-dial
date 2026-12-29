// 2026-12-29: parts on the top and left edges moved inward (pads and bodies within about 27.4 mm of the centre), so the edge texts can sit at +-13.25.
// Moves R9 U4 C6 D1 R5 | U3 R3 R4 C4 C5 | C8 C11 C12 | U2 C1 C2 and reroutes them. Planned and checked by tools/edge_in_plan.py.
// inputs.r = edge_in.json (mm, y DOWN; negated here). It holds primitive ids, so it fits only that board state.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = JSON.parse(inputs.r), LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 }, out = { bad: [], pads: {} };
const left = new Set(R.delete), todo = [];
for (const k of ['pcb_PrimitiveLine', 'pcb_PrimitiveArc', 'pcb_PrimitiveVia']) {
  const ids = (await eda[k].getAllPrimitiveId()).filter(i => left.has(i)); ids.forEach(i => left.delete(i)); todo.push([k, ids]);
}
if (left.size) throw new Error('unknown ids ' + JSON.stringify([...left]));
const cs = await eda.pcb_PrimitiveComponent.getAll();
for (const n of Object.keys(R.move)) if (!cs.find(c => c.getState_Designator() === n)) throw new Error('no part ' + n);
for (const [k, ids] of todo) if (ids.length) await eda[k].delete(ids);
for (const [n, [x, y, r]] of Object.entries(R.move)) {
  const c = cs.find(c => c.getState_Designator() === n), id = c.getState_PrimitiveId();
  await eda.pcb_PrimitiveComponent.modify(id, { x: x * M, y: -y * M, rotation: (c.getState_Rotation() + r + 360) % 360 });
  out.pads[n] = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(-p.getState_Y() / M).toFixed(2)].join(' '));
}
for (const [n, x, y] of R.vias) if (!(await eda.pcb_PrimitiveVia.create(n, x * M, -y * M, 0.3 * M, 0.5 * M))) out.bad.push([n, x, y]);
for (const [n, l, w, a, b, c, e] of R.lines) if (!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, c * M, -e * M, w * M))) out.bad.push([n, l, a, b, c, e]);
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
