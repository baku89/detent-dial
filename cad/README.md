# CAD (first draft of the mechanics)

The Fusion design `DetentDial_Assembly` (saved directly under the `Smartknob` project in Fusion). The same design is also exported to this folder as `DetentDial_Assembly.f3d` and `DetentDial_Assembly.step`. It is a first draft made through the Fusion MCP, and the details are not yet worked out.

The original design is SmartKnob (Scott Bezek, github.com/scottbez1/smartknob, mechanics under CC BY 4.0).

## Coordinates

- The center of the board is the origin, the top surface of the board is z=0, and up is +z. +y is north (up when seen from the front), and USB-C is on the south edge
- The plane coordinates are the same as `easyeda/v0_1/layout/outline.json` (mm, y up)

## Components

| Name | Contents |
|---|---|
| PCB | A 1.2mm thick plate made from the outline, slits and slot in `outline.json`. M3 holes φ3.2, M1.6 holes φ1.7 |
| PCB_Parts (placeholder boxes) | The parts placed as boxes (81 of them). Positions and sizes are the footprint outlines in `easyeda/v0_1/layout/placements.py`, and heights are the estimates in the table below. Only U8 (MT6835) and C26 are on the front side |
| Motor ROB-20441 (EM3215) | Stator, rotor, magnet and 3 lead wires. Dimensions and sources are in `motor-ROB-20441.md` |
| MountBase (draft) | Based on the dimensions of the original design (the MountBase in `SmartKnob View` in Fusion). It tapers from an outer diameter of 30 at the bottom (`mb_od`, same as the original. Exactly the island radius of 15) to an outer diameter of 32 at the top (`mb_top_d`, same as the outer diameter of the motor and the slits). Height 4.4 (see "MountBase and the M1.6 screws" below). The magnet clearance bore of inner diameter 12.5 (`mb_id`, same as the original) goes all the way through to the bottom. The floor above the encoder that the original had was dropped, because the magnet is too close to the chip for it to fit. U8 and C26 fit inside this bore (within radius 6.25). The window for the motor wires is the same 8×4 as the original (x 9 to 13, y±4, leaving a 2mm wall on the outside), on the +x side. Three M1.6 clearance holes of φ1.8. The shaft for the display, the wiring groove and the light barrier (the φ43 flange) that the original had are not included. Printed with the top end down. Printed in clear material, with a pocket in the bottom face at (0, 9.0) to clear the LED lens (3.8×4.2, which is the 3.2×3.6 light hole in the board plus 0.3 on each side, depth 0.8 = lens 0.5 + 0.3, `led_lens_pocket`, 2026-12-07. Moved because the LED moved 2.2 toward the center from (0, 11.2). The wall between it and the magnet clearance bore is 0.65) |
| TopPlate_Acrylic_2mm | 72mm square, corner R6.5, thickness 2. A φ34 hole in the center, φ3.4 in the four corners |
| Spacer x4 | Small round washer for M3 (JIS B 1256), polycarbonate. Outer diameter 6 (same as the screw head), hole 3.2, thickness 0.5. The part actually bought is the nylon WSS-PA-M3 (Misumi has no polycarbonate one with the same dimensions). The material in the model is still Polycarbonate, Clear |
| Tray (print, one piece) | The frame and the bottom are one piece. Outline 72mm square, corner R6.5, wall 2.5, 0.5 between the wall and the edges of the board. Bottom thickness 2.2 (`nut_t + nut_recess`), φ7 posts in the four corners, a hexagonal hole in the bottom of each post (width across flats 5.65, depth 2.2). Above the ceiling of the hexagon, a one-layer membrane closes the screw hole (`bridge_membrane`). On the bottom face, as a mark for the position of the rubber feet, a φ8.3 ring-shaped cut (width 0.1, one layer deep, `foot_d`, `foot_mark_w`, `foot_mark_depth = bridge_layer_h`). The cut is only in the first layer, and the slicer draws round wall lines on both sides of it, so a ring is drawn within the diagonal lines of the infill |
| KnobHub (print, screwed to rotor) | The inner cover screwed to the three M1.6 holes in the top face of the rotor. A cylinder of outer diameter 37.2 (`hub_od`), radial clearance of 0.15 to the rotor (wall 2.45), top plate 1.6 (`hub_top_t`). For the M1.6 countersunk screws (CSPCS3P-SUS-M1.6-3, head φ2.8), a φ3.3, 90° countersink above the φ1.8 clearance holes. The skirt goes down to 0.3 above the bottom of the rotor (`hub_skirt` = `rotor_can_h - 0.3`, 8.7, z=8.5 to 17.2). The overlap with the cap is made long to reduce wobble and flex of the cap. It is not extended down beside the stator (a clearance to the stationary stator would be needed, and the inertia would also increase). Two O-ring grooves, upper and lower (bottom diameter 34.37 = `oring_groove_d`, width 2.4). The upper one is at z=16.6 (`oring_z`, a 1.0 land from the top face of the hub, `oring_land`), the lower one at z=11.61 (`oring_z2`). The hub is printed top face down, so in each groove the wall on the skirt side would start in mid air and sag: that wall is a 45° chamfer over the whole groove depth (`oring_groove_print_chamfer`, depth `oring_groove_depth` = 1.41, 2026-12-08). The wall on the top side stays square. The lower groove was raised by 0.91 to make room for its chamfer, which leaves a 0.5 land at the bottom of the skirt (`oring_land2`); the two O-rings are now 4.99 apart (5.9 before). `KnobHub.step` is the export for printing. The two are spaced apart to reduce sideways shift and tilt of the cap. The wall left under the grooves is 1.04. The outer diameter was increased from 35 to fit the O-ring cross-section of 1.78 in these grooves |
| KnobCap (print, snap-on) | The cover that goes over the KnobHub from above. A plain cup (inner diameter 37.4, outer diameter 40.4, wall 1.5, top 1.2) with no grooves or steps. A 0.8 chamfer on the outer edge of the top face (`cap_top_chamfer`). It does not need to be oriented, and the outside can be machined freely on a lathe or a mill. The inside bottom rests on the top face of the hub, which sets the height, and the pressing force is also transmitted here (`cap_top_gap` = 0). Rotation and retention are by the friction of the O-rings. A 0.5 chamfer on the inside of the bottom edge (to make it easier to ride over the O-rings). The skirt passes outside the stator and the MountBase and comes down to 0.8 (`cap_acr_gap`) above the top surface of the acrylic. The shape can be cut on a lathe alone, so it can be made to the same dimensions by 3D printing or by machining from aluminum |
| O-ring AS568-027 NBR x2 (on hub) | Two AS568-027-1A (Misumi, inner diameter 33.05, cross-section 1.78, NBR 70). Fitted in the hub grooves they stretch 4.0%, and they are compressed 15% across the cross-section by the inner diameter of the cap (`oring_squeeze`). The model is drawn with the uncompressed cross-section, so the overlap with the cap is intended |
| Screw E-GCBSTSR3-10 (modeled) ×4 | Head φ6×0.8, hex socket 1.5, shank φ2.95×10 |
| Nut E-GSKNTR3 (modeled) ×4 | Width across flats 5.5, thickness 1.8 |

