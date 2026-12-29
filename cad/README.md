# CAD (first draft of the mechanics)

The Fusion design `DetentDial_Assembly` (saved directly under the `Smartknob` project in Fusion). The same design is also exported to this folder as `DetentDial_Assembly.f3d` and `DetentDial_Assembly.step` (the STEP only contains the components that are shown; the hidden O-ring hub and caps have their own STEP files). It is a first draft made through the Fusion MCP, and the details are not yet worked out.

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
| MountBase (draft) | Based on the dimensions of the original design (the MountBase in `SmartKnob View` in Fusion). It tapers from an outer diameter of 30 at the bottom (`mb_od`, same as the original. Exactly the island radius of 15) to an outer diameter of 32 at the top (`mb_top_d`, same as the outer diameter of the motor and the slits). Height 4.4 (see "MountBase and the M1.6 screws" below). The magnet clearance bore of inner diameter 12.5 (`mb_id`, same as the original) goes all the way through to the bottom. The floor above the encoder that the original had was dropped, because the magnet is too close to the chip for it to fit. U8 and C26 fit inside this bore (within radius 6.25). The window for the motor wires is the same 8×4 as the original (x 9 to 13, y±4, leaving a 2mm wall on the outside), on the +x side. Its inner wall slopes from x=9 at 1.4 below the motor seat (`wire_ramp_top`) to x=7 at the bottom (`wire_ramp_in`, the inner edge of the slot in the board, feature `mb_wire_ramp`, 2026-12-09), so the opening at the bottom is x 7 to 13 and covers the whole slot (x 7 to 10.5). The original MountBase has the same offset between its window (9 to 13) and the slot (7 to 10.5) with a vertical wall, so the wires had to pass through a 1.5 wide overlap. The wall between the ramp and the magnet bore is 0.75 at the bottom edge on the centerline. Three M1.6 clearance holes of φ1.8. The shaft for the display, the wiring groove and the light barrier (the φ43 flange) that the original had are not included. Printed with the top end down. Printed in clear material, with a pocket in the bottom face at (0, 9.0) to clear the LED lens (3.8×4.2, which is the 3.2×3.6 light hole in the board plus 0.3 on each side, depth 0.8 = lens 0.5 + 0.3, `led_lens_pocket`, 2026-12-07. Moved because the LED moved 2.2 toward the center from (0, 11.2). The wall between it and the magnet clearance bore is 0.65) |
| MountBase_SKView (print, hidden) | For using our motor, KnobHub_Latch and KnobCap_Large_Latch on the base PCB of the original SmartKnob View, inside its original enclosure and back plate, without the screen platform, screen PCB, LCD, glass and the original MountBase (2026-12-09). Same as our MountBase (bottom φ30 to top φ32, magnet clearance bore φ12.5, motor wire window 8×4 with the same wire ramp (`mbsk_wire_ramp`, starts 2.0 below the motor seat, `wire_ramp_top_sk`), three M1.6 clearance holes φ1.8 at (-10.25, 0) and (5.13, ±8.88)), without the LED lens pocket. 6.0 high (`mbsk_h`), the same as the original MountBase (motor seat 6.0 above the board, measured in `SmartKnob View`). The resulting gap between the magnet and the MT6701 (SOP-8, 1.75 high) is 2.05 (`sk_mag_gap = mbsk_h - sk_chip_h - mag_h`; the original design has 2.0, the MT6701 datasheet gives 0.5 to 2.0, typical 1.0, `docs/parts-check.md`). The original board has the same M1.6 holes and wire slot. Under the screw head there are board 1.2 + base 6.0 = 7.2, so M1.6×7 does not reach the motor, M1.6×8 goes 0.8 into the motor (the blind holes are about 1.5 deep), and ×9 or longer would bottom out: use M1.6×8. On the original board the rotor top is at 18.8 (18.75 in the original) and the bottom of the knob skirt at 4.9, which is 0.4 below the top face of the original enclosure and 2.9 above the tops of the side LEDs, with 1.5 radial clearance to the φ54 opening of the enclosure. Hidden, because it sits in the same place as our MountBase. `MountBase_SKView.step` is the export |
| TopPlate_Acrylic_2mm | 72mm square, corner R6.5, thickness 2. A φ34 hole in the center, φ3.4 in the four corners |
| Spacer x4 | Small round washer for M3 (JIS B 1256), polycarbonate. Outer diameter 6 (same as the screw head), hole 3.2, thickness 0.5. The part actually bought is the nylon WSS-PA-M3 (Misumi has no polycarbonate one with the same dimensions). The material in the model is still Polycarbonate, Clear |
| Tray (print, one piece) | The frame and the bottom are one piece. Outline 72mm square, corner R6.5, wall 2.5, 0.5 between the wall and the edges of the board. Bottom thickness 2.2 (`nut_t + nut_recess`), φ7 posts in the four corners, a hexagonal hole in the bottom of each post (width across flats 5.85 (see "Printed hole sizes"), depth 2.2). The screw hole is open through the ceiling of the hexagon. The one-layer membrane that used to close it (`bridge_membrane`) is suppressed since 2026-12-10. On the bottom face, as a mark for the position of the rubber feet, a φ8.3 ring-shaped cut (width 0.1, one layer deep, `foot_d`, `foot_mark_w`, `foot_mark_depth` = 0.2). The cut is only in the first layer, and the slicer draws round wall lines on both sides of it, so a ring is drawn within the diagonal lines of the infill |
| KnobHub (print, screwed to rotor) | The inner cover screwed to the three M1.6 holes in the top face of the rotor. A cylinder of outer diameter 37.2 (`hub_od`), radial clearance of 0.15 to the rotor (wall 2.45), top plate 1.6 (`hub_top_t`). For the M1.6 countersunk screws (CSPCS3P-SUS-M1.6-3, head φ2.8), a φ3.3, 90° countersink above the φ1.8 clearance holes. The skirt goes down to 0.3 above the bottom of the rotor (`hub_skirt` = `rotor_can_h - 0.3`, 8.7, z=8.5 to 17.2). The overlap with the cap is made long to reduce wobble and flex of the cap. It is not extended down beside the stator (a clearance to the stationary stator would be needed, and the inertia would also increase). Two O-ring grooves, upper and lower (bottom diameter 34.37 = `oring_groove_d`, width 2.4). The upper one is at z=16.6 (`oring_z`, a 1.0 land from the top face of the hub, `oring_land`), the lower one at z=11.61 (`oring_z2`). The hub is printed top face down, so in each groove the wall on the skirt side would start in mid air and sag: that wall is a 45° chamfer over the whole groove depth (`oring_groove_print_chamfer`, depth `oring_groove_depth` = 1.41, 2026-12-08). The wall on the top side stays square. The lower groove was raised by 0.91 to make room for its chamfer, which leaves a 0.5 land at the bottom of the skirt (`oring_land2`); the two O-rings are now 4.99 apart (5.9 before). `KnobHub.step` is the export for printing. The two are spaced apart to reduce sideways shift and tilt of the cap. The wall left under the grooves is 1.04. The outer diameter was increased from 35 to fit the O-ring cross-section of 1.78 in these grooves |
| KnobCap (print, snap-on) | The cover that goes over the KnobHub from above. A plain cup (inner diameter 37.4, outer diameter 40.4, wall 1.5, top 1.2) with no grooves or steps. A 0.8 chamfer on the outer edge of the top face (`cap_top_chamfer`). It does not need to be oriented, and the outside can be machined freely on a lathe or a mill. The inside bottom rests on the top face of the hub, which sets the height, and the pressing force is also transmitted here (`cap_top_gap` = 0). Rotation and retention are by the friction of the O-rings. A 0.5 chamfer on the inside of the bottom edge (to make it easier to ride over the O-rings). The skirt passes outside the stator and the MountBase and comes down to 0.8 (`cap_acr_gap`) above the top surface of the acrylic. The shape can be cut on a lathe alone, so it can be made to the same dimensions by 3D printing or by machining from aluminum |
| KnobCap_Large (print, snap-on) | A larger variant of the KnobCap (2026-12-09). The fit to the hub is the same as the KnobCap (inner diameter 37.4 with the 0.5 lead-in chamfer at the bottom edge, rests on the top face of the hub), so it fits the same KnobHub and O-rings. The inner wall around the hub ends flush with the bottom face of the hub skirt (z=8.5, `rotor_top_z - hub_skirt + capL_inner_end_offset`, offset 0), and the lead-in chamfer is at its new bottom edge. Both O-rings stay fully inside the wall (the lower one starts 1.7 above the top of the chamfer). Only the outer skirt goes down to 0.8 above the acrylic (z=3.3 to 20.0). Outer diameter 51.0 at the bottom of the skirt (`capL_od`), the largest diameter of the knob in `SmartKnob View` (there it is 51.0 at the bottom and narrows along a large arc to 48.1 at the top). The side tapers 6° (`capL_taper_deg`), narrower toward the top, so the top is 47.5 (`capL_top_d`, derived, 47.49). A 2.5 chamfer on the outer edge of the top face (`capL_top_chamfer`), which leaves a flat of 42.5 on top. Until 2026-12-10 the taper was 2.5° (top 49.5) and the chamfer 1.5; the top was narrowed by 2 and the chamfer enlarged for the look and the grip. The rim outside the KnobCap wall is hollowed from below by a ring groove to keep the inertia down: the inner wall stays 1.5 (`cap_wall`), the outer wall is 1.5 (`capL_wall`), and the top over the groove is 2.0 (`capL_roof_t`, 1.2 over the bore as before). The groove is 3.8 wide at the bottom, 2.26 at the top and 14.7 deep (below z=8.5 it is open all the way to the bore). Its top outer corner, behind the outer top chamfer, has a chamfer parallel to the outer one (`capL_in_chamfer`, 1.23). Its size is derived from `capL_top_chamfer`, `capL_taper_deg`, `capL_wall` and `capL_roof_t` so that the skin between the two chamfers is `capL_wall` thick (1.5; it would be 0.68 without the inside chamfer), so changing the outer chamfer or the taper keeps the wall. The chamfer feature fails if the derived size goes to zero or below, or beyond the width of the groove top. Printed top face down, the groove opens upward and the inside chamfer sits at the foot of the wall, so nothing overhangs inside; the outer top chamfer rises from the bed at 42° from horizontal. On a lathe it needs a face grooving tool about 15 deep, which is the hardest part to machine. Suppress the feature `capL_hollow_rim` for a solid rim. Volume 7,399 mm³ (KnobCap 4,325). The moment of inertia about the axis is 2.4 times that of the KnobCap. `KnobCap_Large.step` is the export |
| KnobHub_Latch (print, screwed to rotor) | A hub for the latch cap (2026-12-09). Same rotor mounting as the KnobHub (outer diameter 37.2, 0.15 radial clearance to the rotor, top plate 1.6, skirt to z=8.5, three M1.6 countersunk holes) without the O-ring grooves. On the outside, 6 keys (`latch_n`), 2.0 wide (`latch_key_w`) and 1.5 high (`latch_key_h`, tip at radius 20.1), from 2.0 above the bottom of the skirt (`latch_key_bottom`, z=10.5) up to the top. The top end of each key is a V with flanks at 45° per side (`latch_wedge_deg`, apex at the hub top face, truncated to a 0.6 flat at z=18.5, `latch_key_tip`). The outer bottom edge of the skirt has a 45° chamfer of 0.6 (`latch_hub_chamfer`, angle `latch_bead_release_deg`), which the bead of the cap snaps over. Printed top face down like the KnobHub; the key V faces lean 45° over the bed, the bottom chamfer is at the top of the print, so no supports. PLA 5.2 g. `KnobHub_Latch.step` is the export |
| KnobCap_Large_Latch (print, snap-on) | The KnobCap_Large with a latch in place of the O-rings, for 3D printing only (2026-12-09, redesigned the same day). The outside is identical (same `capL_*` parameters, plain, no slots or seams on the top or the side), and so are the hollow rim and the inside chamfer. Modelled on the original SmartKnob View, where 5 spokes on the RotorSpacer (1.5 wide, reaching the 45.0 bore of the knob) slide into 5 slots between ribs inside the knob (1.6 wide, 1.5 deep), the spoke tops stop on the slot ceilings, and a 0.125 bump on one wall of each slot catches under the bottom end of the spoke. Here there are no separate fingers: the 6 slots split the inner wall into 6 wide arc segments that work as the springs of a collet. The segments are thinned from the outside to 1.0 (`latch_seg_t`) from their lower end up to z=17.0, then widen at 45° to the full 1.5 under the roof. A continuous bead on the inside of their lower end (tip 0.15 inside the hub outer diameter, `latch_bead_engage`; lead-in face 30° from the push axis, `latch_bead_leadin_deg`; release face 45°, `latch_bead_release_deg`) snaps over the chamfered bottom edge of the hub. When seated, the release face overlaps the hub chamfer by 0.1 radially (`latch_bead_preload`), so the segments stay slightly bent outward and pull the cap down. The inner wall ends at z=8.62, just above the bottom of the hub. Torque: each slot ends at the top in a V that matches the key V (45° per side), and the pull of the bead seats every key on both V flanks, so there is no play in either direction. The straight parts of the keys have 0.15 per side of clearance (`latch_clr`) and do not touch. The V seats are the axial stop; the roof has a 0.2 pocket over the hub top (`latch_top_gap`, roof 1.0 thick there) so the hub top face is only a backstop and the two stops do not fight. The slot mouths have a 0.6 lead-in at 45° (`latch_slot_leadin`). Printed top face down: the V notches and the thinning step widen away from the bed, and the release face of the bead is a 45° overhang, so no supports. Estimates (flat plate, PLA E 3.5 GPa, friction 0.3, not measured): all segments together about 170 N/mm at the bead, root strain 0.33% when the bead passes the hub, about 27 N to push on, about 47 N to pull off, about 17 N preload pulling the cap onto the V seats. A width error of 0.1 per side on the keys or slots moves the seated cap 0.1 up or down (45° V), which the 0.1 preload and the 0.2 top gap absorb. To be tuned by test prints: `latch_bead_engage`, `latch_bead_preload`, `latch_seg_t`, `latch_clr`, `latch_top_gap`. PLA 8.1 g (volume 6,497 mm³), moment of inertia 3.64 kg·mm² (KnobCap 1.70). `KnobCap_Large_Latch.step` is the export. KnobHub_Latch and KnobCap_Large_Latch are shown, and the KnobHub, the O-rings, the KnobCap and the KnobCap_Large are hidden |
| O-ring AS568-027 NBR x2 (on hub) | Two AS568-027-1A (Misumi, inner diameter 33.05, cross-section 1.78, NBR 70). Fitted in the hub grooves they stretch 4.0%, and they are compressed 15% across the cross-section by the inner diameter of the cap (`oring_squeeze`). The model is drawn with the uncompressed cross-section, so the overlap with the cap is intended |
| Screw E-GCBSTSR3-10 (modeled) ×4 | Head φ6×0.8, hex socket 1.5, shank φ2.95×10 |
| Nut E-GSKNTR3 (modeled) ×4 | Width across flats 5.5, thickness 1.8 |

