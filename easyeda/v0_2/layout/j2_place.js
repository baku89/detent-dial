// J2 back on the board, over the outer half of the direct-solder motor pads; driver cluster 2.4 mm down; motor pads 3.0 x 1.0 mm at 1.4 mm pitch.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const items = [{"d": "J2", "x": -803.15, "y": 0.0, "r": 270, "L": 2}, {"d": "U5", "x": -850.394, "y": -464.567, "r": 0, "L": 2}, {"d": "C9", "x": -996.063, "y": -299.213, "r": 90, "L": 2}, {"d": "C10", "x": -913.386, "y": -299.213, "r": 90, "L": 2}, {"d": "C12", "x": -838.583, "y": -291.339, "r": 90, "L": 2}, {"d": "C8", "x": -992.126, "y": -405.512, "r": 0, "L": 2}, {"d": "C11", "x": -759.843, "y": -314.961, "r": 90, "L": 2}, {"d": "C7", "x": -992.126, "y": -454.724, "r": 0, "L": 2}, {"d": "R9", "x": -968.504, "y": -606.299, "r": 90, "L": 2}, {"d": "R10", "x": -919.291, "y": -606.299, "r": 90, "L": 2}, {"d": "R11", "x": -870.079, "y": -606.299, "r": 90, "L": 2}, {"d": "C15", "x": -968.504, "y": -700.787, "r": 90, "L": 2}, {"d": "C16", "x": -919.291, "y": -700.787, "r": 90, "L": 2}, {"d": "C17", "x": -870.079, "y": -700.787, "r": 90, "L": 2}, {"d": "C13", "x": -716.535, "y": -417.323, "r": 90, "L": 2}, {"d": "C14", "x": -992.126, "y": -503.937, "r": 0, "L": 2}, {"d": "R7", "x": -818.898, "y": -606.299, "r": 90, "L": 2}];
const out = { moved: [], missing: [], pads: [] };
const byD = Object.fromEntries((await eda.pcb_PrimitiveComponent.getAll()).map(c => [c.getState_Designator(), c]));
for (const it of items) {
  const c = byD[it.d]; if (!c) { out.missing.push(it.d); continue; }
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { layer: it.L, x: it.x, y: it.y, rotation: it.r }); out.moved.push(it.d);
}
const M = 1 / 0.0254, Y = { MA: 1.4, MB: 0, MC: -1.4 };
for (const p of await eda.pcb_PrimitivePad.getAll()) {
  const n = String(p.getState_PadNumber());
  if (n in Y) { await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: -18.0 * M, y: Y[n] * M, pad: ['OVAL', 3.0 * M, 1.0 * M] }); out.pads.push(n); }
}
const j = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
out.j2 = [j.getState_X(), j.getState_Y(), j.getState_Rotation(), j.getState_Layer()];
out.padsAfter = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^M[ABC]$/.test(String(p.getState_PadNumber()))).map(p => [p.getState_PadNumber(), p.getState_X(), p.getState_Y(), JSON.stringify(p.getState_Pad())]);
out.j2pads = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(j.getState_PrimitiveId())).map(p => [p.getState_PadNumber(), p.getState_Net(), Math.round(p.getState_X() * 2.54) / 100, Math.round(p.getState_Y() * 2.54) / 100]);
return out;
