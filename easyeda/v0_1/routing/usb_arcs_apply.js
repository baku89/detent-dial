// Hand-routed USB pair: concentric arcs on TOP around the west side (r 25.4 / 25.85 mm), outside the slits.
// The autorouter crossed the slit with this pair, so it is placed by hand from usb_arcs.json (inputs.routing, mil).
// Also reworks the 3V3 feed into the island so it no longer crosses the pair: the TOP run from the debug pad area
// down the NW beam is replaced by a via on the bottom 3V3 line inside the arcs and a TOP run around the slit tip.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const MM = 1 / 0.0254;
const near = (a, b) => Math.abs(a - b) < 0.03 * MM;
const same = (l, x1, y1, x2, y2) => (near(l.getState_StartX(), x1 * MM) && near(l.getState_StartY(), y1 * MM) && near(l.getState_EndX(), x2 * MM) && near(l.getState_EndY(), y2 * MM))
  || (near(l.getState_StartX(), x2 * MM) && near(l.getState_StartY(), y2 * MM) && near(l.getState_EndX(), x1 * MM) && near(l.getState_EndY(), y1 * MM));
const lines = await eda.pcb_PrimitiveLine.getAll();
const del = [];
for (const l of lines) {
  const n = l.getState_Net();
  if (n === 'USB_DP' || n === 'USB_DN') {
    // keep only the J1-U1 bottom stubs (all below y = -21 mm)
    if (Math.max(l.getState_StartY(), l.getState_EndY()) > -21 * MM) del.push(l.getState_PrimitiveId());
  }
  if (n === '3V3' && l.getState_Layer() === 1 && (same(l, -19.43, 20.4, -19.43, 29.47) || same(l, -19.43, 20.4, -3.78, 4.75))) del.push(l.getState_PrimitiveId());
}
const vias = (await eda.pcb_PrimitiveVia.getAll()).filter(v => ['USB_DP', 'USB_DN'].includes(v.getState_Net())).map(v => v.getState_PrimitiveId());
if (del.length) await eda.pcb_PrimitiveLine.delete(del);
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
return { deletedLines: del.length, deletedVias: vias.length, created: n, fails };
