// Debug port: six PCB-only through-hole pads (no part, not in BOM), 2.54 mm pitch, SparkFun-style "locking" footprint:
// holes alternately offset 0.127 mm (0.005 in) sideways so a plain 1x6 male pin header snaps in by friction from either side.
// Order from the top: 1 GND (square), 2 3V3, 3 UART_TX, 4 UART_RX, 5 EN, 6 BOOT. Vertical column below-left of the NE M3 hole, left of the vertical bottom-silk URL (x 28.4..30.6). Bottom-silk legends (the old TP labels, by id) end 0.35 mm left of each pad.
// Re-running replaces the pads (pad numbers DBG_*). Also removes the XH J3 that was imported and then dropped.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254;
// Column centred on y=15.2, the centre of the vertical URL legend on the right edge (moved down 3.45 mm on 2026-12-07).
const X0 = 27.0, Y0 = 21.55, P = 2.54, OFF = 0.127, PAD = 1.7, DRILL = 1.0;
const NETS = ['GND', '3V3', 'UART_TX', 'UART_RX', 'EN', 'BOOT'];
const j3 = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J3');
if (j3) await eda.pcb_PrimitiveComponent.delete([j3.getState_PrimitiveId()]);
const old = (await eda.pcb_PrimitivePad.getAll()).filter(p => String(p.getState_PadNumber()).startsWith('DBG_'));
if (old.length) await eda.pcb_PrimitivePad.delete(old.map(p => p.getState_PrimitiveId()));
const made = [];
for (let i = 0; i < 6; i++) {
  const x = X0 + (i % 2 ? OFF : -OFF), y = Y0 - i * P;
  const shape = i === 0 ? ['RECT', PAD * M, PAD * M, 0] : ['ELLIPSE', PAD * M, PAD * M];
  const p = await eda.pcb_PrimitivePad.create(12, 'DBG_' + (i + 1) + '_' + NETS[i], x * M, y * M, 0, shape, NETS[i], ['ROUND', DRILL * M], 0, 0, 0, true);
  made.push([NETS[i], +x.toFixed(3), +y.toFixed(3), !!p]);
}
const LBL = { GND: "999bd930ce24f7c4", "3V3": "a48cc79480c929a7", UART_TX: "906f61552b81d02e", UART_RX: "cfa0a19a8390dfb1", EN: "ce9c8d6ce1e7f54c", BOOT: "17303a70d068d3e4" };
for (let i = 0; i < 6; i++) {   // label's right end 0.35 mm left of its pad
  try {
    const id = LBL[NETS[i]], px = X0 + (i % 2 ? OFF : -OFF);
    await eda.pcb_PrimitiveString.modify(id, { y: (Y0 - i * P) * M, rotation: 180 });   // read with the USB edge away
    const b = await eda.pcb_Primitive.getPrimitivesBBox([id]), w = (b.maxX - b.minX) / M;
    await eda.pcb_PrimitiveString.modify(id, { x: (px - PAD / 2 - 0.35 - w / 2) * M });
  } catch (e) {}
}
return { removedJ3: !!j3, made };