## Heights (z, mm)

| Part | Range |
|---|---|
| Bottom face of the tray | -7.9 |
| Cut for the rubber foot mark | -7.9 to -7.7 (first layer only) |
| Nut | -7.5 to -5.7 (recessed 0.4 from the bottom face, `nut_recess`) |
| Top face of the floor | -5.7 |
| Posts | -5.7 to -1.2 |
| Board | -1.2 to 0 |
| Spacer | 0 to 0.5 |
| Top of the tray wall | 0.2 (a 0.3 gap to the acrylic) |
| Acrylic | 0.5 to 2.5 |
| Screw head | 2.5 to 3.3 |
| MountBase | 0 to 4.4 |
| Magnet | 2.2 to 4.4 (a gap of 1.0 to the top of the MT6835 at 1.2) |
| Stator | 4.4 to 7.9 |
| Top face of the rotor | 17.2 |
| Top face of the KnobHub | 18.8 |
| KnobCap | 3.3 to 20.0 |

Overall height without the knob is 25.1mm (from the bottom of the tray to the top face of the rotor, excluding the rubber feet), 27.9mm including the KnobCap (3.8mm lower than the 31.7mm of the first version on 2026-12-07), and the outline is 72mm square.

The main values are user parameters (`t_pcb`, `t_sp`, `t_acr`, `clr_bot`, `t_floor`, `nut_t`, `nut_recess`, `screw_L`, `screw_head_h`, `mag_gap`, `mag_h`, `chip_h`, `mb_h`, `tray_depth`, `acr_gap` and so on). The height direction follows the parameters. The plan outline (72mm square, wall positions, hole positions) was drawn with numbers, so it does not move when the parameters are changed.

