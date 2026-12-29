// Loosened placement around U5 and U6 so that every QFN pin has room to escape (2026-12-09).
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const items = [{"d": "X1", "x": 118.11, "y": -901.575, "r": 90}, {"d": "C45", "x": 220.472, "y": -952.756, "r": 90}, {"d": "C46", "x": 220.472, "y": -858.268, "r": 90}, {"d": "C43", "x": -11.811, "y": -968.504, "r": 0}, {"d": "C38", "x": 94.488, "y": -783.465, "r": 0}, {"d": "C42", "x": 94.488, "y": -732.283, "r": 0}, {"d": "C19", "x": 452.756, "y": -822.835, "r": 0}, {"d": "C20", "x": 181.102, "y": -732.283, "r": 0}, {"d": "R12", "x": -515.748, "y": -793.307, "r": 0}, {"d": "R11", "x": -515.748, "y": -844.488, "r": 0}, {"d": "C17", "x": -602.362, "y": -844.488, "r": 0}, {"d": "R10", "x": -515.748, "y": -895.669, "r": 0}, {"d": "C16", "x": -602.362, "y": -895.669, "r": 0}, {"d": "R9", "x": -515.748, "y": -946.85, "r": 0}, {"d": "C15", "x": -602.362, "y": -946.85, "r": 0}];
const out = { moved: [], missing: [] };
const byD = Object.fromEntries((await eda.pcb_PrimitiveComponent.getAll()).map(c => [c.getState_Designator(), c]));
for (const it of items) {
  const c = byD[it.d]; if (!c) { out.missing.push(it.d); continue; }
  await eda.pcb_PrimitiveComponent.modify(c.getState_PrimitiveId(), { layer: 2, x: it.x, y: it.y, rotation: it.r }); out.moved.push(it.d);
}
return out;
