# Measured geometry of the original board (view_base)

Values read from the Edge.Cuts and hole coordinates in `smartknob/electronics/view_base/view_base.kicad_pcb`. In KiCad coordinates the center is (100, 100) and Y is positive downward. The values below are relative to the center (mm).

## Outline

- 81.2mm square (±40.6), corner R4
- USB-C cutout at the middle of the bottom edge, x=±4.62 (Edge.Cuts inside the footprint, about 6.2mm deep, corner R0.5)
- Board thickness 1.2mm (stackup: copper 35µm / FR4 1.11mm / copper 35µm). The original README says "1.2mm is required by the mechanical design (not the standard 1.6mm)"

## Island and slits

- Island radius 15.0mm
- Ring-shaped slit: inner radius r15.0, outer radius r16.0 (1mm wide). It is interrupted at the positions of the 4 beams
- Beams: 4 beams at 0°/90°/180°/270°. Width 5.0mm (±2.5mm from the beam centerline)
- Radial slits on both sides of each beam: 1mm wide (2.5 to 3.5mm from the centerline), extending from the ring to r=23.79, ending in an R0.5 semicircle
- Beam length: about 8.3mm, from the island edge at r15 to the slit ends at r≈23.3
- The beam roots (where the ring meets the radial slits) have a fillet of about R0.5

## Holes

| Use | Position | Hole diameter | Notes |
|---|---|---|---|
| Slot for the motor wires | Center (+8.75, 0), 3.5×7mm (x 7.0 to 10.5, y ±3.5), corner R0.75 | | Keep |
| Round hole for the display wiring | (−7.07, +7.07) | φ3.0 | Remove |
| Motor mount fixing (M1.6) | r=10.25, 120° spacing ((−10.25, 0), (+5.13, ±8.88)) | φ1.7, pad φ2.4 | On the island, fixes the MountBase |
| M2 (ISO7380) | (0, ±29.8), (±29.8, 0) | φ2.2, pad φ3.5 | For fixing the original enclosure |
| M2 (ISO7380, locked) | (±35, 0) | φ2.2, pad φ3.5 | Same as above |

- The original MT6701 (SOIC-8) is on the **front side (F.Cu)** at (0, 0), rotated 180°. The same side as the motor

## Impact on the new design

### Board thickness

- `easyeda-brief.md` specified 1.6mm, but the original design is 1.2mm. The bending stiffness of a beam is proportional to the cube of its thickness, so at 1.6mm it becomes about 2.4 times stiffer, and the strain for the same pressing force drops to about 0.56 times (strain ∝ 1/t²). The dimensions of the 3D-printed parts such as the motor mount also assume 1.2mm
- The new design also uses 1.2mm (decided. JLC offers 1.2mm at no or very little extra cost)

### Encoder side and gap

**Decision (2026-12-06): the MT6835 goes on the front side and is soldered by hand.** The back-side plan below was dropped because there were several reports on Discord that the magnet is weak (chapter 4 of `docs/discord-notes.md`). The MountBase leaves a gap above the chip, as in the original design

- In the original design, the magnet and the MT6701 faced each other on the same side (the front side). The MountBase supports the motor while leaving a gap above the MT6701 (height 1.75mm)
- If the MT6835 is placed on the back side in the new design, the 1.2mm board comes between the magnet and the chip. On the other hand, there are no longer any parts on the front side, so the motor can be brought closer to the board
- Approach: remake the MountBase and close the gap between the bottom of the magnet and the top surface of the board to 0.3 to 0.5mm. The gap seen from the top of the chip is "gap + board 1.2mm", about 1.5 to 1.7mm, which is within the 1.0 to 3.0mm recommended for the MT6835 (since the chip is mounted face down, in practice a small difference from the package thickness is added to the distance to the die)
- Fallback: mount only the MT6835 on the front side (this makes the board double-sided, which raises the PCBA cost and changes the look of the top side)
- Check the position of the bottom of the magnet on the real motor or in the Fusion model, and measure the magnetic field once the motor arrives

## Outline of the new design (decided 2026-12-06)

- 66mm square, corner R3.5 (concentric with the screw holes in the four corners), no diagonal cuts. The dimensions of the island, slits, beams and motor wire slot are the same as in the original design
- However, the slits and beams are rotated by -45° so that the beams point to the four corners. The slot and the M1.6 holes keep their original orientation (the slot is on the right. As on the original board, this is to place the motor connector near the slot). This is to place USB-C at the center of the bottom edge (the strain resistors beyond the beams reach 27.5mm from the center, so USB-C cannot be placed on the extension of a beam)
- Generation script: `easyeda/v0_1/layout/outline_geom.py` (coordinates in `outline.json`)
- Screw holes in the four corners: M3, (±29.5, ±29.5), hole φ3.2, pad φ6.0. No parts are placed within a radius of 3.5mm, for the screw head and nut
- M1.6 (motor mount fixing): (-10.25, 0), (5.13, ±8.88). The center of the wiring slot is (8.75, 0). Both are the same as in the original design
- The original round hole (for the display wiring) is removed
- The two tilt axes are at 45° to the edges of the board. The coordinates are rotated in firmware
