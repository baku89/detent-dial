// 2026-12-28: after j2_out27.js. Direct-solder pads MA, MB, MC as close to J2 as they go (user's decision): x = -21.0 -> -22.1.
// Pad edge -23.35, J2 mating face about -23.55. The three phase vias move into the gaps between the pads. Native coordinates, y up.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, n = (a, b) => Math.abs(a / M - b) < 0.03, out = {};
const lines = (await eda.pcb_PrimitiveLine.getAll()).filter(l => /^MOT_[ABC]$/.test(l.getState_Net()));
const P = l => [l.getState_StartX(), l.getState_StartY(), l.getState_EndX(), l.getState_EndY()].map(v => v / M);
const V0 = [['MOT_A', -23.4, 0.7], ['MOT_B', -22.3, -0.6], ['MOT_C', -23, -1.9]];
const box = (x, y) => x > -28.7 && x < -20.5 && y > -2.7 && y < 2.7;
const bot = lines.filter(l => { const p = P(l); return l.getState_Layer() === 2 && box(p[0], p[1]) && box(p[2], p[3]); });
const up = lines.filter(l => { const p = P(l); return l.getState_Layer() !== 2 && V0.some(([k, x, y]) => l.getState_Net() === k && ((n(p[0] * M, x) && n(p[1] * M, y)) || (n(p[2] * M, x) && n(p[3] * M, y)))); });
const vias = (await eda.pcb_PrimitiveVia.getAll()).filter(v => V0.some(([k, x, y]) => v.getState_Net() === k && n(v.getState_X(), x) && n(v.getState_Y(), y)));
const pads = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^M[ABC]$/.test(String(p.getState_PadNumber())));
out.found = [bot.length, up.map(l => [l.getState_Net(), l.getState_Layer(), ...P(l).map(v => +v.toFixed(2))]), vias.length, pads.length];
if (bot.length !== 9 || up.length !== 3 || vias.length !== 3 || pads.length !== 3) throw new Error('unexpected ' + JSON.stringify(out.found));
await eda.pcb_PrimitiveLine.delete([...bot, ...up].map(l => l.getState_PrimitiveId()));
await eda.pcb_PrimitiveVia.delete(vias.map(v => v.getState_PrimitiveId()));
for (const p of pads) await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { x: -22.1 * M });
out.made = [];
for (const [k, x, y] of [['MOT_A', -23.4, 1.25], ['MOT_B', -22.3, -1.25], ['MOT_C', -23, -1.25]]) out.made.push(!!(await eda.pcb_PrimitiveVia.create(k, x * M, y * M, 0.3 * M, 0.5 * M)));
const T = [
  ['MOT_A', 2, [[-28.551, 1.25], [-23.4, 1.25], [-22.1, 2.5]]], ['MOT_A', 1, [[-23.4, 1.25], [-23.7, 0.95], [-23.7, 0.4]]],
  ['MOT_B', 2, [[-28.551, 0], [-22.1, 0]]], ['MOT_B', 2, [[-22.3, -1.25], [-22.3, 0]]], ['MOT_B', 1, [[-22.3, -1.25], [-22.3, -7.9]]],
  ['MOT_C', 2, [[-28.551, -1.25], [-23.4, -1.25], [-22.1, -2.5]]], ['MOT_C', 2, [[-23.4, -1.25], [-23, -1.25]]], ['MOT_C', 16, [[-23, -1.25], [-23, -8.8]]]];
for (const [k, ly, Q] of T) for (let i = 1; i < Q.length; i++) out.made.push(!!(await eda.pcb_PrimitiveLine.create(k, ly, Q[i - 1][0] * M, Q[i - 1][1] * M, Q[i][0] * M, Q[i][1] * M, 0.4 * M)));
out.pours = [];
for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
