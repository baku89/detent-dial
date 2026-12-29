// The nine thermal vias inside the U6 (ESP32-S3 QFN) footprint come without a net, so the planes keep clear of them and the
// exposed pad stays isolated. Give them GND. Run again after the footprint is updated or re-imported.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const out = [];
for (const v of (await eda.pcb_PrimitiveVia.getAll()).filter(v => !v.getState_Net())) {
  const m = await eda.pcb_PrimitiveVia.modify(v.getState_PrimitiveId(), { net: 'GND' }); out.push([v.getState_PrimitiveId(), m ? m.getState_Net() : null]);
}
return out;
