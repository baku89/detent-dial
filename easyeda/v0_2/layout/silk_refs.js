// Part numbers on the silkscreen, for repair (2026-12-28). Geist 40 mil. Every text reads upright when the board edge it belongs to is held at the bottom: y > 0 rot 180, y < 0 rot 0, x < 0 rot 90, x > 0 rot 270.
// The strain gauges are labelled per beam, parallel to it.
// Rows of parts share one label ("R11-R14"), in reading order for that orientation ("C4 C5"; that one is set by hand too). Positions come from tools/silk_refs_place.py (pads, bodies, slots, vias and texts avoided).
// U8, C40, C38, C39, LED1 and LED2 (all on the island) are set by hand, the last four symmetric about the center (not from the tool): keep them when the table is regenerated.
// Run after silk_text.js, which deletes every string. [text, layer (3 top, 4 bottom), x, y, rotation], mm, y UP. Nothing on the top.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const MM = 1 / 0.0254, bad = [];
const T = [
  ["C1", 4, 14.85, 26.42, 180],
  ["C10", 4, -16.52, -9.52, 90],
  ["C11", 4, -19.54, -7.85, 90],
  ["C12", 4, -25.92, -7.9, 90],
  ["C13", 4, -24.94, -18.22, 90],
  ["C14", 4, -26.14, -15.59, 90],
  ["C15", 4, -8.94, -17.16, 0],
  ["C16-C18", 4, -18.2, -24.51, 0],
  ["C19", 4, -20.14, -26.41, 0],
  ["C2", 4, 12.36, 24.54, 180],
  ["C20", 4, -0.27, -25.46, 0],
  ["C21", 4, 6.36, -20.36, 0],
  ["C22", 4, 2.44, -19.46, 0],
  ["C23", 4, 4.36, -21.86, 0],
  ["C24", 4, 7.16, -23.56, 0],
  ["C25", 4, 7.14, -25.06, 0],
  ["C26", 4, 14.5, -25.86, 0],
  ["C27", 4, 14.37, -23.85, 0],
  ["C28 R16", 4, 25.51, -8.68, 270],
  ["C29 C30", 4, 22.36, -8.81, 270],
  ["C3", 4, 8.76, 23.94, 180],
  ["C31-C34", 4, 24.06, 11.27, 270],
  ["C35 C36", 4, 21.33, 13.57, 270],
  ["C37", 4, 19.56, 4.89, 270],
  ["C38", 4, -0.35, 7.08, 180],
  ["C39", 4, 0.35, -7.08, 0],
  ["C4 C5", 4, -6.4, 27.1, 180],
  ["C40", 4, -5.75, -1.9, 90],
  ["C6", 4, -23.44, 10.7, 90],
  ["C7", 4, -22.08, -4.31, 90],
  ["C8", 4, -24.48, -7.46, 90],
  ["C9", 4, -17.22, -4.83, 90],
  ["D1", 4, -22.27, 8.65, 90],
  ["D2", 4, 8.38, 20.37, 180],
  ["FB1", 4, 19.23, 7.56, 270],
  ["J1", 4, 0.4, 22.17, 180],
  ["J2", 4, -26.37, 5.92, 90],
  ["LED1", 4, 0, -12.9, 0],
  ["LED2", 4, 0, 12.9, 180],
  ["R1", 4, 1.85, 21.14, 180],
  ["R10", 4, -22.99, -18.26, 90],
  ["R11-R14", 4, -13.27, -21.01, 0],
  ["R15", 4, 8.63, -21.26, 0],
  ["R2", 4, -1.77, 21.14, 180],
  ["R20-R21", 4, -21.75, -21.75, 315],
  ["R22-R23", 4, -21.75, 21.75, 45],
  ["R24-R25", 4, 21.75, 21.75, 315],
  ["R26-R27", 4, 21.75, -21.75, 45],
  ["R3", 4, -17.17, 24.59, 180],
  ["R4", 4, -17.17, 25.99, 180],
  ["R5", 4, -23.69, 6.23, 90],
  ["R6 R7", 4, -11.39, 20.99, 180],
  ["R8", 4, -8.66, 19.54, 180],
  ["R9", 4, -22.55, 16.61, 90],
  ["U1", 4, -7.73, 21.79, 180],
  ["U2", 4, 5.98, 25.98, 180],
  ["U3", 4, -13.16, 24.07, 180],
  ["U4", 4, -25.67, 10.96, 90],
  ["U5", 4, -23.07, -14.43, 90],
  ["U6", 4, -10.21, -22.79, 0],
  ["U7", 4, 8.08, -26.38, 0],
  ["U8", 4, 0, 3.5, 180],
  ["U9", 4, 20.08, 0.0, 270],
  ["X1", 4, 0.75, -24.13, 0]
];
const old = (await eda.pcb_PrimitiveString.getAll()).filter(s => /^(U|C|R|J|D|X|LED|FB)\d/.test(s.getState_Text())).map(s => s.getState_PrimitiveId());
if (old.length) await eda.pcb_PrimitiveString.delete(old);
for (const [t, l, x, y, r] of T) if (!(await eda.pcb_PrimitiveString.create(l, x * MM, y * MM, t, 'Geist', 40, 6, 5, r, false, 0, false, false))) bad.push(t);
return { made: T.length - bad.length, bad, strings: (await eda.pcb_PrimitiveString.getAll()).length };
