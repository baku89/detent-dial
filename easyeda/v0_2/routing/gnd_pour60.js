// v0.2, 60 mm, 4 layers (2026-12-09). inputs.geo = gnd_pour60.json (board outline, mil, y up).
// 1. Delete the temporary routing keepout TMP_FLEXURE_KO (multi-layer region whose rule set is exactly [NO_WIRES]).
// 2. GND pours over the whole outline on Top, Inner1 (the plane), Inner2 and Bottom, then rebuild.
//    The four beam no-pour regions (multi-layer, rule [NO_POURS]) stay, so no layer gets poured copper on the beams.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const G = JSON.parse(inputs.geo);
const poly = pts => { const a = [pts[0][0], pts[0][1], 'L']; for (const [x, y] of pts.slice(1)) a.push(x, y);
  const [lx, ly] = pts[pts.length - 1]; if (lx !== pts[0][0] || ly !== pts[0][1]) a.push(pts[0][0], pts[0][1]);
  return eda.pcb_MathPolygon.createPolygon(a); };
const regs = await eda.pcb_PrimitiveRegion.getAll();
const tmp = regs.filter(r => { const t = r.getState_RuleType(); return r.getState_Layer() === 12 && t.length === 1 && t[0] === 5; });
if (tmp.length) await eda.pcb_PrimitiveRegion.delete(tmp.map(r => r.getState_PrimitiveId()));
const oldP = await eda.pcb_PrimitivePour.getAll();
if (oldP.length) await eda.pcb_PrimitivePour.delete(oldP.map(p => p.getState_PrimitiveId()));
const pours = [];
for (const [ly, name] of [[1, 'GND_TOP'], [15, 'GND_IN1'], [16, 'GND_IN2'], [2, 'GND_BOTTOM']]) {
  const p = await eda.pcb_PrimitivePour.create('GND', ly, poly(G.outline), 'solid', false, name, 0, 10, false);
  if (!p) { pours.push([name, null]); continue; }
  const f = await p.rebuildCopperRegion();
  pours.push([name, p.getState_PrimitiveId(), !!f]);
}
return { removedTmp: tmp.length, pours };
