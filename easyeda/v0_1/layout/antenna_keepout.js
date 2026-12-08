// Copper keepout for the ESP32-S3-MINI-1 PCB antenna (all layers: no tracks, fills or pours).
// Datasheet v1.7 Fig. 10-1/11-1: antenna area = 5.05 mm at the module end -> x = 5.2..10.25 here. The feed is at the
// pin-1 end (bottom end, y ~ 16.6); the open end points off the top edge. The zone covers the antenna area, 2 mm past
// the feed end, and the frame to its right (no route may cross between the module and the NE beam slit anyway),
// stopping short of R20, LED3/C24 and the M3 pad. Re-running replaces the previous zone (same name).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const MM = 1 / 0.0254, NAME = 'ANTENNA_KEEPOUT';
const KO = [[5.2, 14.4], [10.0, 14.4], [13.6, 19.3], [16.2, 22.2], [17.3, 24.0], [22.5, 25.0], [25.8, 25.0], [25.8, 33.5], [5.2, 33.5], [5.2, 14.4]];
for (const r of (await eda.pcb_PrimitiveRegion.getAll()) || []) if (r.getState_RegionName?.() === NAME) await eda.pcb_PrimitiveRegion.delete(r.getState_PrimitiveId());
const src = ['L'];
KO.forEach(([x, y], i) => { if (i === 0) src.unshift(x * MM, y * MM); else src.push(x * MM, y * MM); });
const poly = eda.pcb_MathPolygon.createPolygon(src);
const r = await eda.pcb_PrimitiveRegion.create(12, poly, [5, 6, 7], NAME, 0.1 * MM, false);
return { id: r && r.getState_PrimitiveId(), rules: r && r.getState_RuleType?.() };
