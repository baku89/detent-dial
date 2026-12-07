// Pass 4: autorouting of everything except GND, after the arc trunk with hand-routed ends (trunk2_apply.js).
// The trunk nets are already connected end to end; only short local links remain for them
// (RC filters at U5, CC to J1, BOOT pull-up). Pass 3 is not kept: KRT result discarded, 30 nets open. GND is left for the pour stage. The GND fence along the slits and the
// temporary beam/island keepouts are still in place.
stack({ boardThicknessMm: 1.6, fallbackCopperThicknessOz: 1, layers: [{ kind: "copper", name: "TOP" }, { kind: "copper", name: "BOTTOM" }] });
ignoreNets("GND");
for (const n of ["MID_N", "MID_E", "MID_S", "MID_W", "REF_MID", "EXC_P"]) signalNet(n, { viaPreference: "avoid" });
for (const n of ["USB_DP", "USB_DN"]) signalNet(n, { priority: "critical", trackWidthMm: 0.2 });
runAll();
