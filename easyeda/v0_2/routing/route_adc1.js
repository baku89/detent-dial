// v0.2, single ADC: connect MID_E and MID_W to U9 (AIN2, AIN3) and close what is left of EXC_P.
// Everything else keeps its v0.1 copper. GND is left to the pours.
stack({ boardThicknessMm: 1.2, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
onlyNets("MID_E", "MID_W", "EXC_P");
for (const n of ["MID_E", "MID_W", "EXC_P"]) signalNet(n, { viaPreference: "avoid" });
runAll();
