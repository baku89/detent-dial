// Writes the planner's routes for the 60 mm, 4-layer board (routing/final60_mil.json: mil, y up; layer 1 top, 2 bottom, 16 Inner2).
// Run in chunks: set FROM/TO (index into segs then vias) at the top. Inner1 is left for the GND plane.
const FROM = Number(inputs.from), TO = 1e9;
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const d = JSON.parse(inputs.routes);
const all = d.vias.map(v => ['v', v]).concat(d.segs.map(s => ['s', s]));   // vias first: lines drawn before their via were reported as disconnected
let ok = 0; const bad = []; const t0 = Date.now();
let i = FROM;
for (; i < Math.min(TO, all.length); i++) {
  if (Date.now() - t0 > 40000) break;
  const [k, a] = all[i];
  const r = k === 's' ? await eda.pcb_PrimitiveLine.create(a[0], a[1], a[2], a[3], a[4], a[5], a[6], false)
                      : await eda.pcb_PrimitiveVia.create(a[0], a[1], a[2], 11.811, 19.685);
  if (r) ok++; else bad.push(i);
}
return { next: i, total: all.length, ok, bad, ms: Date.now() - t0 };
