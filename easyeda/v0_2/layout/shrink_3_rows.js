// East edge: spare GPIO row (locking through holes) and debug pads (bottom SMD, 2x3). Re-running replaces both.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, X0 = 24.6, P = 2.54, OFF = 0.127, PAD = 1.7, DRILL = 1.0;
const GP = ['GND', '3V3', 'GPIO1', 'GPIO2', 'GPIO21', 'GPIO48'];
const DB = ['GND', '3V3', 'UART_TX', 'UART_RX', 'EN', 'BOOT'];
const pads = await eda.pcb_PrimitivePad.getAll();
const old = pads.filter(p => /^(GPIO|DBG)_/.test(String(p.getState_PadNumber())));
if (old.length) await eda.pcb_PrimitivePad.delete(old.map(p => p.getState_PrimitiveId()));
const made = [];
for (let i = 0; i < 6; i++) {
  const x = X0 + (i % 2 ? OFF : -OFF), y = 6.35 - i * P, n = GP[i];
  const shape = i === 0 ? ['RECT', PAD * M, PAD * M, 0] : ['ELLIPSE', PAD * M, PAD * M];
  const p = await eda.pcb_PrimitivePad.create(12, 'GPIO_' + (i + 1) + '_' + n, x * M, y * M, 0, shape, n, ['ROUND', DRILL * M], 0, 0, 0, true);
  made.push([n, !!p]);
}
for (let i = 0; i < 6; i++) {
  const x = 22.3 + 2.54 * (i % 2), y = -9.6 - 2.54 * Math.floor(i / 2), n = DB[i];
  const shape = i === 0 ? ['RECT', 1.5 * M, 1.5 * M, 0] : ['ELLIPSE', 1.5 * M, 1.5 * M];
  const p = await eda.pcb_PrimitivePad.create(2, 'DBG_' + (i + 1) + '_' + n, x * M, y * M, 0, shape, n, null, 0, 0, 0, false);
  made.push([n, !!p, p ? p.getState_Layer() : null]);
}
return made;
