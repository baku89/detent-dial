# Part stock check and review of component values (2026-12-06)

Search results from the JLCPCB parts library (jlcpcb.com/parts), checked by eye on 2026-12-06. Stock changes daily, so check again on the EasyEDA BOM screen before ordering.

## 1. Stock check results

| Part | Part number | LCSC | JLC stock | Verdict |
|---|---|---|---|---|
| MCU module | ESP32-S3-MINI-1-N8 | C2913206 | 19,832 | OK |
| Motor driver | TMC6300-LA | C5196961 | **0** | **Out of stock** (back order only) |
| Motor driver | TMC6300-LA-T | C5274455 | **0** | **Out of stock** (back order, lead time shown as 17 days) |
| Current-limit switch | TPS2553DBVR | C55266 | 30,741 | OK |
| Current sense amplifier | INA180A2IDBVR | C192764 | 31,197 | OK |
| LDO | AP2112K-3.3TRG1 | C51118 | 25,208 | OK (C23380830 is the same part number with 102,288) |
| 24bit ADC | ADS1220IPWR | C48263 | 18,936 | OK |
| Magnetic encoder | MT6701CT-STD | C2856764 / C3003196 / C5451785 | **0** | **Out of stock** |
| Magnetic encoder (alternative) | MT6701CT-ACD-R | C3202694 | 3,241 | Same SOP-8, supports I2C / SSI. The difference in configuration from STD needs checking |
| USB-C | TYPE-C-31-M-12 | C165948 | 358,846 | OK |
| USB ESD | USBLC6-2SC6 | C7519 | 4,375 | OK (another lot of the same part number, C2827654, has 190,870) |
| Level shifter | SN74LV1T34DBVR | C100024 | 13,803 | OK |
| Motor connector | Molex 532610371 | C293630 | 43,551 | OK |

All parts except the tactile switch are in the Extended category (a feeder fee is charged per part).

## 2. Candidates for the parts that were undecided

| Part | Recommendation | LCSC | JLC stock | Reason |
|---|---|---|---|---|
| Strain resistor | 2512 1kΩ ±1% ±100ppm (UNI-ROYAL 25121WF1001T4E) | C54315 | 44,435 | See section 3 below. A 1% part from the same manufacturer as C19866 in the original design |
| Strain resistor (if staying with 330Ω) | 2512 330Ω ±1% (CRH2512F330RE04Z) | C175302 | 2,922 | The original C19866 (±5%) has 74,715 in stock, but its spread easily takes the signal out of the ADC range |
| Shunt | 1206 50mΩ ±1% 1/3W (1206W3F500MT5E) | C127691 | 63,104 | 50mW at 1A. The temperature coefficient is large, but it is good enough for current monitoring |
| TVS | SMF5.0A (SOD-123FL) | C193402 | 407,529 | Standoff 5V, clamp 9.2V. Within the limits of both the TMC6300 (11V) and the DRV8311 (20V) |
| Tactile switch | TS-1187A-B-A-B (5.1mm square, height 1.5mm) | C318884 | 448,795 | **Basic part**. Note that when mounted on the back side it is hidden inside the enclosure (section 4) |
| LED (top-emitting option) | SK6812MINI-HS (3535) | C2922787 | 82,781 | Shines downward when mounted on the back side |
| LED (side-emitting option) | SK6812SIDE-A-RVS (same as the original design) | C2890037 | 50,700 | The PCBA category is "Standard Only". SK6812SIDE-A (C5378721) has 4,152 in stock |

## 3. Value of the strain resistors

- The ADS1220 reads the difference between the midpoint of a half bridge and the midpoint of the reference half bridge. The spread of the resistors becomes the offset of the differential voltage directly
- With ±5% resistors, the worst-case offset is 3.3V×2.5%≈±80mV. This can saturate not only the ADS1220 gain of 128 (±16mV) but also gain 32 (±64mV)
- With ±1%, the worst case is about ±16mV. At gain 32 it fits with margin, and the zero point can be tracked by automatic correction in firmware
- With 1kΩ, the current of the 5 bridge pairs drops from about 25mA (330Ω) to about 8mA, and the self-heating per resistor also drops from about 8mW to about 3mW. The ADS1220 measures ratiometrically, so the sensitivity does not change when the excitation current drops
- For these reasons, **ten 2512 1kΩ ±1% resistors (C54315)** are recommended

