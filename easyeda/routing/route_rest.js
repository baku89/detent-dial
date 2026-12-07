// Ordinary autorouting for everything except the arc trunks (already placed by routing_apply.js).
// GND is left for the pour stage. Provisional stack: 1.6 mm FR-4, 1 oz (only the layer count is written to EasyEDA).
stack({
  boardThicknessMm: 1.6,
  fallbackCopperThicknessOz: 1,
  layers: [
    { kind: "copper", name: "TOP" },
    { kind: "copper", name: "BOTTOM" },
  ],
});
ignoreNets("GND");

diffPair("USB", { positive: "USB_DP", negative: "USB_DN" });

powerNet("VMOT_RAW", { maxCurrentA: 1.5, priority: "high" });
powerNet("VMOT", { maxCurrentA: 1.5, priority: "high" });
powerNet("MOT_A", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_B", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_C", { maxCurrentA: 1.0, priority: "high" });
powerNet("VSYS", { maxCurrentA: 1.5 });
powerNet("3V3", { maxCurrentA: 0.5 });

// strain-gauge bridge and ADC reference: short, few vias
for (const n of ["MID_N", "MID_E", "MID_S", "MID_W", "REF_MID", "EXC_P"]) signalNet(n, { viaPreference: "avoid" });

runAll();
