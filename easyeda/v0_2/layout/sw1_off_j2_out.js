// 2026-12-09: SW1 (BOOT button) is removed in the schematic; BOOT goes to the port row instead. With the switch gone, J2 moves to
// x = -23.5 mm, so its mating face is 4.0 mm from the ring slit, the same as J1 on the original SmartKnob View board. The direct-solder
// motor pads go back to the v0.1 size: 2.5 x 1.5 mm at 2.5 mm pitch, x = -18.5 (0.3 mm from the J2 face, 1.25 mm from the slit), not under J2.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, out = { pads: [] };
const comps = await eda.pcb_PrimitiveComponent.getAll();
if (comps.find(c => c.getState_Designator() === 'SW1')) throw new Error('SW1 still on the board: import the schematic changes first');
const j = comps.find(c => c.getState_Designator() === 'J2');
await eda.pcb_PrimitiveComponent.modify(j.getState_PrimitiveId(), { x: -23.5 * M });
const Y = { MA: 2.5, MB: 0, MC: -2.5 };
for (const p of await eda.pcb_PrimitivePad.getAll()) {
  const n = String(p.getState_PadNumber());
  if (n in Y) { await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: -18.5 * M, y: Y[n] * M, pad: ['OVAL', 2.5 * M, 1.5 * M] }); out.pads.push(n); }
}
const a = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
out.j2 = [a.getState_X() / M, a.getState_Y() / M];
out.padsAfter = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^M[ABC]$/.test(String(p.getState_PadNumber()))).map(p => [p.getState_PadNumber(), p.getState_Net(), +(p.getState_X() / M).toFixed(2), +(p.getState_Y() / M).toFixed(2), JSON.stringify(p.getState_Pad())]);
return out;
