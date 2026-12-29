// 2026-12-28: two LEDs on the island (0, -9) and (0, 9) with their own ground net LED_GND. It leaves the island on the top-left beam and
// meets GND only at R30 (0 ohm) on the frame near J1, so no LED current flows in the ground of the strain gauges.
// Also: port row down to six holes (GND, 3V3, TX, RX, GPIO1, GPIO2), BOOT + GND as two pads on the back to short with tweezers.
// inputs.r = led_gnd_2leds.json (mm, y DOWN as in export_pcb_routing_board; negated here). Vias before lines.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, R = JSON.parse(inputs.r), out = { bad: [] }, LY = { TOP: 1, BOTTOM: 2, INNER_2: 16 };
const L = new Set(await eda.pcb_PrimitiveLine.getAllPrimitiveId()), V = new Set(await eda.pcb_PrimitiveVia.getAllPrimitiveId());
const dl = R.delete.filter(i => L.has(i)), dv = R.delete.filter(i => V.has(i));
out.del = [R.delete.length, dl.length, dv.length];
if (dl.length + dv.length !== R.delete.length) throw new Error('unknown ids ' + JSON.stringify(R.delete.filter(i => !L.has(i) && !V.has(i))));
await eda.pcb_PrimitiveLine.delete(dl); await eda.pcb_PrimitiveVia.delete(dv);
const r = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'R30').getState_PrimitiveId();
await eda.pcb_PrimitiveComponent.modify(r, { x: R.r30[0] * M, y: -R.r30[1] * M, rotation: 0 });
const NEW = { PORT_2_GND: 'PORT_1_GND', PORT_3_3V3: 'PORT_2_3V3', PORT_4_UART_TX: 'PORT_3_UART_TX', PORT_5_UART_RX: 'PORT_4_UART_RX', PORT_6_GPIO1: 'PORT_5_GPIO1', PORT_7_GPIO2: 'PORT_6_GPIO2' };
const pads = await eda.pcb_PrimitivePad.getAll(), num = p => String(p.getState_PadNumber());
const gone = pads.filter(p => /^PORT_(1_BOOT|8_GPIO9|9_GPIO17)$/.test(num(p))); out.gone = gone.map(num);
await eda.pcb_PrimitivePad.delete(gone.map(p => p.getState_PrimitiveId()));
for (const p of pads) if (NEW[num(p)]) await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { padNumber: NEW[num(p)] });
for (const [n, net, x] of [['BOOT_1', 'BOOT', 1.4], ['BOOT_2_GND', 'GND', 2.8]]) if (!(await eda.pcb_PrimitivePad.create(2, n, x * M, -29.1 * M, 0, ['ELLIPSE', 1.0 * M, 1.0 * M], net))) out.bad.push(n);
for (const [n, x, y] of R.vias) if (!(await eda.pcb_PrimitiveVia.create(n, x * M, -y * M, 0.3 * M, 0.5 * M))) out.bad.push(['v', n, x, y]);
for (const [n, l, w, a, b, c, e] of R.lines) { if (Math.hypot(a - c, b - e) < 0.004) continue; if (!(await eda.pcb_PrimitiveLine.create(n, LY[l], a * M, -b * M, c * M, -e * M, w * M))) out.bad.push(['l', n, l, a, b, c, e]); }
out.pours = []; for (const p of await eda.pcb_PrimitivePour.getAll()) out.pours.push(!!(await p.rebuildCopperRegion()));
out.port = (await eda.pcb_PrimitivePad.getAll()).map(p => [num(p), p.getState_Net()]).filter(p => /^(PORT|BOOT)/.test(p[0]));
return out;
