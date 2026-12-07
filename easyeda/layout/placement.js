// Haptic knob main board placement (66 mm square, flexure rotated -45 deg so beams point to the corners).
// Native EasyEDA frame is y-up. DSL offsets are y-down. SY converts native y to DSL fixed y (verified by preview).
const SY = -1;
const MECH_PREVIEW = false;

// 1. Board: keep the outline already drawn by outline_geom.py (outer outline + slits + wire slot)
preserve({ board: true });
board.polygon([
  { x: -33, y: -33 }, { x: 33, y: -33 }, { x: 33, y: 33 }, { x: -33, y: 33 },
], { layers: ["top", "bottom"], defaultLayer: "bottom", clearance: 0.25, edge: 0.3 });

// Holes. M2 at the four corners, M1.6 motor mount on the island (rotated with the flexure)
for (const [n, x, y] of [["MH1", -29.5, 29.5], ["MH2", 29.5, 29.5], ["MH3", -29.5, -29.5], ["MH4", 29.5, -29.5]]) {
  boardHole(n, { at: anchor("board.center"), offset: { x, y: -y }, drill: 2.2, diameter: 3.5, keepout: 2.2 });
}
for (const [n, x, y] of [["MM1", -7.248, 7.248], ["MM2", 9.901, 2.653], ["MM3", -2.653, -9.901]]) {
  boardHole(n, { at: anchor("board.center"), offset: { x, y: -y }, drill: 1.7, diameter: 2.4, keepout: 1.4 });
}

// 2. Blocks
block("strain", ["R20", "R21", "R22", "R23", "R24", "R25", "R26", "R27"], "sensor", null, { allowDisconnected: true });
block("enc", ["U8", "C26"], "sensor");
block("esp", ["U6"], "mcu");
block("esp_decap", ["C19", "C20"], "mcu", null, { placement: "satellite", attachTo: "esp", anchor: pin("U6", "3") });
block("esp_ctrl", ["R12", "C18", "R13"], "mcu");
block("boot", ["SW1"], "connector");
block("usb", ["J1"], "connector");
block("usb_prot", ["U1"], "connector");
block("usb_cc", ["R1", "R2"], "connector", null, { allowDisconnected: true });
block("ldo", ["U2", "C2", "C3", "C4"], "power");
block("motpwr", ["U3", "R3", "C5", "R4", "R5", "C1"], "power");
block("isense", ["U4", "R6", "C6"], "power");
block("drv", ["U5", "C7", "C8", "C11", "C12", "C13", "C14", "R7", "R8"], "power");
block("drv_bulk", ["C9", "C10", "D1"], "power", null, { placement: "satellite", attachTo: "drv", anchor: pin("U5", "7") });
block("so_filter", ["R9", "R10", "R11", "C15", "C16", "C17"], "analog", null, { placement: "satellite", attachTo: "drv", anchor: pin("U5", "4"), allowDisconnected: true });
block("motconn", ["J2"], "connector");
block("adc1", ["U9", "C29", "C30", "R14", "C33", "C35"], "analog");
block("adc2", ["U10", "C31", "C32", "R15", "C34", "C36"], "analog");
block("bridge_ref", ["R28", "R29", "C37", "FB1", "C27", "C28"], "analog");
block("leddrv", ["U7", "C21"], "generic");
block("led1", ["LED1", "C22"], "generic");
block("led2", ["LED2", "C23"], "generic");
block("led3", ["LED3", "C24"], "generic");
block("led4", ["LED4", "C25"], "generic");

