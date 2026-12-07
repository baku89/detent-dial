# Dimensions of the motor (SparkFun ROB-20441)

The values used for the component `Motor ROB-20441 (EM3215)` in the Fusion `DetentDial_Assembly`, and their sources. In the coordinates, the top surface of the board is z=0 and up is positive.

## Sources

- A: SparkFun product page (https://www.sparkfun.com/products/20441)
  - The connector is a Molex 51021-0300. The mating part on the board side is a Molex 53261-0371 (SMD) or similar
  - The mounting holes look like through holes in the datasheet, but they are actually blind holes, and a screw goes in only about 1.5mm. A longer screw may damage the motor
- B: Datasheet (linked from the product page): Shenzhen Once Top Motor "OT-EM3215D2450Y1R-BEZE" Customer Confirmation, revision A0, 2022-09-23. The outline drawing on page 8 (Motor appearance diagram)
  - https://cdn.sparkfun.com/assets/e/b/2/8/3/OT-EM3215_DC_Brushless_Gimbal_Motor_3_Phase_Datasheet.pdf
- C: The section "32mm Rotor, Hollow Shaft, Diametric magnet" in `smartknob/README.md`
- D: The Fusion model of the original design (`BLDCMotor` and `SmartKnob View` in the `Smartknob` project in the user's Fusion). Measured by hand by the author; the user parameters are diameter 32, magnet_diameter 11.5, inner_diameter 5.9, height 12.75

## Dimensions used

| Item | Value | Source |
|---|---|---|
| Outer diameter (both stator and rotor) | φ32.0 (tolerance given as ±0.025) | B, C, D |
| Overall height (including the magnet) | 15.0±0.2 | B, C |
| Body height (without the magnet) | 12.8±0.2 (12.75 in D) | B, C, D |
| Rotor (can) height | 9.0 | B, C |
| Height of the step on the stator side | 3.5 | B, D |
| Gap between stator and rotor | 0.3 (12.8-9.0-3.5). Drawn as a φ30 neck | Calculated from B; the diameter is an estimate |
| Magnet | φ11.5±0.1, protrudes 2.2 from the stator face (15.0-12.8). 2.25 in D | B, D |
| Hollow shaft | φ5.9 (+0.1/-0.1) | B, C |
| Mounting holes on the stator face | 3-M1.6×0.35, PCD φ20.5±0.1, 120° spacing. Blind holes 1.5 deep in the model | B; depth from A |
| Holes on the top face of the rotor | 3-M1.6×0.35 and 2-φ2.0, both on PCD φ21.0±0.1 | B |
| Wire exit | A notch on the +x side of the stator face, radius about 9.4 to 13, about 8mm wide. A recess 0.5 deep in the model | Estimate read off the drawing in B by scale |
| Lead wires | 3 wires, length 30 (+1/-5), 3-pin at 1.25mm pitch (Molex 51021-0300) | A, B |
| Poles | 8 poles, 3 phases, outrunner | B |

## Check against the holes in the board

- The stator mounting holes are on PCD φ20.5, which matches MM1(-10.25, 0), MM2(5.13, 8.88) and MM3(5.13, -8.88) on the board (radius 10.25, 120° spacing)
- In the outline drawing, the wire exit and one of the holes are 180° opposite each other. With the wire exit facing +x (the side of the slot at (8.75, 0) in the board), the holes are at 180° and ±60°, which matches MM1 to MM3
- The wires in the model drop straight down as three wires at x=10.0 inside the slot (the real exit is at radius 9.4 to 13, so the wires are bent slightly inward to enter the slot)

## Heights in the original design (values read from `SmartKnob View` in D)

- With the top surface of the original board as z=0, the stator face is at z=6.0, the bottom of the magnet is at z=3.75, and the top of the MT6701 (SOIC-8, height 1.75) is at z=1.75. The gap between the magnet and the chip is 2.0mm
- The original MountBase is 6.0 high up to the motor seat, and the M1.6 clearance holes are φ1.8. At the center, a shaft (φ5.5) that supports the display extends up through the hollow shaft to the top
- In this assembly, the MountBase was made 5.4mm so that the gap is the same 2.0mm with the MT6835 (height 1.2) (parameter `mag_gap`, `mb_h = chip_h + mag_gap + mag_h`)
