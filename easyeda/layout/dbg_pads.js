// Move the six debug pads (TP_*) to the top side, round, 2.54 pitch, on the upper hole line (y = +29.5),
// left of the ESP32: nothing above its antenna area (x = 5.15..10.25), and the bottom side right behind
// the pads is free, so the legend sits there (silk_edge_type.js). Order seen from the top, left to right.
const MM = 1 / 0.0254;
const order = ['EN', 'BOOT', '3V3', 'GND', 'UART_TX', 'UART_RX'];
const X0 = -24.48;
const moved = [];
for (const p of await eda.pcb_PrimitivePad.getAll()) {
  const i = order.indexOf(p.getState_Net());
  if (String(p.getState_PadNumber()).startsWith('TP') && i >= 0) {
    await eda.pcb_PrimitivePad.modify(p.getState_PrimitiveId(), { layer: 1, x: (X0 + 2.54 * i) * MM, y: 29.5 * MM });
    moved.push(p.getState_PadNumber());
  }
}
return moved;
