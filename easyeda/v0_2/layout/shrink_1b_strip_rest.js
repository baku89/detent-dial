// Delete all copper whose both ends are on the frame (not on the island r<=15, not on a beam). Repeats until nothing is left.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 0.0254, BE = 24.3;
const zone = (x, y) => {
  x *= M; y *= M;
  if (Math.hypot(x, y) <= 15.0) return 'I';
  for (const deg of [45, 135, 225, 315]) {
    const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
    const al = x * c + y * s, pe = -x * s + y * c;
    if (al > 14 && al <= BE && Math.abs(pe) <= 2.5) return 'B';
  }
  return 'F';
};
const KEEP_VIAS = [[18.95, -15.7], [18.85, -16.5]];
const out = { rounds: [] };
for (let round = 0; round < 12; round++) {
  const L = (await eda.pcb_PrimitiveLine.getAll()).filter(l => [1, 2].includes(l.getState_Layer()) && zone(l.getState_StartX(), l.getState_StartY()) === 'F' && zone(l.getState_EndX(), l.getState_EndY()) === 'F');
  const A = (await eda.pcb_PrimitiveArc.getAll()).filter(l => [1, 2].includes(l.getState_Layer()) && zone(l.getState_StartX(), l.getState_StartY()) === 'F' && zone(l.getState_EndX(), l.getState_EndY()) === 'F');
  const V = (await eda.pcb_PrimitiveVia.getAll()).filter(v => zone(v.getState_X(), v.getState_Y()) === 'F' && !KEEP_VIAS.some(k => Math.hypot(v.getState_X() * M - k[0], v.getState_Y() * M - k[1]) < 0.1));
  out.rounds.push([L.length, A.length, V.length]);
  if (!L.length && !A.length && !V.length) break;
  for (const l of L) { try { await eda.pcb_PrimitiveLine.delete([l.getState_PrimitiveId()]); } catch (e) {} }
  for (const l of A) { try { await eda.pcb_PrimitiveArc.delete([l.getState_PrimitiveId()]); } catch (e) {} }
  for (const l of V) { try { await eda.pcb_PrimitiveVia.delete([l.getState_PrimitiveId()]); } catch (e) {} }
}
out.left = { lines: (await eda.pcb_PrimitiveLine.getAll()).length, arcs: (await eda.pcb_PrimitiveArc.getAll()).length, vias: (await eda.pcb_PrimitiveVia.getAll()).length };
return out;
