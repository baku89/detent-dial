// 2026-12-29: single-sided assembly. U8 and C40 on the bottom, LED1 and LED2 at (0, -+10.2), C38 and C39 beside them.
// VSYS (bottom) and LED_GND (inner 2) run on top of each other at x = 6.3; nothing of the LED current passes under U8.
// Run after the six parts have been moved. inputs.r = island_back.json (mm, y DOWN; negated here). The ids fit only that board state.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = JSON.parse(inputs.r), out = { bad: [] }, LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 };
const left = new Set(R.delete), todo = [];
for (const k of ['pcb_PrimitiveLine', 'pcb_PrimitiveArc', 'pcb_PrimitiveVia']) {
  const ids = (await eda[k].getAllPrimitiveId()).filter(i => left.has(i)); ids.forEach(i => left.delete(i)); todo.push([k, ids]);
}
if (left.size) throw new Error('unknown ids ' + JSON.stringify([...left]));
for (const [k, ids] of todo) if (ids.length) await eda[k].delete(ids);
for (const [n, x, y] of R.vias) if (!(await eda.pcb_PrimitiveVia.create(n, x * M, -y * M, 0.3 * M, 0.5 * M))) out.bad.push(['v', n, x, y]);
for (const [n, l, w, a, b, c, e] of R.lines) if (!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, c * M, -e * M, w * M))) out.bad.push(['l', n, l, a, b, c, e]);
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
