// Rebuild every pour (after copper changes).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const out = [];
for (const p of await eda.pcb_PrimitivePour.getAll()) { const f = await p.rebuildCopperRegion(); out.push([p.getState_PourName(), !!f]); }
return out;
