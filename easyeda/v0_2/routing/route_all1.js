// v0.2 54 mm board, pass 1: autoroute everything except GND (GND is left for the pour stage).
// The island and beam copper is already in place; the temporary flexure keepout (flexure_keepout.js) is active.
stack({ boardThicknessMm: 1.2, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
ignoreNets("GND");
diffPair("USB", { positive: "USB_DP", negative: "USB_DN" });
powerNet("VMOT_RAW", { maxCurrentA: 1.5, priority: "high" });
powerNet("VMOT", { maxCurrentA: 1.5, priority: "high" });
powerNet("MOT_A", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_B", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_C", { maxCurrentA: 1.0, priority: "high" });
powerNet("VSYS", { maxCurrentA: 1.5 });
powerNet("3V3", { maxCurrentA: 0.5 });
for (const n of ["MID_N", "MID_E", "MID_S", "MID_W", "EXC_P"]) signalNet(n, { viaPreference: "avoid" });
for (const n of ["XTAL_P", "XTAL_N"]) signalNet(n, { priority: "critical", viaPreference: "avoid" });
runAll();