## 4. Position of the tactile switch

- All parts are on the back side, so the BOOT / RESET buttons are hidden inside the bottom acrylic and the frame
- With native USB, normal flashing only needs a reset over USB, but if the firmware is broken, the device cannot be recovered unless BOOT can be pressed
- Options: place it just inside an edge of the frame and make a thin hole in the bottom acrylic (pressed with a pin). Or use a side-actuated switch that can be pressed from the side of the frame

## 5. ILIM resistor of the TPS2553

Equations from the datasheet (SLVS841G) (RILIM in kΩ, IOS in mA, recommended range 15 to 232kΩ):

- IOS(nom) = 23950 / RILIM^0.977
- IOS(min) = 25230 / RILIM^1.016
- IOS(max) = 22980 / RILIM^0.94

| RILIM | Min | Nominal | Max |
|---|---|---|---|
| 20kΩ | 1.20A | 1.28A | 1.38A |
| 24.9kΩ | 0.96A | 1.04A | 1.12A |
| 27kΩ | 0.89A | 0.96A | 1.04A |
| 24.9kΩ∥68kΩ (18.2kΩ) | 1.32A | 1.41A | 1.50A |

- **Recommendation: RILIM=24.9kΩ (nominal 1.04A)**
- The motor has a line-to-line resistance of about 9Ω, so even at maximum torque at 5V the supply side draws about 0.5A. A 1A limit is enough, so the ILIM_HI switching circuit does not need to be fitted (GPIO7 becomes free)
- If more margin is wanted in future on hosts that supply 1.5A or more, putting 68kΩ in parallel with the 24.9kΩ gives a nominal 1.41A. However, the MCU and LED current is also taken from the same VBUS, so manage it with an upper limit in firmware so that this alone does not use up the host's 1.5A

## 6. Pin assignment of the ESP32-S3-MINI-1

Checked against Table 3-1 of the datasheet (v1.7): all GPIOs used in section 4 of `easyeda-brief.md` (1, 2, 4 to 18, 19, 20, 38 to 44, 47, 48) are brought out to pins on the MINI-1-N8. No problem.

- GPIO39 to 42 are shared with JTAG (MTCK, MTDO, MTDI, MTMS). By default JTAG over USB is used, so they can be used as GPIO as they are
- GPIO15 and 16 are shared with the 32kHz crystal, but no crystal is fitted, so there is no problem
- GPIO26 is used for PSRAM on the N4R2, but it is free on the N8 (not used this time)

## 7. Handling the TMC6300 being out of stock (decision needed)

Options:

1. **Use the TMC6300 by back order (Pre-order)**. The circuit stays as in the original design. The order is held until the part arrives through JLC's global sourcing. Considering small-volume production as a product, the thin supply is a concern
2. **Replace it with the TI DRV8311H (C5218862, WQFN-24 3×3mm, 19,835 in stock)**
   - 3 to 20V, 5A peak, 6x / 3x PWM. Hardware-configured version (the H sets the mode with resistors, no SPI needed)
   - Built-in current sense amplifier for each of the 3 phases (no external shunt needed). With FOC, torque can be controlled from the actual phase currents, which can improve the quality of the haptics
   - Reading the 3 CSA outputs needs 3 more ADC1 pins (GPIO1 to 10). If ILIM_HI is dropped to free GPIO7, and the 6 PWM lines are moved from GPIO8 to 13 to pins outside ADC1 (GPIO11 to 14, 21, 33 and so on), GPIO7 to 9 can be given to the CSA. The pin table will be redone after the replacement is decided
   - The circuit and footprint are new, so build it from the recommended circuit in the datasheet (charge pump, AVDD capacitor and so on)
3. The STSPIN233 (C2653468, 1.8 to 10V) is passed over because its stock is low at 366

In my opinion, option 2 (DRV8311H) is the leading choice.

## 8. Peripheral parts carried over from the original circuit (from the netlist of view_base.kicad_sch)

