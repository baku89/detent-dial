// 2026-12-29: the top of the island in solid white silkscreen, so the light under the acrylic is thrown back. Disc r 14.7 (0.3 inside the ring slit),
// clear of the two LED holes, the three M1.6 screws and the motor cable slot. Beams and frame stay bare. y UP, mm. Run again after moving an LED.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, C = 0.3;
const old = (await eda.pcb_PrimitiveFill.getAll()).filter(f => f.getState_Layer() === 3).map(f => f.getState_PrimitiveId());
if (old.length) await eda.pcb_PrimitiveFill.delete(old);
const ring = p => { const q = p.map(([x, y]) => [+(x * M).toFixed(3), +(y * M).toFixed(3)]); return [...q[0], 'L', ...q.slice(1).flat(), ...q[0]]; };
const circ = (x, y, r, n) => Array.from({ length: n }, (_, k) => [x + r * Math.cos(2 * Math.PI * k / n), y + r * Math.sin(2 * Math.PI * k / n)]);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const led = s => rect(-1.85 - C, s * 10.2 - 1.65 - C, 1.85 + C, s * 10.2 + 1.65 + C);
const shape = [circ(0, 0, 14.7, 180), led(1), led(-1), rect(-10.5 - C, -3.5 - C, -7 + C, 3.5 + C), ...[[10.25, 0], [-5.13, 8.88], [-5.13, -8.88]].map(([x, y]) => circ(x, y, 1.2 + C, 48))];
const f = await eda.pcb_PrimitiveFill.create(3, eda.pcb_MathPolygon.createComplexPolygon(shape.map(ring)), undefined, undefined, 0.1 * M);
if (!f) throw new Error('not created');
const b = await eda.pcb_Primitive.getPrimitivesBBox([f.getState_PrimitiveId()]);
return { rings: shape.length, box: [b.minX, b.minY, b.maxX, b.maxY].map(v => +(v / M).toFixed(2)), src: JSON.stringify(f.getState_ComplexPolygon().getSource()).length };
