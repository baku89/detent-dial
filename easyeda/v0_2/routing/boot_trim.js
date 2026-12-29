// v0.2: SW1 (BOOT button) is gone. BOOT stays reachable at the debug port (hole 6, GND is hole 1), so no new pads.
// Trim the BOOT copper that used to run to SW1: repeatedly drop segments whose free end is not on a BOOT pad.
const NET = "BOOT", TOL = 2.5;
const anchors = [];
for (const p of await eda.pcb_PrimitivePad.getAll()) if (p.getState_Net() === NET) anchors.push([p.getState_X(), p.getState_Y()]);
for (const c of await eda.pcb_PrimitiveComponent.getAll()) for (const p of await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(c.getState_PrimitiveId())) if (p.getState_Net() === NET) anchors.push([p.getState_X(), p.getState_Y()]);
let segs = [];
for (const [k, api] of [["line", eda.pcb_PrimitiveLine], ["arc", eda.pcb_PrimitiveArc]]) for (const p of await api.getAll()) if (p.getState_Net() === NET)
  segs.push({ k, id: p.getState_PrimitiveId(), a: [p.getState_StartX(), p.getState_StartY()], b: [p.getState_EndX(), p.getState_EndY()] });
let vias = [];
for (const p of await eda.pcb_PrimitiveVia.getAll()) if (p.getState_Net() === NET) vias.push({ id: p.getState_PrimitiveId(), a: [p.getState_X(), p.getState_Y()] });
const at = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < TOL;
const anchored = (p) => anchors.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 30);
const deg = (p) => segs.filter(s => at(s.a, p) || at(s.b, p)).length;
const gone = { line: [], arc: [], via: [] };
for (let changed = true; changed;) {
  changed = false;
  for (const s of [...segs]) {
    const free = [s.a, s.b].some(p => deg(p) === 1 && !anchored(p));
    if (free) { gone[s.k].push(s.id); segs = segs.filter(x => x !== s); changed = true; }
  }
}
for (const v of vias) if (deg(v.a) < 2 && !anchored(v.a)) gone.via.push(v.id);
if (gone.line.length) await eda.pcb_PrimitiveLine.delete(gone.line);
if (gone.arc.length) await eda.pcb_PrimitiveArc.delete(gone.arc);
if (gone.via.length) await eda.pcb_PrimitiveVia.delete(gone.via);
for (const p of await eda.pcb_PrimitivePour.getAll()) await p.rebuildCopperRegion();
return { anchors: anchors.map(a => a.map(Math.round)), removed: { line: gone.line.length, arc: gone.arc.length, via: gone.via.length }, kept: segs.length };
