// Shift the ADC block (U9/U10 and everything around them) 2.4 mm down, 2026-12-07.
// Why: the bottom-silk legends of the spare-GPIO column on the left edge (gpio_pads.js, IO35/IO36) ran over U9 and R14.
// The block keeps its internal arrangement. Tracks attached to these parts move with them; a track that leaves the
// block keeps its outer end (only the end inside the box moves). C27 also moves 0.4 mm east to clear the
// "by Scott Bezek" edge legend. Input: inputs.plan = adc_move.json (track ids with per-end move flags, from the
// routing-board export).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254;
const plan = JSON.parse(inputs.plan);
const DY = plan.dy * M;
const EXTRA = { C27: [0.4 * M, 0] };
const comps = (await eda.pcb_PrimitiveComponent.getAll()).filter(c => plan.comps.includes(c.getState_Designator()));
const moved = [];
for (const c of comps) {
  const d = c.getState_Designator(), e = EXTRA[d] || [0, 0];
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: c.getState_X() + e[0], y: c.getState_Y() + DY + e[1] });
  moved.push(d);
}
const near = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by) < 0.03 * M;
const fails = []; let nt = 0;
for (const t of plan.tracks) {
  const l = await eda.pcb_PrimitiveLine.get(t.id);
  if (!l) { fails.push(t.id); continue; }
  const sx = l.getState_StartX(), sy = l.getState_StartY(), ex = l.getState_EndX(), ey = l.getState_EndY();
  const mod = {};
  for (let k = 0; k < 2; k++) {
    if (!t.move[k]) continue;
    const px = t.pts[k][0] * M, py = t.pts[k][1] * M;
    if (near(sx, sy, px, py)) mod.startY = sy + DY; else if (near(ex, ey, px, py)) mod.endY = ey + DY; else fails.push(t.id + ':' + k);
  }
  await eda.pcb_PrimitiveLine.modify(t.id, mod); nt++;
}
return { moved, tracks: nt, fails };
