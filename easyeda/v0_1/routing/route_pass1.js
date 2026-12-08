// Pass 1: critical nets (USB pair, motor power and phases, supply rails). GND is left for the pour stage.
stack({
  boardThicknessMm: 1.6,
  fallbackCopperThicknessOz: 1,
  layers: [
    { kind: "copper", name: "TOP" },
    { kind: "copper", name: "BOTTOM" },
  ],
});
onlyNets("USB_DP", "USB_DN", "VMOT_RAW", "VMOT", "MOT_A", "MOT_B", "MOT_C", "VSYS", "3V3");
diffPair("USB", { positive: "USB_DP", negative: "USB_DN" });
powerNet("VMOT_RAW", { maxCurrentA: 1.5, priority: "high" });
powerNet("VMOT", { maxCurrentA: 1.5, priority: "high" });
powerNet("MOT_A", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_B", { maxCurrentA: 1.0, priority: "high" });
powerNet("MOT_C", { maxCurrentA: 1.0, priority: "high" });
powerNet("VSYS", { maxCurrentA: 1.5 });
powerNet("3V3", { maxCurrentA: 0.5 });
runAll();