- TMC6300: VS=5V, VIO/STDBY=3V3, 100nF between VCP and VS (C15), 100nF on 1V8OUT (C21), BRUV and BRW tied directly to GND (no current sense), a 10kΩ pull-down on each of the 6 PWM inputs (R7 to R12), DIAG to the ESP32
- MT6701: VDD and MODE to 3V3 (MODE=High for SSI), 2.2kΩ pull-ups on CLK and DO (R16, R15), CSN directly to the ESP32. ANALOG/PWM and PUSH are not connected
- USB-C: 5.1kΩ on CC1 and CC2 (R1, R2)

## 9. Re-examination and opinions (2026-12-06, addendum)

### 9.1 DRV8311H is recommended for the motor driver

- The TMC6300 has 0 stock at JLC, and its supply is thin as well. The DRV8311HRRWR (C5218862) has 19,835 in stock at $2.29 each
- The biggest advantage is the built-in phase current sense amplifiers (low-side, 3 phases). Torque can be controlled by the actual current and not only by voltage, so the feel of detents and viscosity becomes less dependent on the motor temperature and unit-to-unit variation
- Settings (the GAIN, SLEW and MODE pins are each set by a resistor or by tying directly to AVDD / AGND)
  - MODE=AVDD: 3x PWM, OCP 5A. The 3 INHx lines carry the PWM, and the 3 INLx lines are joined and connected to a single GPIO, so that Low puts the outputs in Hi-Z (the motor freewheels)
  - GAIN=AVDD: 2V/A. With a line-to-line resistance of about 9Ω at 5V, the phase current is at most about 0.55A, so the output swing is about ±1.1V
  - SLEW: start at around 75V/µs (47kΩ to AGND). Adjust for the balance between EMI and efficiency
- External parts required: 0.1µF between VM and CP, 0.1µF + 10µF or more on VIN_AVDD, a capacitor on AVDD (see the datasheet)
- The current sense offset is equivalent to ±50mA at most, so calibrate at startup (zero current)
- Note: low-side current sensing requires the ADC to be read at the center of the PWM. Check SimpleFOC's support for low-side current sensing on the ESP32-S3 before writing the firmware

### 9.2 MT6835 is recommended for the encoder (MT6701-ACD as backup)

| | MT6835GT-STD-R | MT6701CT-ACD-R |
|---|---|---|
| LCSC | C2932578 | C3202694 |
| JLC stock | 5,344 | 3,241 |
| Price | $4.91 | $1.93 |
| Resolution | 21bit | 14bit |
| Interface | SPI (4-wire) | SSI (3-wire) |
| Package | TSSOP-16 | SOP-8 |

- Viscosity, virtual inertia and damping all use angular velocity. The lower the angle noise, the cleaner the velocity, and the smoother the feel, with no graininess. The difference of about $3 is for the core of this product, so I think it is worth paying
- The SimpleFOC driver collection (Arduino-FOC-drivers) has one for the MT6835
- To check: whether the strength of the magnet built into the motor and the air gap of the original design fall within the recommended field range of the MT6835
- Put its SPI on a different bus from the ADS1220 (SPI2 and SPI3 of the ESP32-S3). The encoder is read on every pass of the FOC loop, so it must not contend with the ADC readout

### 9.3 Improved wiring of the ADS1220

The original plan (AIN0=MID_N, AIN1=REF_MID, AIN2=MID_S, AIN3=REF_MID) wastes one input. With the following wiring, the difference between opposite beams can be measured directly.

- ADC1: AIN0=MID_N, AIN1=MID_S, AIN2=REF_MID, AIN3=free
- ADC2: AIN0=MID_E, AIN1=MID_W, AIN2=REF_MID, AIN3=free
- The slide (Y) is read directly as AIN0−AIN1 (N−S). The noise and temperature drift of the reference bridge are not added
- The press is the sum of AIN0−AIN2 and AIN1−AIN2 (each beam − reference)
- The freed AIN3 can take an NTC placed near the beams and be used for temperature compensation (optional)

### 9.4 Power