## Thin tray (2026-12-10)

The tray was thinned by 2.04 mm; the tables and the screw section below still describe the earlier tray (bottom at -7.9, floor 2.2, M3×10), and this section overrides them.

- The floor is a thin cover of 0.8 (`t_floor`, 4 layers). The nuts no longer sit in the floor but in the corner posts, which were widened from φ7 to φ9 (`post_d`): the hexagonal pocket is cut from the bottom through the floor into the post
- `clr_bot` = `t_pcb + 2 * usb_axis + t_sp - acr_gap - t_floor` = 3.86, chosen so that the USB-C hole (axis `usb_axis` = 1.63 below the back of the board) is centred in the height of the tray wall. J2 (3.4) has 0.46 of margin, SW1 on v0.1 (3.5) has 0.36
- Heights: bottom face -5.86, top of the floor -5.06, nut -5.06 to -3.26, ceiling of the hexagon -3.26 (2.6 from the bed, 13 layers), bridge membrane -3.26 to -3.06 (suppressed since 2026-12-10, and the ceiling is now at -3.16, see below), posts up to -1.2, USB hole -4.63 to -1.03, top of the wall 0.2
- Screw: M3×8 (E-GCBSTSR3-8, `screw_L`). The tip is at -5.5: 0.44 past the bottom face of the nut and 0.36 inside the bottom face of the tray. Between the nut and the back of the board there is 2.06 of post
- Overall height without the knob 23.06 (was 25.1), 25.86 with the KnobCap
- No bridge membrane (2026-12-10, the user's decision). The tray was printed with a 0.6 nozzle at a 0.3 layer pitch, and the bridge did not work: the membrane was one 0.2 layer from 2.6 to 2.8 above the bed, which falls between the slices at 0.3 pitch. The feature `bridge_membrane (1)` is suppressed, so the φ3.6 screw hole is open and the ceiling of the hexagon prints as a ring-shaped overhang 1.1 wide around it. To bring the membrane back, unsuppress the feature; its thickness is `bridge_layer_h` (now 0.3, one layer at that pitch). The pocket is 2.7 deep (`nut_recess` 0.9, was 0.8), 9 layers of 0.3, which is where a 0.3 pitch puts the ceiling anyway: ceiling -3.16, nut -4.96 to -3.16, 1.96 of post between the nut and the board, screw tip 0.54 past the bottom face of the nut. The floor (`t_floor` 0.8) is not a multiple of 0.3 either, and the slicer rounds it; it was left as it is
- Checked in Fusion: the tray only intersects the screws at the bridge membranes (intended); no placeholder part touches the φ9 posts
- USB pocket: the wall is thinned from the inside by `usb_pocket_d` over a width of 10, down to the top of the floor, and runs out at each end in an S curve of two tangent arcs over `usb_pocket_ramp` = 5 (sketch `usb_pocket_smooth`, drawn with numbers; replaces the rectangular `usb_pocket`)
- Corner posts: from the two points of each φ9 post nearest the middle of the tray, the outline runs straight (parallel to the walls) toward each wall and meets it with a concave quarter arc of `post_fillet` = 1.5 in plan view, so only a quarter of the cylinder remains visible (sketch `post_webs`, drawn with numbers, placed in the timeline right after the posts). The arcs meet the walls 6.0 from the screw axis. No placeholder part on the back of the v0.1 board touches them (checked with boolean intersections, hidden parts included)
- Not checked on real parts: a USB-C plug overmold about 6.5 thick would reach about 0.2 below the bottom face, so the rubber feet have to be thicker than that

## Ring relief over the hub screws (2026-12-28)

The inside of the roof of KnobCap_Large_Latch has a ring-shaped relief over the three M1.6 screw heads, so that a head standing a little proud of the KnobHub_Latch does not tilt the cap (the user's request). 0.4 deep (`cap_screw_relief_d`), 4.0 wide (`cap_screw_relief_w`), centred on the screw circle φ21 (`cap_screw_relief_pcd`), so φ17 to φ25. With `latch_top_gap` (0.2) a head can stand 0.6 above the top face of the hub before it touches. The roof is 0.6 thick over the ring (1.0 elsewhere inside the hub circle). Feature `capLL_screw_relief (1)`. `KnobCap_Large_Latch.step` and `cad/print/` are re-exported; `DetentDial_Assembly.step` and `.f3d` are not, and the other caps do not have the relief.

## Smaller KnobCap_Large_Latch with a rounded edge (2026-12-28)

At the user's request. This overrides the outside dimensions given in the tables, for the latch version only (KnobCap_Large stays at 51.0 with the chamfer).

- Outer diameter 48.0 at the bottom (`capLL_od`, was 51.0), same 6 degree taper and same height. About 47 is the lower limit with this latch, because the hub keys reach radius 20.1
- The 45 degree chamfer of the top edge is replaced by a radius of 5 (`capLL_corner_r`), tangent to the side. It is cut off where it is 30 degrees from the bed (`capLL_corner_start_deg`) so that it prints top face down without supports; the flat on top is 40.3 in diameter. Sketch `capLL_corner`, feature `capLL_corner (1)`; `capLL_top_chamfer` is suppressed
- Inside: the ceiling of the rim groove is 0.5 lower (`capLL_roof_t` = 2.5, the shoulder at the root of the segments is 0.1 below it), its chamfer is 0.4, and the slots end at radius 20.4 (was 20.7; the keys reach 20.1). The segments, the bead and the V seats are unchanged
- The only overlap with the hub is the bead preload (z 8.99 to 9.20). Not test printed yet

## Two-colour print of the latch cap (2026-12-28)

To help spread the LED light, the inside of the lower skirt of KnobCap_Large_Latch can be printed in white, with the KnobHub_Latch all white. The outside shape and the fits are unchanged.

- In Fusion the cap is split into two bodies, `KnobCap_Large_Latch_outer` and `KnobCap_Large_Latch_white` (sketch `capLL_white_split`, features `capLL_white_surface`, `capLL_white_split (1)`, `capLL_white_surface_remove`). The white layer is 0.45 thick (`capLL_white_t`, one wall line, the user's request), which leaves 1.05 of the 1.5 wall for the outside colour, and 8.7 high from the skirt end (`capLL_white_h`, z 3.3 to 12.0; it was 5.3 at first). By straight lines in the section, light from the side of the MountBase passes under the latch segments and reaches the skirt up to about z 12. Keep the height on a layer boundary. The segments stay in the outside colour, because a colour change across them could weaken the springs
- `KnobCap_Large_Latch_2color.step` is the export with the two bodies. `KnobCap_Large_Latch.step` and `.stl` are the same shape in one body, for a single-colour print
- `cad/print/KnobCap_Large_Latch_2color_A1mini_0.4n.3mf`: two parts in one object. Filament 1 is the outside colour, filament 2 is white. The wall generator is Arachne, so that the white layer is a single line
- `cad/print/KnobHub_Latch_white_A1mini_0.4n.3mf`: single colour. It is a separate file because on the same plate the filament would change on every layer up to the top of the hub
- Sliced with the Bambu Studio CLI (PLA Basic, 0.2 layers): 44 filament changes, about 116 min and 33 g for the cap, of which 7.1 g is the cap. Not printed yet, and the effect on the light is not measured

## Printed hole sizes (2026-12-10)

Widened on the user's request: the M3 holes in the tray and the bridge membrane are φ3.6 (`tray_hole_m3`, was 3.4), and the M1.6 holes in MountBase and MountBase_SKView are φ2.0 (`mb_hole_m16`, was 1.8). The hexagonal nut pockets are 0.4 larger than the first model in both directions: 6.05 across flats (`nut_clr` 0.55, was 0.15) and 2.6 deep (`nut_recess` 0.8, was 0.4). With that the nut was too loose in the printed tray, so on 2026-12-10 the width across flats went halfway back to the first model: 5.85 (`nut_clr` 0.35, sketch `nut_pockets AF5.85`, 6.75 across corners). The round holes stay as widened, and the depth is 2.7 (see "Thin tray"). The hexagons are drawn with numbers, so scale the sketch `nut_pockets AF5.85` together with `nut_clr` and run a recompute (the body did not follow until `computeAll`). The laser-cut acrylic and the spacer keep `hole_m3` = 3.4.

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
| KnobCap_Large, KnobCap_Large_Latch | 3.3 to 20.0 (same as the KnobCap). Inner wall 8.5 to 18.8 (latch: 8.62 to 19.0, roof pocket 18.8 to 19.0) |
| KnobHub_Latch keys | 10.5 to 18.8 (V from 17.8, flat tip at 18.5) |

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
| LED (SK6812MINI-EA, reverse mount, 1 pc) | the lens does not reach the front face (0.84 from the leads to the lens on the SK6812MINI-E drawing, board 1.2; corrected 2026-12-28), and up to about 0.94 on the back side (1.78 in total). The placeholder still has the old 0.5 / 0.5 | Values on the board side. The placeholder box is drawn to fit inside the light hole |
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
| L2 | 3 (`lc_nut_t`) | -6.2 to -3.2 | The same frame shape. Hexagonal holes in the four corners (width across flats 6.05 (see "Printed hole sizes")) |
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
- The motor wire exit is at radius about 9.4 to 13 (an estimate read from the drawing), and the slot in the board is at x=7 to 10.5. The wires pass through the MountBase window (x 9 to 13) and the ramp below it leads them to the slot (the original design has only the 1.5 overlap at x 9 to 10.5). To be checked on the real parts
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

## Encoder test jig for v0.1 (2026-12-29)

**Measure the screws first.** This section assumes M1.6×7. The ones in use on 2026-12-29 are probably ×8 (they held the 6.0 MountBase_SKView), and ×8 here would go 2.4 into the motor (limit about 1.5). With ×8 the spacer has to be 1.0 thicker

Holds the motor on the back of the v0.1 board, to check that the encoder on the front reads the magnet through the 1.2 board (the v0.2 layout turned over). `cad/print/EncoderTest_v0.1_back_motor_jig_A1_0.4n_PETG.3mf` (Bambu Lab A1, 0.4 nozzle, clear PETG, sliced as a check: about 15 min, 2 g, no support), the same shapes as STL, and a drawing in `EncoderTest_v0.1_back_motor_jig.png`. Not printed or fitted yet.

- Two parts with the same outline: a base 2.6 high and a spacer of 1.8. φ29, bore φ12.5, three φ2.0 holes, clear of LED1, C22, the four inner 2512 strain gauges and the motor wires. Flat, so either face can go down. Any PETG color
- Base between the board and the motor, spacer under the screw heads on the front. The total stays 4.4, so the M1.6×7 screws engage the motor by 1.4 as they do now. Never leave the spacer out: the screws would go too deep
- Magnet to board: 0.4 (nominal; the motor height is ±0.2)
- The rim of the magnet (φ11.5) comes right up to the inner pads of LED1. Cover those pads with Kapton tape

## Thin MountBase test on v0.1 (2026-12-29)

**Measure the screws first.** This section assumes M1.6×7. The ones in use on 2026-12-29 are probably ×8 (they held the 6.0 MountBase_SKView), and ×8 here would go 2.4 into the motor (limit about 1.5). With ×8 the spacer has to be 1.0 thicker

Tries a lower motor on the v0.1 board as it is (motor and encoder both on the front). `cad/print/MountBase_v0.1_3.8_and_back_spacer_0.6_A1_0.4n_PETG.3mf` (Bambu Lab A1, 0.4 nozzle, PETG, sliced as a check: about 18 min, 3 g, no support), with the two shapes as STL and a drawing of the spacer in `MountBase_v0.1_back_spacer_0.6.png`. Not printed or fitted yet, not modelled in Fusion.

- MountBase 3.8 high instead of 4.4, made from `MountBase.stl` by shortening the middle; the seat, wire ramp and lens pocket are unchanged. Magnet (2.2) and encoder (1.2) touch at 3.4, so the gap is 0.4 (nominal, the motor height is ±0.2), below the 1.0 recommended for the MT6835
- Spacer 0.6 on the back of the island, under the M1.6×7 heads: 1.2 + 3.8 + 0.6 = 5.6, so the screws still engage the motor by 1.4. Without it they go in 2.0 and may damage the motor. Clear of LED1, C22, the inner 2512 gauges and the wire slot
- Thin tray: 3.86 from the back of the board to the floor. Spacer 0.6 + head 0.55 = 1.15, which leaves 2.71. A 1.8 spacer (for a 2.6 MountBase) would leave 1.51
- The knob comes down by 0.6 too: the cap skirt is 0.2 above the acrylic instead of 0.8. Test without the acrylic first

### Spacer for the 4.4 MountBase with M1.6×8

`cad/print/MountBase_v0.1_back_spacer_1.0_for_M1.6x8_A1_0.4n_PETG.3mf` (and STL, PNG): the same outline, 1.0 thick, on the back of the island under the screw heads. 1.2 + 4.4 + 1.0 = 6.6, so ×8 engages the motor by 1.4. Leaves 2.3 to the floor of the thin tray (head 0.55; checked on `cad/print/Tray.stl`: 3.86 from the board to the floor, flat within radius 16). Sent to the A1 on 2026-12-29, not fitted yet. M1.6×7 needs no spacer with the 4.4 MountBase.

Something caught slightly when the motor was fitted with the 1.0 spacer (2026-12-29, cause not known; the screws may be about 9 long, not measured). `MountBase_v0.1_back_spacer_1.6_and_2.0_A1_0.4n_PETG.3mf` has two thicker ones. Engagement in the motor with the 4.4 MountBase: ×8 gives 0.8 with 1.6 and 0.4 with 2.0 (too little); ×9 gives 1.8 with 1.6 (too much) and 1.4 with 2.0. The 2.0 one leaves 1.3 to the floor of the thin tray (head 0.55).

Result (2026-12-29, the user's report): with the 4.4 MountBase and the **2.0 spacer** the catch is gone. The screws were probably too long and touched something inside the motor. Their length is still not measured; about 9 fits what was seen. For the v0.2 MountBase (2.6) the same screws would need a 3.8 spacer, which with the head (0.55) does not fit the 3.86 under the board, so v0.2 needs M1.6×5.