## Heights of the parts on the back side (estimates)

With the values below, `clr_bot` (from the back of the board to the top face of the floor) was set to 4.5mm. The margin to SW1, the tallest part, is 1.0mm.

| Part | Height | Basis |
|---|---|---|
| SW1 (Alps SKRTLAE010) | 3.5 | Estimate. The axis of the plunger is 1.7mm from the board (HANDOFF.md), so about twice that |
| J2 (Molex 532610371) | 3.4 | Estimate |
| J1 (TYPE-C-31-M-12) | 3.26 | Estimate |
| U6 (ESP32-S3-MINI-1) | 2.45 | About 2.4 in the datasheet, plus margin |
| D1 (TVS) | 2.3 | Estimate |
| 22µF 1206 (C9, C10, C19) | 1.8 | Estimate |
| 0805 | 1.25 | Estimate |
| ICs, MT6835 | 1.2 | Estimate |
| LED (SK6812MINI-EA, reverse mount, 1 pc) | 0.5 from the back side, and the lens protrudes 0.5 from the front side | Values on the board side. The placeholder box is drawn to fit inside the light hole |
| 0603 | 0.9 | Estimate |
| 2512 strain resistors, other resistors | 0.6 | Estimate |

## Screw length: M3×10 (E-GCBSTSR3-10)

- Counting from under the head: acrylic 2.0 + spacer 0.5 + board 1.2 + post 4.5 (`clr_bot`) + nut 1.8 = 10.0. With 10mm the tip comes exactly to the bottom face of the nut, and the thread engages the full 1.8mm of the nut. The tip stops 0.4 recessed from the bottom face and does not push on the rubber feet
- The floor thickness is `t_floor = nut_t + nut_recess`. Changing `nut_recess` (0.4) changes the floor and the tray height by the same amount, and the relation between the nut and the screw (the top face of the nut is at the top face of the floor) does not change. The recesses for the rubber feet were dropped in favor of the ring-cut marks, so `nut_recess` is no longer linked to a recess. It was changed from 0.5 to 0.4 to align the ceiling of the hexagon (the underside of the bridge membrane) at 2.2mm from the bed, exactly at the boundary of the 11th layer at 0.2mm pitch (2026-12-07). If the layer pitch is changed, adjust `nut_recess` so that the ceiling height `t_floor` is an integer multiple of the pitch
- With 8mm the tip is at z=-5.5 and does not reach the nut (top face at z=-5.7)
- With 12mm the tip sticks out 1.8mm from the bottom face of the tray. Thicker rubber feet would hide it, but it might touch the desk
- If the spacer is made 1.0mm, the engagement with the nut at 10mm drops to 1.3mm (about 2.6 threads). In that case set `clr_bot` to 4.0mm (the margin to SW1 becomes 0.5mm) or set `nut_recess` to 0

## MountBase and the M1.6 screws

