// 2026-12-28: R6 (motor current shunt) 1.5 mm inwards, so that "by Scott Bezek" fits on the board edge. Lines in mm, y DOWN (negated here).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 }, out = {};
const DL = ['5fa60d6f3f6bf71a', 'af5a2fd542e5c12c', 'ade204d3d0efc196', '2622857a86dea02a', '9263d7e222e3af85', '0ebee089d1fc3361', 'c011c44597c72295'], DV = ['a95f1c3be48de962'];
const li = new Set(await eda.pcb_PrimitiveLine.getAllPrimitiveId()), vi = new Set(await eda.pcb_PrimitiveVia.getAllPrimitiveId());
if (!DL.every(i => li.has(i)) || !DV.every(i => vi.has(i))) throw new Error('unknown ids');
const c = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'R6');
await eda.pcb_PrimitiveLine.delete(DL); await eda.pcb_PrimitiveVia.delete(DV);
await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: c.getState_X() + 1.5 * M });
out.via = !!(await eda.pcb_PrimitiveVia.create('VMOT_RAW', -27.2 * M, 18.2 * M, 0.3 * M, 0.5 * M));
out.lines = []; for (const [n, l, w, a, b, x, y] of [["VMOT", "BOTTOM", 0.5, -24.5, -16.2, -24.5, -15.3], ["VMOT", "BOTTOM", 0.5, -24.5, -15.3, -25.6, -14.2], ["VMOT_RAW", "BOTTOM", 0.5, -27.2, -16.2, -27.2, -15.1], ["VMOT_RAW", "BOTTOM", 0.5, -27.2, -15.1, -28, -14.3], ["VMOT_RAW", "BOTTOM", 0.3, -28, -14.3, -28.4, -13.95], ["VMOT_RAW", "BOTTOM", 0.5, -27.2, -17, -27.2, -18.2], ["VMOT_RAW", "INNER_2", 0.5, -27.2, -18.2, -17.2, -28.2]]) out.lines.push(!!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, x * M, -y * M, w * M)));
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
out.r6 = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(p.getState_Y() / M).toFixed(2)]);
return out;