// 3. Mechanics
// Strain resistors: half bridge per beam, outer (r=23.5, EXC side) and island side (r=15.6, GND side), along the beam.
// N->NE(45), E->SE(315), S->SW(225), W->NW(135)
const beams = [["R20", "R21", 45], ["R22", "R23", 315], ["R24", "R25", 225], ["R26", "R27", 135]];
for (const [outer, inner, deg] of beams) {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  component(outer).block("strain").role("passive").bottom().fixed({ x: +(23.5 * c).toFixed(3), y: SY * +(23.5 * s).toFixed(3), rotate: SY * deg, layer: "bottom" });
  component(inner).block("strain").role("passive").bottom().fixed({ x: +(15.6 * c).toFixed(3), y: SY * +(15.6 * s).toFixed(3), rotate: SY * deg, layer: "bottom" });
}
// Encoder on top, centered under the motor shaft (hand soldered)
component("U8").block("enc").role("main_ic").top().fixed({ x: 0, y: 0, rotate: 0, layer: "top" });
component("C26").block("enc").role("decoupling_cap").top();
// ESP32 module along the top edge, antenna toward the right (NE) end
component("U6").block("esp").role("main_ic").bottom().fixed({ x: 0, y: SY * 24.73, rotate: -90, layer: "bottom" });
// USB-C at the bottom edge center
component("J1").block("usb").role("connector").bottom().edgeMount("bottom", { overhang: 1, face: "outward", align: "center", layer: "bottom" });
// LEDs near the four corners, symmetric
for (const [d, x, y] of [["LED1", -23, -30.5], ["LED2", 23, -30.5], ["LED3", 23, 30.5], ["LED4", -23, 30.5]]) {
  component(d).block("led" + d.slice(3)).role("indicator").bottom().fixed({ x, y: SY * y, rotate: 0, layer: "bottom" });
}
for (const c of ["C22", "C23", "C24", "C25"]) component(c).role("decoupling_cap").bottom();

// Debug pads on the bottom (pogo or wires): GND 3V3 EN BOOT TX RX
boardPad("DBG", {
  at: anchor("board.center"), offset: { x: -24.5, y: -26.5 }, pitch: 2.54, layer: "bottom",
  pads: [[
    { name: "1", net: "GND", shape: "round", diameter: 1.6 },
    { name: "2", net: "3V3", shape: "round", diameter: 1.6 },
    { name: "3", net: "EN", shape: "round", diameter: 1.6 },
    { name: "4", net: "BOOT", shape: "round", diameter: 1.6 },
    { name: "5", net: "UART_TX", shape: "round", diameter: 1.6 },
    { name: "6", net: "UART_RX", shape: "round", diameter: 1.6 },
  ]],
});

// Motor wires soldered directly (alternative to J2, which can be left unpopulated): large plated pads near the right edge
boardPad("MOTPAD", {
  at: anchor("board.center"), offset: { x: 29.6, y: -1.5 }, pitch: 2.8, rowPitch: 2.8, layer: "multi",
  pads: [
    [{ name: "A", net: "MOT_A", shape: "round", diameter: 2.2, hole: { diameter: 1.0 } }],
    [{ name: "B", net: "MOT_B", shape: "round", diameter: 2.2, hole: { diameter: 1.0 } }],
    [{ name: "C", net: "MOT_C", shape: "round", diameter: 2.2, hole: { diameter: 1.0 } }],
  ],
});

// Placement keepouts: island + ring (only strain/enc), diagonal beams (strain; esp corner touches the band bbox only)
constraintRegion("island", { allow: { blocks: ["strain", "enc"] }, shape: region.rect({ anchor: anchor("board.center"), width: 34, height: 34 }) });
for (const deg of [45, 135, 225, 315]) {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  for (const r of [18, 22, 26]) {
    constraintRegion(`beam${deg}_${r}`, {
      allow: { blocks: ["strain", "esp"] },
      shape: region.rect({ anchor: anchor("board.center"), width: 9, height: 9, offset: { x: +(r * c).toFixed(2), y: -(r * s).toFixed(2) } }),
    });
  }
}
// Antenna clearance to the right of the module's antenna end
constraintRegion("antenna", { allow: { blocks: [] }, shape: region.rect({ anchor: anchor("board.center"), width: 6.5, height: 11, offset: { x: 13.6, y: -27.5 } }) });

// Ordinary components (all bottom)
const bottomRoles = {
  passive: ["R12", "R13", "R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11", "R14", "R15", "R28", "R29", "FB1"],
  decoupling_cap: ["C19", "C20", "C18", "C2", "C3", "C4", "C5", "C1", "C6", "C7", "C8", "C11", "C12", "C13", "C14", "C9", "C10", "C15", "C16", "C17", "C29", "C30", "C31", "C32", "C33", "C34", "C35", "C36", "C37", "C27", "C28", "C21"],
  main_ic: ["U1", "U2", "U3", "U4", "U5", "U7", "U9", "U10", "D1"],
  connector: ["SW1", "J2"],
};
for (const [role, list] of Object.entries(bottomRoles)) for (const d of list) component(d).role(role).bottom();

