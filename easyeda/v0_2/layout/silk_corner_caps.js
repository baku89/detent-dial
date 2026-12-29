// 2026-12-28: C7, C8 (left edge) and C21 (bottom edge) moved again, so that the edge texts end 20.83 mm from the centre like "Detent Dial". Run after silk_margin_caps.js.
// inputs.r = silk_corner_caps.json (mm, y DOWN; negated here). It holds primitive ids, so it fits only that board state.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = JSON.parse(inputs.r), LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 }, out = { bad: [], pads: {} };
const li = new Set(await eda.pcb_PrimitiveLine.getAllPrimitiveId()), vi = new Set(await eda.pcb_PrimitiveVia.getAllPrimitiveId());
const miss = [...R.dl.filter(i => !li.has(i)), ...R.dv.filter(i => !vi.has(i))]; if (miss.length) throw new Error('unknown ids ' + miss);
await eda.pcb_PrimitiveLine.delete(R.dl); await eda.pcb_PrimitiveVia.delete(R.dv);
const cs = await eda.pcb_PrimitiveComponent.getAll();
for (const [n, [dx, dy, r]] of Object.entries(R.move)) {
  const c = cs.find(c => c.getState_Designator() === n), id = c.getState_PrimitiveId();
  await eda.pcb_PrimitiveComponent.modify(id, { x: c.getState_X() + dx * M, y: c.getState_Y() - dy * M, rotation: (c.getState_Rotation() + r) % 360 });
  out.pads[n] = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id)).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(p.getState_Y() / M).toFixed(2)]);
}
for (const [n, x, y] of R.vias) if (!(await eda.pcb_PrimitiveVia.create(n, x * M, -y * M, 0.3 * M, 0.5 * M))) out.bad.push([n, x, y]);
for (const [n, l, w, a, b, c, e] of R.lines) if (!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, c * M, -e * M, w * M))) out.bad.push([n, l, a, b, c, e]);
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
