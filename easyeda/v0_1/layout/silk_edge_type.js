// Edge typography on the BOTTOM silkscreen, Geist Regular 1.7 mm (stem ~0.146 mm, JLC silk minimum ~0.15).
// Each phrase sits on a line joining two M2 holes (x or y = +-29.5), in the gaps between bottom-side parts
// (checked against the placement bodies and the M3 head/nut keepout, r = 3.5 mm around each corner screw).
// License line (upper hole line, right of the ESP32; moved there when the motor driver went down): the board itself is CERN-OHL-S-2.0 (decided 2026-12-06). SmartKnob's notices and the upstream
// exception go in the LICENSE file and on the published page. Bottom-layer text is mirrored by EasyEDA itself.
// Reading orientation (2026-12-07): the board is read from below with the USB-C edge AWAY from the reader (the USB
// plug faces the back of the desk). Horizontal phrases are therefore rot 180. Seen that way the left line (x = -29.5,
// rot 270) reads bottom to top and the right line (x = +29.5, rot 90) top to bottom, letter tops facing outward.
// "Detent" and "Dial" are split around the USB-C, symmetric at x = +-22.5; "Detent" is on the -x side so that it
// comes first when read this way. "v0.1" mirrors the license on the upper hole line.
// The debug port legend is not made here: debug_lock_pads.js moves those labels next to the locking holes.
// Removes every earlier credit/legend string on either silkscreen.
const MM = 1 / 0.0254, S = 1.7 * MM, LW = 0.153 * MM, FONT = 'Geist';
await eda.sys_FontManager.addFont(FONT);
const ITEMS = [["C", "Based on SmartKnob", -29.5, 17.1, 270], ["D", "by Scott Bezek", -29.5, -19.6, 270], ["E", "baku89.com/detent-dial", 29.5, 15.2, 90], ["F", "CERN-OHL-S-2.0", 18.1, 29.5, 180], ["V", "v0.1", -18.1, 29.5, 180], ["I1", "Detent", -22.5, -29.5, 180], ["I2", "Dial", 22.5, -29.5, 180]];
const old = (await eda.pcb_PrimitiveString.getAll()) || [];
const oldIds = old.filter(s => /SmartKnob|scottbez1|CC BY|CERN|Bezek|Detent|Dial|baku89|2026|^v\d/.test(s.getState_Text()) || ITEMS.some(it => it[1] === s.getState_Text()))
  .map(s => s.getState_PrimitiveId());
if (oldIds.length) await eda.pcb_PrimitiveString.delete(oldIds);
const out = {};
for (const [key, text, x, y, rot] of ITEMS) {
  const s = await eda.pcb_PrimitiveString.create(4, x * MM, y * MM, text, FONT, S, LW, 5, rot, false, 0, false, false);
  const b = await eda.pcb_Primitive.getPrimitivesBBox([s.getState_PrimitiveId()]);
  out[key] = [b.minX, b.minY, b.maxX, b.maxY].map(v => +(v * 0.0254).toFixed(2));
}
return { removed: oldIds.length, out };