- The ILIM_HI switching circuit is removed (section 5)
- The INA180 stays in V1. The supply current can be estimated to some extent from the DRV8311 phase currents, but I want to confirm by measurement that the USB supply limit is properly respected. Whether to remove it in the production version will be decided then
- The VMOT bulk capacitance is ceramic, not electrolytic (two or three of about 22µF 10V). It fits within a height of 4mm and there is no concern about lifetime. Capacitance drops with DC voltage, so choose a higher voltage rating
- The capacitors on the 3V3 side also affect the USB inrush current, so do not make the total too large (22µF and 10µF near the ESP32 are enough)

### 9.5 BOOT is the only button

- An ESP32-S3 with native USB enters download mode if USB is plugged in while BOOT is held. A RESET button is not needed
- BOOT is placed near an edge of the frame and pressed with a pin through a thin hole in the bottom acrylic
- The 10kΩ and 1µF on EN stay. EN is brought out to a test pad

### 9.6 LED

- Four SK6812MINI-HS (C2922787) placed near the four corners of the board are recommended. Stock is plentiful, and since it is a 3535 top-emitting part, it shines downward when mounted on the back side
- For light to leak through the slits, light reflected by the bottom acrylic has to get around under the board. Making the inside of the frame white or milky white makes it brighter
- With all LEDs fully on, up to about 200mA flows, so include this in the firmware's power limit calculation

### 9.7 Proposed pin assignment (for DRV8311H + MT6835)

EN of the TPS2553 and nSLEEP of the DRV8311 can share the same signal (MOT_EN). The FAULT outputs are both open drain as well, so they are combined into one line (10kΩ to 3V3).

| Signal | GPIO | Notes |
|---|---|---|
| CC1_SENSE / CC2_SENSE | 1 / 2 | ADC1 |
| IMOT_SENSE | 4 | ADC1, INA180 |
| SOA / SOB / SOC | 5 / 6 / 7 | ADC1, DRV8311 current sense |
| INHA / INHB / INHC | 8 / 9 / 10 | PWM |
| INL_EN | 11 | INLA to INLC connected together |
| MOT_EN | 12 | TPS2553 EN + DRV8311 nSLEEP, pulled down with 100kΩ |
| MOT_FAULT | 13 | TPS2553 FAULT + DRV8311 nFAULT |
| LED_DATA | 14 | Via SN74LV1T34 |
| ENC_CS / SCK / MOSI / MISO | 15 / 16 / 17 / 18 | MT6835 (SPI3) |
| USB D- / D+ | 19 / 20 | Fixed |
| ADC_SCLK / MOSI / MISO | 38 / 39 / 40 | Shared by the ADS1220s (SPI2) |
| ADC_CS1 / ADC_CS2 | 41 / 42 | |
| UART TX / RX | 43 / 44 | For debugging |
| ADC_DRDY1 / ADC_DRDY2 | 47 / 48 | |
| BOOT | 0 | Button |
| Free | 21, 26 | |

### 9.8 Cost

- JLC Extended parts carry a feeder fee per type (about $3 per type). The current configuration has about 15 Extended types, which alone comes to around $45
- Choose passives from Basic. Just unifying values (reusing the same values such as 10kΩ, 100nF and 10µF) also reduces the number of types

## 10. Compatibility of the MT6835 with the magnet built into the motor (checked in the datasheets, 2026-12-06)

Compared using the MT6835 and MT6701 datasheets (Chinese versions) taken from the JLC part pages.

| | MT6701 (original design, proven) | MT6835 (new design) |
|---|---|---|
| Principle | Hall elements. Measures the field perpendicular to the chip surface | AMR. Measures the field parallel to the chip surface |
| Required field | 20 to 100mT (200 to 1,000Gauss) | 30 to 1,000mT |
| Recommended gap (distance between the chip surface and the magnet) | 0.5 to 2.0mm (typical 1.0mm) | 1.0 to 3.0mm |
| Recommended magnet | Diameter 6mm, thickness 2.5mm | Diameter 10mm, thickness 2.5mm |
| Allowed eccentricity | 0.3mm | 0.3mm |
| Package height | 1.75mm (SOP-8) | 1.2mm (TSSOP-16) |

### Gap

