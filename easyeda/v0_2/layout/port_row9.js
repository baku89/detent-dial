// One 1x9 "locking" through-hole row on the right edge (2026-12-09): BOOT, GND (square), 3V3, UART_TX, UART_RX, GPIO1, GPIO2, GPIO9, GPIO17, centred on y = 0.
// Replaces the 1x6 GPIO row and the six bottom-side debug pads. SW1 is gone: BOOT sits next to GND so a jumper across the two enters download mode.
// 2.54 mm pitch, holes alternately offset 0.127 mm, hole 1.0, pad 1.7, centre line x = 28.5 mm. Positions from routing/final60_mil.json (mil, y up).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, PAD = 1.7, DRILL = 1.0;
const rows = JSON.parse(inputs.routes).pads;
const old = (await eda.pcb_PrimitivePad.getAll()).filter(p => /^(GPIO_|DBG_|PORT_)/.test(String(p.getState_PadNumber())));
const removed = old.map(p => String(p.getState_PadNumber()));
if (old.length) await eda.pcb_PrimitivePad.delete(old.map(p => p.getState_PrimitiveId()));
const made = [];
for (let i = 0; i < rows.length; i++) {
  const [num, net0, x, y] = rows[i]; const net = net0 === 'GPIO48' ? 'GPIO17' : net0;
  const shape = net === 'GND' ? ['RECT', PAD * M, PAD * M, 0] : ['ELLIPSE', PAD * M, PAD * M];
  const p = await eda.pcb_PrimitivePad.create(12, num, x, y, 0, shape, net, ['ROUND', DRILL * M], 0, 0, 0, true);
  made.push([i + 1, net, +(x / M).toFixed(3), +(y / M).toFixed(3), !!p]);
}
return { removed, made };
