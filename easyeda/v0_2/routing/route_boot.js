// v0.2: reconnect the BOOT button (SW1) after it was put back. GND pads are left to the pours.
stack({ boardThicknessMm: 1.2, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
onlyNets("BOOT");
runAll();
