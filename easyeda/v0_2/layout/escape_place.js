// Loosened placement around U5 and U6 so that every QFN pin has room to escape (2026-12-09).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const items = [{"d": "U5", "x": -850.394, "y": -464.567, "r": 0}, {"d": "C7", "x": -1019.685, "y": -435.039, "r": 90}, {"d": "C8", "x": -1019.685, "y": -352.362, "r": 90}, {"d": "C9", "x": -972.441, "y": -263.78, "r": 0}, {"d": "C10", "x": -803.15, "y": -263.78, "r": 0}, {"d": "C11", "x": -1019.685, "y": -600.394, "r": 90}, {"d": "C12", "x": -677.165, "y": -271.654, "r": 90}, {"d": "C13", "x": -692.913, "y": -401.575, "r": 90}, {"d": "C14", "x": -1019.685, "y": -517.717, "r": 90}, {"d": "R7", "x": -846.457, "y": -633.858, "r": 0}, {"d": "R9", "x": -484.252, "y": -946.85, "r": 0}, {"d": "R10", "x": -484.252, "y": -895.669, "r": 0}, {"d": "R11", "x": -484.252, "y": -844.488, "r": 0}, {"d": "C15", "x": -570.866, "y": -946.85, "r": 0}, {"d": "C16", "x": -570.866, "y": -895.669, "r": 0}, {"d": "C17", "x": -570.866, "y": -844.488, "r": 0}, {"d": "C18", "x": -641.732, "y": -1013.78, "r": 0}, {"d": "C19", "x": -519.685, "y": -1013.78, "r": 0}, {"d": "C20", "x": -472.441, "y": -742.126, "r": 0}, {"d": "R12", "x": -484.252, "y": -793.307, "r": 0}, {"d": "C38", "x": 47.244, "y": -783.465, "r": 0}, {"d": "C42", "x": 66.929, "y": -1027.559, "r": 0}, {"d": "C43", "x": -23.622, "y": -1027.559, "r": 0}];
const out = { moved: [], missing: [] };
const byD = Object.fromEntries((await eda.pcb_PrimitiveComponent.getAll()).map(c => [c.getState_Designator(), c]));
for (const it of items) {
  const c = byD[it.d]; if (!c) { out.missing.push(it.d); continue; }
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { layer: 2, x: it.x, y: it.y, rotation: it.r }); out.moved.push(it.d);
}
return out;
