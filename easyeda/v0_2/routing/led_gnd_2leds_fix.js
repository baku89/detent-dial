// 2026-12-28: after led_gnd_2leds.js. Redraws LED_GND, LED_D2 and one VSYS run with the true diameter of the older vias (0.61 mm). inputs.r = led_gnd_2leds_fix.json
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = JSON.parse(inputs.r), out = { bad: [] }, LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 };
const L = new Set(await eda.pcb_PrimitiveLine.getAllPrimitiveId()), V = new Set(await eda.pcb_PrimitiveVia.getAllPrimitiveId());
const dl = R.delete.filter(i => L.has(i)), dv = R.delete.filter(i => V.has(i));
out.del = [R.delete.length, dl.length, dv.length];
if (dl.length + dv.length !== R.delete.length) throw new Error('unknown ids ' + JSON.stringify(R.delete.filter(i => !L.has(i) && !V.has(i))));
await eda.pcb_PrimitiveLine.delete(dl); await eda.pcb_PrimitiveVia.delete(dv);
for (const [n, x, y] of R.vias) if (!(await eda.pcb_PrimitiveVia.create(n, x * M, -y * M, 0.3 * M, 0.5 * M))) out.bad.push(['v', n, x, y]);
for (const [n, l, w, a, b, c, e] of R.lines) { if (Math.hypot(a - c, b - e) < 0.004) continue; if (!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, c * M, -e * M, w * M))) out.bad.push(['l', n, l, a, b, c, e]); }
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
return out;
