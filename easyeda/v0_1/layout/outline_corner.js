// Replace the outer board outline (corner R3.5, concentric with the M3 corner screws).
// The point list is closed explicitly (last point = first point); without it EasyEDA leaves a gap.
// Finds the outline polyline on layer 11 that spans the whole board and swaps it; slits/slot stay.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const all = await eda.pcb_PrimitivePolyline.getAll(undefined, 11);
let outer = null, best = 0;
for (const p of all) {
  const b = await eda.pcb_Primitive.getPrimitivesBBox([p.getState_PrimitiveId()]);
  const span = b.maxX - b.minX;
  if (span > best) { best = span; outer = p; }
}
if (!outer || best * 0.0254 < 60) throw new Error('outer outline not found');
const oldId = outer.getState_PrimitiveId();
await eda.pcb_PrimitivePolyline.delete(oldId);
const p = await eda.pcb_PrimitivePolyline.create('', 11, eda.pcb_MathPolygon.createPolygon([1161.42, -1299.21, "L", -1161.42, -1299.21, -1174.93, -1298.55, -1188.3, -1296.56, -1201.42, -1293.28, -1214.15, -1288.72, -1226.37, -1282.94, -1237.97, -1275.99, -1248.83, -1267.93, -1258.85, -1258.85, -1267.93, -1248.83, -1275.99, -1237.97, -1282.94, -1226.37, -1288.72, -1214.15, -1293.28, -1201.42, -1296.56, -1188.3, -1298.55, -1174.93, -1299.21, -1161.42, -1299.21, 1161.42, -1298.55, 1174.93, -1296.56, 1188.3, -1293.28, 1201.42, -1288.72, 1214.15, -1282.94, 1226.37, -1275.99, 1237.97, -1267.93, 1248.83, -1258.85, 1258.85, -1248.83, 1267.93, -1237.97, 1275.99, -1226.37, 1282.94, -1214.15, 1288.72, -1201.42, 1293.28, -1188.3, 1296.56, -1174.93, 1298.55, -1161.42, 1299.21, 1161.42, 1299.21, 1174.93, 1298.55, 1188.3, 1296.56, 1201.42, 1293.28, 1214.15, 1288.72, 1226.37, 1282.94, 1237.97, 1275.99, 1248.83, 1267.93, 1258.85, 1258.85, 1267.93, 1248.83, 1275.99, 1237.97, 1282.94, 1226.37, 1288.72, 1214.15, 1293.28, 1201.42, 1296.56, 1188.3, 1298.55, 1174.93, 1299.21, 1161.42, 1299.21, -1161.42, 1298.55, -1174.93, 1296.56, -1188.3, 1293.28, -1201.42, 1288.72, -1214.15, 1282.94, -1226.37, 1275.99, -1237.97, 1267.93, -1248.83, 1258.85, -1258.85, 1248.83, -1267.93, 1237.97, -1275.99, 1226.37, -1282.94, 1214.15, -1288.72, 1201.42, -1293.28, 1188.3, -1296.56, 1174.93, -1298.55, 1161.42, -1299.21]), 5, false);
return { oldId, newId: p && p.getState_PrimitiveId(), outlineCount: (await eda.pcb_PrimitivePolyline.getAll(undefined, 11)).length };