- The MT6835 chip is 0.55mm lower, so placed at the same position the gap widens by 0.55mm
- If the gap of the original design is within the MT6701 range (0.5 to 2.0mm), it becomes 1.05 to 2.55mm with the MT6835, which is within the MT6835 range (1.0 to 3.0mm)
- Only if the gap of the original design is less than 0.5mm does it fall below the MT6835 lower limit of 1.0mm. This is unlikely

### Field strength

- The lower limit is 30mT for the MT6835, against 20mT for the MT6701. The measured direction also differs (perpendicular versus parallel)
- Directly below a diametrically magnetized magnet, the component parallel to the chip surface dominates. The MT6701 picks up the perpendicular component with Hall elements slightly off center, so the parallel component directly below is generally stronger. For this reason, an arrangement that works with the MT6701 is likely to exceed 30mT with the MT6835 as well
- AMR is used in saturation at 30mT or more, so there is no concern about the field being too strong (upper limit 1,000mT)
- However, the dimensions and strength of the magnet built into the motor are not published, so this is not backed by numbers. Once the motor arrives, measuring the field once at the position of the original design with a commercial gaussmeter or a Hall sensor would make it certain

### Conclusion

- I judge that it is fine to go ahead with the MT6835. The only risk is the case where "the field does not reach 30mT", and that is unlikely
- As insurance, check the gap of the original design when designing the enclosure in Fusion, and make it possible to close the gap through the thickness of the 3D-printed parts

### Changes to the circuit (from the recommended circuit in the datasheet)

- 0.1µF or more between VDD and VSS. Adding a TVS on VDD as an EMC measure is strongly recommended (added optionally)
- CAL_EN (pin 4) and TEST_EN (pin 13) have internal 250kΩ pull-downs. TEST_EN is for the manufacturer's testing, so it can be left unconnected
- **Connect CAL_EN to GPIO21 of the ESP32**. For self-calibration, CAL_EN is driven High while the motor turns at a constant speed (400 to 800rpm by default, can be lowered to 25rpm by register), and when this continues for 64 revolutions or more, the chip corrects the nonlinearity caused by magnet eccentricity and so on and writes it to the EEPROM. The INL after correction is typically ±0.07° or less. The device can calibrate by turning itself with the motor, so this can be put into the process after assembly. After calibration the chip has to be powered off once (unplugging and replugging USB is enough)
- SPI is mode 3 (CPOL=1, CPHA=1), with a clock of up to 16MHz. There is a mode for reading the 21bit angle continuously
- U, V, W, A, B, Z and OUT (PWM) are not connected. However, OUT reports the self-calibration status (50% duty while running, 25% on failure, over 99% on success), so bringing it out to a test pad is convenient. The status can also be read from SPI register 0x113

## 11. MT6826S as a replacement for the MT6835 (checked in the datasheets, 2026-12-08)

The MT6835 (C2932578) was out of stock at LCSC and DigiKey, and the parts JLC holds can only be used for its own PCBA. U8 is hand-soldered, so a loose part was needed. The MT6826SGT-STD-R (C27636731, datasheet v1.1, January 2024) was chosen.

| | MT6835GT-STD-R | MT6826SGT-STD-R |
|---|---|---|
| Package and pins | TSSOP-16 | TSSOP-16, same pin assignment for pins 1 to 16 |
| Resolution | 21bit | 15bit (32,768 per turn, about 0.011°) |
| INL, factory calibration | ±0.5° typical, ±1.0° max | Same |
| INL after self-calibration (CAL_EN) | ±0.07° | ±0.07° (front page), ±0.1° (table) |
| Transient noise (BW=5) | 0.0015° rms | Same |
| Delay | 10µs | Same |
| Required field | 30 to 1,000mT | Same |
| SPI | Mode 3, up to 16MHz, commands 0011 read, 0110 write, 1100 EEPROM | Same |

- The wiring on the board (CAL_EN to GPIO21, OUT to a test pad, TEST and TEST_EN to GND) works without change
- Only the bit layout of the angle registers differs, so the firmware reads 15 bits
- The accuracy (INL) is the same. The coarser resolution adds a quantization step of 0.011°, which is still finer than the original MT6701 (14bit, about 0.022°)
- The MT6825 (C5144620) is also TSSOP-16, but pin 4 is a programming supply (HVPP) and pin 13 is an error output, which is tied to GND on this board, so it cannot be used

