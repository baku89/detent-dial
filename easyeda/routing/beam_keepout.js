// Temporary routing keepouts on the NE / SW / SE beams (TMP_BEAM_KO_<deg>), so the autorouter cannot use the
// island as a shortcut. Only the NW beam stays open (encoder bus and 3V3 into the island).
// inputs.mode: 'add' (default) creates them from beam_keepout.json (inputs.polys), 'remove' deletes them after routing.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
// region names are not read back, so the temporary keepouts are recognised by their rule set: exactly [NO_WIRES]
// (the antenna keepout is [NO_FILLS, NO_WIRES, NO_POURS] and is never touched)
const old = (await eda.pcb_PrimitiveRegion.getAll()).filter(r => { const t = r.getState_RuleType(); return r.getState_Layer() === 12 && t.length === 1 && t[0] === 5; });
if (old.length) await eda.pcb_PrimitiveRegion.delete(old.map(r => r.getState_PrimitiveId()));
if (inputs.mode === 'remove') return { removed: old.length };
const polys = JSON.parse(inputs.polys);
const made = [];
for (const [deg, pts] of Object.entries(polys)) {
  const arr = [pts[0][0], pts[0][1]];
  for (const [x, y] of pts.slice(1)) arr.push('L', x, y);
  const poly = eda.pcb_MathPolygon.createPolygon(arr);
  const r = await eda.pcb_PrimitiveRegion.create(12, poly, [5], 'TMP_BEAM_KO_' + deg);
  made.push(r ? r.getState_PrimitiveId() : null);
}
return { removed: old.length, made };
