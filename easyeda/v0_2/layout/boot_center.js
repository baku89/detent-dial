// 2026-12-28: BOOT and GND tweezer pads centred on x = 0 (BOOT +0.7, GND -0.7, y = -29.1 mm, y UP).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, out = {}, near = (v, t) => Math.abs(v / M - t) < 0.02;
const lines = (await eda.pcb_PrimitiveLine.getAll()).filter(l => {
  const a = [l.getState_StartX(), l.getState_StartY()], b = [l.getState_EndX(), l.getState_EndY()], n = l.getState_Net();
  return [['GND', 3, -29.1, 3.9, -29.1], ['BOOT', 1.4, -29.1, 0.6, -29.1], ['BOOT', 0.6, -29.1, 0.5, -29], ['BOOT', 0.5, -29, 3.3, -29]].some(([m, x0, y0, x1, y1]) => n === m &&
    [[a, b], [b, a]].some(([p, q]) => near(p[0], x0) && near(p[1], y0) && near(q[0], x1) && near(q[1], y1)));
});
const vias = (await eda.pcb_PrimitiveVia.getAll()).filter(v => v.getState_Net() === 'BOOT' && near(v.getState_X(), 0.5) && near(v.getState_Y(), -29));
const pads = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^BOOT_/.test(p.getState_PadNumber()));
if (lines.length !== 4 || vias.length !== 1 || pads.length !== 2) throw new Error('unexpected ' + [lines.length, vias.length, pads.length]);
await eda.pcb_PrimitiveLine.delete(lines.map(l => l.getState_PrimitiveId())); await eda.pcb_PrimitiveVia.delete(vias.map(v => v.getState_PrimitiveId()));
for (const p of pads) await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: (p.getState_PadNumber() === 'BOOT_1' ? 0.7 : -0.7) * M, y: -29.1 * M });
out.v = []; for (const [n, x, y] of [['BOOT', 1.8, -29], ['GND', -1.8, -29.1]]) out.v.push(!!(await eda.pcb_PrimitiveVia.create(n, x * M, y * M, 0.3 * M, 0.5 * M)));
out.l = []; for (const [n, l, w, a, b, c, d] of [['BOOT', 2, 0.15, 0.7, -29.1, 1.7, -29.1], ['BOOT', 2, 0.15, 1.7, -29.1, 1.8, -29], ['BOOT', 1, 0.15, 1.8, -29, 3.3, -29], ['GND', 2, 0.3, -0.7, -29.1, -1.8, -29.1]])
  out.l.push(!!(await eda.pcb_PrimitiveLine.create(n, l, a * M, b * M, c * M, d * M, w * M)));
out.p = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.p.push(!!(await p.rebuildCopperRegion()));
out.pads = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^BOOT_/.test(p.getState_PadNumber())).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(p.getState_Y() / M).toFixed(2)]);
return out;