// 4. Electrical intent
signalPath("usb_dp", [
  [pin("J1", "A6"), pin("U1", "1"), { maxDistance: 6, preferFacingPads: true }],
  [pin("U1", "6"), pin("U6", "24"), { maxDistance: 60 }],
], { priority: "high", shape: "flexible" });
signalPath("usb_dn", [
  [pin("J1", "A7"), pin("U1", "3"), { maxDistance: 6, preferFacingPads: true }],
  [pin("U1", "4"), pin("U6", "23"), { maxDistance: 60 }],
], { priority: "high", shape: "flexible" });
veryNear(pin("R1", "1"), pin("J1", "A5"), "high");
veryNear(pin("R2", "1"), pin("J1", "B5"), "high");
near(block("motpwr"), comp("J1"), "high");
near(block("ldo"), comp("J1"), "normal");

capCluster(["C19", "C20"], { powerNet: "3V3", returnNet: "GND", target: pin("U6", "3"), maxRows: 1, gap: 0.3, priority: "critical" });
veryNear(pin("C18", "1"), pin("U6", "45"), "high");
veryNear(pin("R12", "2"), pin("U6", "45"), "high");
near(comp("SW1"), pin("U6", "4"), "high");

capCluster(["C3", "C4"], { powerNet: "3V3", returnNet: "GND", target: pin("U2", "5"), maxRows: 1, gap: 0.3, priority: "high" });
veryNear(pin("C2", "1"), pin("U2", "1"), "high");
veryNear(pin("C5", "1"), pin("U3", "1"), "high");
veryNear(pin("R3", "1"), pin("U3", "5"), "high");
criticalPair(pin("R6", "1"), pin("U4", "3"), { maxDistance: 3 });
veryNear(pin("R6", "2"), pin("U4", "4"), "high");
veryNear(pin("C6", "1"), pin("U4", "5"), "high");
near(block("isense"), block("motpwr"), "high");
near(block("drv"), block("isense"), "normal");

capCluster(["C8", "C11"], { powerNet: "VMOT", returnNet: "GND", target: pin("U5", "7"), maxRows: 1, gap: 0.3, priority: "critical" });
veryNear(pin("C7", "1"), pin("U5", "6"), "critical");
veryNear(pin("C13", "1"), pin("U5", "17"), "high");
veryNear(pin("C14", "1"), pin("U5", "2"), "high");
veryNear(pin("R7", "1"), pin("U5", "22"), "normal");
near(comp("J2"), pin("U5", "11"), "high");
near(comp("J2"), anchor("board.right"), "normal");

veryNear(pin("C29", "1"), pin("U9", "13"), "high");
veryNear(pin("C30", "1"), pin("U9", "9"), "normal");
veryNear(pin("C31", "1"), pin("U10", "13"), "high");
veryNear(pin("C32", "1"), pin("U10", "9"), "normal");
veryNear(pin("C33", "1"), pin("U9", "11"), "high");
veryNear(pin("C35", "1"), pin("U9", "10"), "high");
veryNear(pin("C34", "1"), pin("U10", "11"), "high");
veryNear(pin("C36", "1"), pin("U10", "10"), "high");
near(block("adc1"), block("adc2"), "high");
near(block("bridge_ref"), block("adc1"), "high");
near(block("adc1"), anchor("board.left"), "normal");

veryNear(pin("C26", "1"), pin("U8", "9"), "critical");
for (const [l, c] of [["LED1", "C22"], ["LED2", "C23"], ["LED3", "C24"], ["LED4", "C25"]]) veryNear(pin(c, "1"), pin(l, "3"), "high");
veryNear(pin("C21", "1"), pin("U7", "5"), "high");
near(comp("U7"), comp("LED1"), "normal");

// 5. Output
silkscreen.designators({ enabled: true, height: 0.8, rotations: [0, 90], margin: 0.15 });
solver(MECH_PREVIEW
  ? { preview: true, grid: 0.25, placeOnlyComponents: ["R20", "R21", "R22", "R23", "R24", "R25", "R26", "R27", "U8", "U6", "J1", "LED1", "LED2", "LED3", "LED4", "DBG", "MOTPAD"] }
  : { grid: 0.25, ignoredSignals: ["GND"], compactness: "normal" });
