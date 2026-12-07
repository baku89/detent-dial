// Spare-GPIO breakout (2026-12-07): mirror of the debug port on the left edge.
// Left column (centred on y=15.2 like the debug port, see debug_lock_pads.js): six PCB-only through-hole pads, same locking 1x6 footprint as debug_lock_pads.js mirrored about x=0
// (x=-27.0, holes alternately offset 0.127 mm), from the top: GND (square), 3V3, GPIO33, GPIO34, GPIO35, GPIO36.
// (Top-edge single pads for GPIO26/GPIO37 were tried and dropped on 2026-12-07: they looked in the way.)
// The GPIO nets come from wires on U6 pins 26/28/29/31/32/33 on the MCU sheet.
// Legends on the bottom silk like the debug labels (copied font, rotation 180, read with the USB edge away), on the inner side.
// Re-running replaces the pads (pad numbers GPIO_*) and the legends (found by text).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254;
const X0 = -27.0, Y0 = 21.55, P = 2.54, OFF = 0.127, PAD = 1.7, DRILL = 1.0, GAP = 0.35;
const COL = ['GND', '3V3', 'GPIO33', 'GPIO34', 'GPIO35', 'GPIO36'];
const TOPP = [];
const LABEL = n => n.startsWith('GPIO') ? 'IO' + n.slice(4) : n;
const old = (await eda.pcb_PrimitivePad.getAll()).filter(p => String(p.getState_PadNumber()).startsWith('GPIO_'));
if (old.length) await eda.pcb_PrimitivePad.delete(old.map(p => p.getState_PrimitiveId()));
const ref = await eda.pcb_PrimitiveString.get('999bd930ce24f7c4');   // the debug port's GND legend
const F = { font: ref.getState_FontFamily(), size: ref.getState_FontSize(), lw: ref.getState_LineWidth(), layer: ref.getState_Layer() };
const want = new Set([...COL.map(LABEL), ...TOPP.map(t => LABEL(t[0]))]);
const oldS = (await eda.pcb_PrimitiveString.getAll()).filter(s => s.getState_Layer() === F.layer && ((want.has(s.getState_Text()) && s.getState_X() / M < -20) || /^IO(26|37)$/.test(s.getState_Text())));
if (oldS.length) await eda.pcb_PrimitiveString.delete(oldS.map(s => s.getState_PrimitiveId()));
const made = [];
async function legend(text, xEdge, y, side) {   // side +1: text starts at xEdge going +x; -1: ends at xEdge
  const s = await eda.pcb_PrimitiveString.create(F.layer, xEdge * M, y * M, text, F.font, F.size, F.lw, 5, 180, false, 0, false, false);
  const id = s.getState_PrimitiveId(); const b = await eda.pcb_Primitive.getPrimitivesBBox([id]); const w = (b.maxX - b.minX) / M;
  const cy = (b.maxY + b.minY) / 2 / M;
  await eda.pcb_PrimitiveString.modify(id, { x: (xEdge + side * w / 2) * M, y: (y + (y - cy)) * M });
  return id;
}
for (let i = 0; i < 6; i++) {
  const x = X0 + (i % 2 ? -OFF : OFF), y = Y0 - i * P, n = COL[i];
  const shape = i === 0 ? ['RECT', PAD * M, PAD * M, 0] : ['ELLIPSE', PAD * M, PAD * M];
  const p = await eda.pcb_PrimitivePad.create(12, 'GPIO_' + (i + 1) + '_' + n, x * M, y * M, 0, shape, n, ['ROUND', DRILL * M], 0, 0, 0, true);
  await legend(LABEL(n), x + PAD / 2 + GAP, y, +1);
  made.push([n, +x.toFixed(3), +y.toFixed(3), !!p]);
}
for (const [n, x, y] of TOPP) {
  const p = await eda.pcb_PrimitivePad.create(12, 'GPIO_T_' + n, x * M, y * M, 0, ['ELLIPSE', PAD * M, PAD * M], n, ['ROUND', DRILL * M], 0, 0, 0, true);
  await legend(LABEL(n), x - Math.sign(x) * (PAD / 2 + GAP), y, -Math.sign(x));
  made.push([n, x, y, !!p]);
}
return { font: F, made };
