// v0.2: the EXC_P lane added along the north and south beams passes R20.1/R21.1 and R24.1/R25.1 with 5.8 mil.
// Narrow those two segments from 9.843 to 9.0 mil (0.229 mm) so the clearance is above the 6 mil rule. Then rebuild the pours.
let n = 0; const seen = [];
for (const p of await eda.pcb_PrimitiveLine.getAll()) {
  if (p.getState_Net() !== "EXC_P" || p.getState_Layer() !== 2) continue;
  const a = [p.getState_StartX(), p.getState_StartY(), p.getState_EndX(), p.getState_EndY()].map(Math.abs);
  // the long lane segment: runs parallel to the beam and ends beside the island pad at (404.9, 292.9)
  const end = (i) => Math.hypot(a[i] - 404.9, a[i + 1] - 292.9) < 2;
  const len = Math.hypot(a[0] - a[2], a[1] - a[3]);
  if ((end(0) || end(2)) && len > 150) { seen.push(a.map(Math.round)); await eda.pcb_PrimitiveLine.modify(p.getState_PrimitiveId(), { lineWidth: 9.0 }); n++; }
}
const fills = [];
for (const p of await eda.pcb_PrimitivePour.getAll()) { const f = await p.rebuildCopperRegion(); fills.push([p.getState_PourName ? p.getState_PourName() : "", !!f]); }
return { narrowed: n, seen, fills };
