// GND pour (2026-12-07). inputs.geo = gnd_pour.json: board outline (mil, y-up) and the four beam polygons.
// 1. Delete the temporary routing keepouts (regions on the multi layer whose rule set is exactly [NO_WIRES]; the
//    antenna keepout [5,6,7] stays).
// 2. No-pour regions on all four beams, the same shape on each (brief: the copper on the beams must match in shape
//    and amount, so no pour there; only the traces cross the beams).
// 3. GND pours on TOP and BOTTOM over the whole outline, then rebuild.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const G = JSON.parse(inputs.geo);
// the pour API needs a closed path (first point repeated at the end); regions accept either
const poly = pts => { const a = [pts[0][0], pts[0][1], 'L']; for (const [x, y] of pts.slice(1)) a.push(x, y);
  const [lx, ly] = pts[pts.length - 1]; if (lx !== pts[0][0] || ly !== pts[0][1]) a.push(pts[0][0], pts[0][1]);
  return eda.pcb_MathPolygon.createPolygon(a); };
const regs = await eda.pcb_PrimitiveRegion.getAll();
const tmp = regs.filter(r => { const t = r.getState_RuleType(); return r.getState_Layer() === 12 && t.length === 1 && t[0] === 5; });
if (tmp.length) await eda.pcb_PrimitiveRegion.delete(tmp.map(r => r.getState_PrimitiveId()));
const oldNP = regs.filter(r => { const t = r.getState_RuleType(); return r.getState_Layer() === 12 && t.length === 1 && t[0] === 7; });
if (oldNP.length) await eda.pcb_PrimitiveRegion.delete(oldNP.map(r => r.getState_PrimitiveId()));
const np = [];
for (const [deg, pts] of Object.entries(G.beams)) {
  const r = await eda.pcb_PrimitiveRegion.create(12, poly(pts), [7], 'BEAM_NOPOUR_' + deg);
  np.push(r ? r.getState_PrimitiveId() : null);
}
const oldP = await eda.pcb_PrimitivePour.getAll();
if (oldP.length) await eda.pcb_PrimitivePour.delete(oldP.map(p => p.getState_PrimitiveId()));
const pours = [];
for (const [ly, name] of [[1, 'GND_TOP'], [2, 'GND_BOTTOM']]) {
  const p = await eda.pcb_PrimitivePour.create('GND', ly, poly(G.outline), 'solid', false, name, 0, 10, false);
  if (!p) { pours.push(null); continue; }
  const f = await p.rebuildCopperRegion();
  pours.push([p.getState_PrimitiveId(), !!f]);
}
return { removedTmp: tmp.length, nopour: np, pours };
