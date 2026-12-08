// Apply routes from the scratch maze router + smoother (maze.py / smooth.py in planner/).
// inputs.prims: JSON list, mm, y-up: ['L', net, layer, [x1,y1], [x2,y2], w] | ['A', net, layer, [sx,sy], [ex,ey], sweepDeg(+CCW), w] | ['V', net, [x,y]]
// inputs.del (optional): {lines:[ids], arcs:[ids], vias:[ids]} deleted first.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, LY = { TOP: 1, BOTTOM: 2 };
const out = { deleted: 0, created: 0, fails: [] };
if (inputs.del) {
  const d = JSON.parse(inputs.del);
  for (const [k, api] of [['lines', eda.pcb_PrimitiveLine], ['arcs', eda.pcb_PrimitiveArc], ['vias', eda.pcb_PrimitiveVia]]) {
    const want = new Set(d[k] || []);
    const ids = (await api.getAll()).map(p => p.getState_PrimitiveId()).filter(i => want.has(i));
    if (ids.length) { await api.delete(ids); out.deleted += ids.length; }
  }
}
const P = JSON.parse(inputs.prims);
for (const [i, p] of P.entries()) {
  let r;
  if (p[0] === 'L') r = await eda.pcb_PrimitiveLine.create(p[1], LY[p[2]], p[3][0] * M, p[3][1] * M, p[4][0] * M, p[4][1] * M, p[5] * M);
  else if (p[0] === 'A') r = await eda.pcb_PrimitiveArc.create(p[1], LY[p[2]], p[3][0] * M, p[3][1] * M, p[4][0] * M, p[4][1] * M, p[5], p[6] * M);
  else r = await eda.pcb_PrimitiveVia.create(p[1], p[2][0] * M, p[2][1] * M, 0.305 * M, 0.61 * M);
  if (r) out.created++; else out.fails.push(i);
}
return out;
