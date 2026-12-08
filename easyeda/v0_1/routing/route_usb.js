// USB D+/D- as ordinary signals: the diffPair (KRT) path ignored the island keepout and crossed the slit.
// The two lines are short (J1 to U1 ESD to U6) and full-speed USB tolerates loose coupling.
stack({
  boardThicknessMm: 1.6,
  fallbackCopperThicknessOz: 1,
  layers: [
    { kind: "copper", name: "TOP" },
    { kind: "copper", name: "BOTTOM" },
  ],
});
clearRouting({ nets: ["USB_DP", "USB_DN"], items: ["tracks", "vias"] });
onlyNets("USB_DP", "USB_DN");
signalNet("USB_DP", { priority: "critical" });
signalNet("USB_DN", { priority: "critical" });
runRouting();
