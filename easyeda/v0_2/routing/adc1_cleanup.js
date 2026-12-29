// v0.2, single ADC: fix the copper after the schematic change. Units are mil (native API), y up, board already rotated 180 deg.
// 1. Delete everything on the nets that no longer exist (REF_MID, ADC_CS2, ADC_DRDY2).
// 2. North and south half bridges are flipped (outer resistor to GND, island resistor to EXC_P):
//    - delete the bottom EXC_P stub into R20.1 / R24.1 and the bottom GND stub from R21.2 / R25.2 to its via
//    - extend the EXC_P lane along the beam (2 mm off the centreline, mirror of the MID lane) to R21.2 / R25.2
//    - connect R20.1 / R24.1 along the centreline, under the resistor body, to the GND via at the beam end
const DEAD = ["REF_MID", "ADC_CS2", "ADC_DRDY2"];
const BOTTOM = 2, W = 9.843;
const beams = [-1, 1].map(s => ({
  delExc: [s * 585, s * 551, s * 624, s * 512],
  delGnd: [s * 349, s * 349, s * 295, s * 295],
  add: [
    ["EXC_P", s * 624, s * 512, s * 404.9, s * 292.9],
    ["EXC_P", s * 404.9, s * 292.9, s * 348.9, s * 348.9],
    ["GND", s * 568.9, s * 568.9, s * 668, s * 668],
  ],
}));
const same = (p, a) => {
  const b = [p.getState_StartX(), p.getState_StartY(), p.getState_EndX(), p.getState_EndY()];
  const d = (i, j) => Math.hypot(b[i] - a[j], b[i + 1] - a[j + 1]);
  return (d(0, 0) < 3 && d(2, 2) < 3) || (d(0, 2) < 3 && d(2, 0) < 3);
};
const del = { line: [], arc: [], via: [] }, log = [];
for (const [k, api] of [["line", eda.pcb_PrimitiveLine], ["arc", eda.pcb_PrimitiveArc]]) {
  for (const p of await api.getAll()) {
    const n = p.getState_Net();
    let hit = DEAD.includes(n);
    if (k === "line" && p.getState_Layer() === BOTTOM) for (const b of beams) {
      if ((n === "EXC_P" && same(p, b.delExc)) || (n === "GND" && same(p, b.delGnd))) { hit = true; log.push([n, b.delExc[0] < 0 ? "N" : "S"]); }
    }
    if (hit) del[k].push(p.getState_PrimitiveId());
  }
}
for (const p of await eda.pcb_PrimitiveVia.getAll()) if (DEAD.includes(p.getState_Net())) del.via.push(p.getState_PrimitiveId());
if (log.length !== 4) return { error: "expected 4 beam stubs", log };
if (del.line.length) await eda.pcb_PrimitiveLine.delete(del.line);
if (del.arc.length) await eda.pcb_PrimitiveArc.delete(del.arc);
if (del.via.length) await eda.pcb_PrimitiveVia.delete(del.via);
let created = 0;
for (const b of beams) for (const [net, x1, y1, x2, y2] of b.add) { await eda.pcb_PrimitiveLine.create(net, BOTTOM, x1, y1, x2, y2, W); created++; }
return { deleted: { line: del.line.length, arc: del.arc.length, via: del.via.length }, stubs: log, created };
