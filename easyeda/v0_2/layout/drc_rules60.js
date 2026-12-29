// DRC rules for the 60 mm, 4-layer board (2026-12-09).
// The earlier autorouter trial left per-net rules (copilot_router_net_*): 0.152 mm track-to-track and vias of exactly 0.61/0.305 on
// the power and USB nets, and a USB pair rule of exactly 0.254 wide. The board is routed to: track >= 0.127 (signals 0.15),
// track-to-track >= 0.127, track to pad or via >= 0.15, vias 0.5/0.3. So:
// - every net goes back to the default spacing and via-size rules (the per-net track width rules stay)
// - the default spacing table: 0.152 -> 0.15 (the router's 0.152 comes out as 5.9 mil against a 6 mil rule)
// - the USB differential pair definition is removed (full-speed USB; the pair runs side by side at 0.2 wide, about 0.13 apart)
const info = await eda.dmt_SelectControl.getCurrentDocumentInfo();
if (!info || info.uuid !== 'd6719722cc8f85d1') throw new Error('wrong document');
const out = {};
const nr = await eda.pcb_Drc.getNetRules(); let changed = 0;
for (const r of nr) { for (const k of ['Safe Spacing', 'Via Size']) if (r[k] && r[k] !== 'default') { r[k] = 'default'; changed++; } }
out.netRules = [changed, await eda.pcb_Drc.overwriteNetRules(nr)];
const cfg = await eda.pcb_Drc.getCurrentRuleConfiguration();
const t = cfg.config.Spacing['Safe Spacing'].copperThickness1oz.tables; let cells = 0;
for (const k of Object.keys(t)) for (const row of t[k].content) for (let i = 0; i < row.length; i++) if (Math.abs(row[i] - 0.152) < 0.001) { row[i] = 0.15; cells++; }
out.cells = [cells, await eda.pcb_Drc.overwriteCurrentRuleConfiguration(cfg.config)];
const dp = await eda.pcb_Drc.getAllDifferentialPairs();
out.pairs = dp.map(p => p.name || p);
for (const p of dp) { try { out['del_' + (p.name || p)] = await eda.pcb_Drc.deleteDifferentialPair(p.name || p); } catch (e) { out.err = String(e).slice(0, 100); } }
return out;
