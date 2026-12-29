// v0.2: the BOOT button (SW1) is back. Put it where v0.1 had it, turned with the board:
// v0.1 (1231.1024, 0) mil, angle 270, bottom layer  ->  (-1231.1024, 0), angle 90.
const c = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === "SW1");
if (!c) return { error: "SW1 not on the PCB" };
const before = [c.getState_X(), c.getState_Y(), c.getState_Rotation(), c.getState_Layer()];
await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { x: -1231.1024, y: 0, rotation: 90, layer: 2 });
const d = (await eda.pcb_PrimitiveComponent.getAll()).find(c => c.getState_Designator() === "SW1");
const pins = (await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(d.getState_PrimitiveId())).map(p => [p.getState_PadNumber(), p.getState_Net(), Math.round(p.getState_X()), Math.round(p.getState_Y())]);
return { before, after: [d.getState_X(), d.getState_Y(), d.getState_Rotation(), d.getState_Layer()], pins };
