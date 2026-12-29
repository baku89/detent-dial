// Remove the silkscreen shapes (layer 3) from the footprints of the parts added in v0.2 (U6 QFN-56, X1 crystal)
// and hide the designators of every component. Same treatment as v0.1 (no part outlines or names on the silk).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const out = { fp: [], attrs: 0 };
const comps = await eda.pcb_PrimitiveComponent.getAll();
const seen = new Set();
for (const c of comps) {
  const f = c.getState_Footprint(); if (!f || seen.has(f.uuid)) continue; seen.add(f.uuid);
  const src = String(await eda.lib_Footprint.getDocumentSource(f.uuid, f.libraryUuid));
  const lines = src.split('\n');
  const kept = lines.filter(l => !(/^\{"type":"(POLY|FILL|ARC|CIRCLE|RECT|LINE|STRING|TEXT)"/.test(l) && /"layerId":3[,}]/.test(l)));
  if (kept.length !== lines.length) {
    const ok = await eda.lib_Footprint.updateDocumentSource(f.uuid, f.libraryUuid, kept.join('\n'));
    out.fp.push([f.name, lines.length - kept.length, ok]);
  }
}
return out;
