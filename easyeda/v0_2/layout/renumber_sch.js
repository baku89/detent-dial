// Renumber C and R on the OPEN schematic page. inputs.m = {uniqueId: newName}; inputs.phase = "tmp" (X-prefixed names, no clashes) or "final".
const m = JSON.parse(inputs.m), tmp = inputs.phase.trim() === 'tmp', out = [];
for (const c of await eda.sch_PrimitiveComponent.getAll(undefined, false)) {
  const n = m[c.getState_UniqueId()]; if (!n || !c.getState_Designator()) continue;
  const want = tmp ? n[0] + (900 + +n.slice(1)) : n, old = c.getState_Designator();
  if (old !== want) await eda.sch_PrimitiveComponent.modify(c.getState_PrimitiveId(), { designator: want });
  out.push([old, want]);
}
const now = (await eda.sch_PrimitiveComponent.getAll(undefined, false)).filter(c => m[c.getState_UniqueId()]).map(c => c.getState_Designator());
return { doc: (await eda.dmt_SelectControl.getCurrentDocumentInfo()).uuid, out, now };