- The original design (`SmartKnob View` in Fusion) has 2.0mm between the magnet and the MT6701, and the motor seat is 6.0mm above the top surface of the board. This design uses 1.0mm, the lower limit of the recommended range of the MT6835 (1.0 to 3.0mm) (`mag_gap`, 2026-12-07). This is because there are reports that the magnet of this motor is weak, and the closer it is, the stronger the field. The height is `chip_h + mag_gap + mag_h` = 1.2 + 1.0 + 2.2 = 4.4mm
- The M1.6 screws go in from the back of the board. Board 1.2 + MountBase 4.4 = 5.6, so an M1.6×7 goes 1.4mm into the motor (SparkFun's note says up to about 1.5mm). ×8 would go in 2.4mm, so it is not used
- If the field is too strong, or the parts are likely to collide due to tolerances, set `mag_gap` to 1.5 (height 4.9, an M1.6×7 engages 0.9mm). Decide this together with the screw length

## Misumi CAD data

The Misumi STEP files could not be downloaded. The Claude in Chrome extension was not connected (tried twice, and both times got "Browser extension is not connected"). For the screws and nuts, models made by hand from the catalogue dimensions (the values in HANDOFF.md) are in place. They will be replaced once the STEP files are put in `cad/vendor/misumi/`.

## Another option for the tray: stacked acrylic (2026-12-07, rough draft)

An option where, in place of the printed tray, three laser-cut acrylic sheets are bonded with adhesive (solvent) to form the tray. It was added as the part `Tray_Acrylic option (laser-cut layers, glued)` and is normally hidden (it overlaps the same place as the printed tray). Toggle visibility to compare them.

| Layer | Thickness | z | Shape |
|---|---|---|---|
| L1 | 2 (`lc_post_t`) | -3.2 to -1.2 | Frame and pads in the four corners. The corners of the board rest on the pads. φ3.2 screw holes |
| L2 | 3 (`lc_nut_t`) | -6.2 to -3.2 | The same frame shape. Hexagonal holes in the four corners (width across flats 5.65) |
| L3 | 2 (`lc_bottom_t`) | -8.2 to -6.2 | A single sheet, 72mm square, corner R6.5, no holes. Hides the nuts from below |

- The frame has an outline of 72mm square (corner R6.5), and its inside is a line 0.5 away from the board (same as the wall of the printed tray). Each corner pad is a circle of radius 3.5 around the screw, joined to the wall along the outside of the board corner (the board corner is R3.5, concentric with the screw hole). It does not extend beyond the area of the board where no parts are placed (radius 3.5 from the screw)
- The space under the board is 5.0 (4.5 for the printed tray). From the bottom of the tray to the back of the board is 7.0, which is 0.3 higher than the printed tray
- The screws are M3×8. From under the head: acrylic 2 + spacer 0.5 + board 1.2 + L1 2, then the screw engages the nut in the hexagonal hole of L2 (the nut is pulled up against the underside of L1), and the tip sticks out 0.5 from the bottom face of the nut and stops 0.7 short of the bottom sheet. The printed tray stays with M3×10. Whether the same series has an M3×8 has not been checked
- For USB-C, a notch 10 wide in the south wall of L1 and L2 (height 5, from the bottom sheet to the back of the board). There is no wall at the height of the board, so the thick part at the base of the plug clears upward
- For BOOT, a notch 2.4 wide in the middle of the east wall of L1 and L2 (z -6.2 to -1.2). The axis of the plunger (z=-2.9) falls inside it
- Because there are two notches, L1 and L2 are each split into two pieces (a larger one including the northeast, northwest and southwest corners, and a smaller one with only the southeast corner). Every piece has screw holes, so they are aligned by passing the screws through and then bonded
- There is no wall beside the board and the spacers, so they are visible from outside
- Cast acrylic is the better material. Extruded acrylic tends to crack around the cut edges when bonded with solvent
- In Fusion these are base features made from temporary BRep, so the shape does not follow changes to the `lc_*` parameters. Once decided, they will be remade with sketches

## Quotes for an aluminum KnobCap (2026-12-07, A6061, no surface finish, shipping not included)

Quoted with `KnobCap.step` (the shape before the chamfer was added).

| Quantity | JLCCNC (each) | Misumi meviy (each, excluding tax) |
|---|---|---|
| 1 | 26.05 dollars | 3,553 yen |
| 10 | 16.68 dollars | 2,488 yen |
| 20 | About 14 dollars (14.25 dollars with anodizing) | 1,620 yen |
| 51 to 100 | No instant quote (manual quote) | 1,138 yen |
| 101 to 200 | No instant quote | 750 yen |
| 1000 | No instant quote | No instant quote (manual quote) |

- JLCCNC switches to a manual quote at 30 pieces or more. The price hardly changes with or without anodizing (173.50 dollars and 166.80 dollars for 10 pieces)
- When anodizing is selected, meviy asks whether a hole for hanging may be made. This is a cosmetic part, so this was declined

## Purchased parts

The part numbers of the parts bought from Misumi are in `parts-misumi.md`.

## Open issues, to be checked

- There is no knob yet. The φ34 hole in the acrylic assumes that the knob does not go below the acrylic
- The motor wire exit is at radius about 9.4 to 13 (an estimate read from the drawing), and the slot in the board is at x=7 to 10.5. The wires pass through the MountBase window (x 9 to 13) and drop into the slot through the overlap at x 9 to 10.5 (the same arrangement as the original design). To be checked on the real parts
- USB-C hole (changed on 2026-12-07): as in the original design, the wall is thinned locally from the inside, and an obround hole just the size of the receptacle outline is made. The shell of the TYPE-C-31-M-12 (8.94×3.26, length 7.35) has its front end 1.35mm beyond the edge of the board (y=-34.35, from the footprint outline in EasyEDA). The inside of the wall is hollowed out 10 wide and 1.1 deep (`usb_pocket_d`), open at the top, and a 9.3×3.6 obround (`usb_hole_w`, `usb_hole_h`, center z=-2.83) passes through the remaining 1.4mm of wall. Because the top is open, the board can be dropped in from directly above even though the shell goes into the wall. From the front end of the shell to the outer face of the wall is 1.65mm (1.4mm for the USB4510 of the original design; in the original cable model the front face of the overmold comes 1.88mm in front of the front end of the receptacle). J1 in the placeholder boxes only extends to -33.5 and is shorter than the real part
- The BOOT hole is φ2.4, in the middle of the right wall (+x) at (y=0, z=-2.9). It was moved on 2026-12-07 to follow SW1 moving from the bottom edge (x=-8.6) to the right edge (31.27, 2.5, rotation 270), and then lowered by 2.5 because SW1 moved down to the middle of the right edge (31.27, 0) (the sketch is on the inner face of the right wall, `east_wall_inner`, at x=33.5). The tip of the plunger is 0.27 beyond the edge of the board at x=33.27, 0.23 short of the inside of the wall, so the pin goes in about 2.73 from the outside of the wall. SW1 in the placeholder boxes was also moved with move features (`move_SW1_to_east_edge`, `move_SW1_to_center`). Whether to add a guide for the pin is undecided
- There is a 0.5mm gap between the posts (φ7) and the corner walls. Below the board, the wall and the posts may be joined for strength
- The 5.65 width across flats of the hexagonal holes (nut 5.5 + 0.15) is to be adjusted to the accuracy of the printer
- When printed bottom down, the area around the φ3.2 hole in the ceiling of the hexagonal hole (z=-5.7) overhangs and sags. One layer above the ceiling (`bridge_layer_h`, 0.2, matched to the slicer's layer pitch) is closed with a φ3.4 membrane, so that it becomes a bridge spanning the hexagon from end to end (`bridge_membrane`, 2026-12-07). The membrane is removed from below with a drill or a pin before the nut is inserted. The two-layer step tried earlier (a groove and a square) did not work as a bridge, because the remaining areas were small and the slicer filled them with wall lines
- Whether the 0.3mm gap between the top of the tray wall and the acrylic is acceptable visually
- The part boxes use the coordinates in `placements.py` and may differ from the latest placement, which is being revised in parallel in EasyEDA
- Rubber feet on hand are used. The φ8.3 ring grooves on the bottom face are only marks for where to stick them, and the feet are stuck on the flat bottom face. If the diameter is different, adjust `foot_d`
- The M1.6 screws of the KnobHub are assumed to be M1.6×3 countersunk screws (DIN 965, head height about 0.96); the head sinks into the top plate and the screw goes 1.4mm into the rotor. The depth of the holes in the top face of the rotor has not been checked (about 1.5mm on the stator side)
- The engagement of the snap tabs (an interference of 0.5 on the diameter) is to be adjusted with test prints (`bump_h`, `cap_clr`)
