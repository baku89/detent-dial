const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const OLD = '39edd7c9e54ba529';
const old = await eda.pcb_PrimitivePolyline.get(OLD);
if (!old) throw new Error('old slot not found');
const src = old.getState_Polygon().getSource().filter(v => typeof v === 'number');
let sx = 0, sy = 0; for (let i = 0; i < src.length; i += 2) { sx += src[i]; sy += src[i+1]; }
const c = [sx / (src.length/2) * 0.0254, sy / (src.length/2) * 0.0254];
if (Math.abs(c[0] - 6.19) > 0.3 || Math.abs(c[1] + 6.19) > 0.3) throw new Error('unexpected slot center ' + c);
await eda.pcb_PrimitivePolyline.delete(OLD);
const p = await eda.pcb_PrimitivePolyline.create('', 11, eda.pcb_MathPolygon.createPolygon([383.86, -137.8, "L", 305.12, -137.8, 299.36, -137.23, 293.82, -135.55, 288.71, -132.82, 284.24, -129.15, 280.57, -124.67, 277.84, -119.57, 276.16, -114.03, 275.59, -108.27, 275.59, 108.27, 276.16, 114.03, 277.84, 119.57, 280.57, 124.67, 284.24, 129.15, 288.71, 132.82, 293.82, 135.55, 299.36, 137.23, 305.12, 137.8, 383.86, 137.8, 389.62, 137.23, 395.16, 135.55, 400.26, 132.82, 404.74, 129.15, 408.41, 124.67, 411.14, 119.57, 412.82, 114.03, 413.39, 108.27, 413.39, -108.27, 412.82, -114.03, 411.14, -119.57, 408.41, -124.67, 404.74, -129.15, 400.26, -132.82, 395.16, -135.55, 389.62, -137.23, 383.86, -137.8]), 5, false);
const M = 1/0.0254;
const moves = { '0c7c03f56ef800b6': [-10.25, 0], 'abb6d08a90fcdbba': [5.125, 8.877], '0ede35e39c92b40a': [5.125, -8.877],
  'd1790ebfc4241278': [18.0, 7.8], '9971ab4537b6a1bb': [20.8, 7.8], 'a4499673127d0d91': [23.6, 7.8] };
for (const [id, [x, y]] of Object.entries(moves)) await eda.pcb_PrimitivePad.modify(id, { x: x * M, y: y * M });
return { oldCenter: c, newSlot: p && p.getState_PrimitiveId() };