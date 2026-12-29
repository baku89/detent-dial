// J2 (motor connector) 2 mm outward, to x = -22.4 mm: the v0.1 distance from the ring slit (2026-12-09, as insurance against the
// plug reaching the island). The solder pads MA, MB, MC stay at x = -18.0.
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const c = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
const before = [c.getState_X() * 0.0254, c.getState_Y() * 0.0254];
await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: -22.4 / 0.0254 });
const a = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === 'J2');
return { before, after: [a.getState_X() * 0.0254, a.getState_Y() * 0.0254] };
