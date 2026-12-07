// Motor wire solder pads (MA/MB/MC, bottom, capsule 2.5 x 1.5) at the innermost frame spot just outside the
// ring slit, closer to the wire slot than the connector J2 (motor wires tend to be short). J2 moves out to (22.5, 7.3).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const MM = 1 / 0.0254;
const Y = { MA: -2.5, MB: 0, MC: 2.5 };
const moved = [];
for (const p of await eda.pcb_PrimitivePad.getAll()) {
  const n = String(p.getState_PadNumber());
  if (n in Y && !p.getState_ParentComponentPrimitiveId?.()) {
    await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: 17.65 * MM, y: Y[n] * MM });
    moved.push(n);
  }
}
const j2 = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
await eda.pcb_PrimitiveComponent.modify(j2.getState_PrimitiveId(), { layer: 2, x: 22.5 * MM, y: 7.3 * MM, rotation: 90 });
return { moved };
