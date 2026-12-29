// Guide circles on the Document layer (13; not manufactured): the outline of the large knob, seen from above (2026-12-09).
// d51.0 = KnobCap_Large skirt (capL_od), d40.4 = the standard KnobCap. To remove them, delete the polylines on layer 13 (pcb_PrimitiveArc.create fails on this layer).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const M = 1 / 0.0254, out = [];
const old = (await eda.pcb_PrimitivePolyline.getAll()).filter(a => a.getState_Layer() === 13);
if (old.length) await eda.pcb_PrimitivePolyline.delete(old.map(a => a.getState_PrimitiveId()));
for (const d of [51.0, 40.4]) out.push(!!(await eda.pcb_PrimitivePolyline.create('', 13, eda.pcb_MathPolygon.createPolygon(['CIRCLE', 0, 0, d / 2 * M]), 0.15 * M, false)));
return { removed: old.length, made: out };
