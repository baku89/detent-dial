// Pass 2: every remaining signal (pass-1 copper is kept as a fixed obstacle). GND is left for the pour stage.
stack({
  boardThicknessMm: 1.6,
  fallbackCopperThicknessOz: 1,
  layers: [
    { kind: "copper", name: "TOP" },
    { kind: "copper", name: "BOTTOM" },
  ],
});
ignoreNets("GND", "USB_DP", "USB_DN", "VMOT_RAW", "VMOT", "MOT_A", "MOT_B", "MOT_C", "VSYS", "3V3");
for (const n of ["MID_N", "MID_E", "MID_S", "MID_W", "REF_MID", "EXC_P"]) signalNet(n, { viaPreference: "avoid" });
runAll();
