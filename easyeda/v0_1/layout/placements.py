# Manual placement (native mm, y-up). (x, y, rot, layer) layer "B" bottom / "T" top
import math
SIZE = {
 **{c: (1.848, 1.048) for c in "C2 C3 C5 C6 C7 C8 C11 C14 C15 C16 C17 C18 C20 C21 C22 C23 C24 C25 C26 C28 C29 C30 C31 C32 C33 C34 C35 C36 C37".split()},
 **{r: (1.939, 1.048) for r in "R1 R2 R3 R4 R5 R7 R8 R9 R10 R11 R12 R13 R14 R15".split()},
 **{r: (7.923, 3.964) for r in "R20 R21 R22 R23 R24 R25 R26 R27 R28 R29".split()},
 **{c: (2.78, 1.42) for c in "C1 C4 C12 C13 C27".split()},
 **{l: (3.005, 2.508) for l in "LED1 LED2 LED3 LED4".split()},
 **{c: (3.927, 1.858) for c in "C9 C10 C19".split()},
 "U8": (5.75, 7.971), "U9": (5.75, 7.971), "U10": (5.75, 7.971),
 "D1": (4.978, 2.005), "FB1": (2.848, 1.372), "J1": (10.358, 8.472), "J2": (10.208, 6.281),
 "R6": (4.673, 2.209), "SW1": (5.658, 4.094), "U1": (3.358, 3.878), "U2": (3.418, 4.213),
 "U3": (4.308, 3.328), "U4": (3.327, 3.981), "U5": (4.119, 3.908), "U6": (16.14, 20.5), "U7": (4.014, 3.028),
}
OFFSET = {"U6": (0, 2.45)}

P = {}
# strain half bridges: outer (EXC side, pin1 toward center), inner (pin1 MID outward)
for o, i, deg in (("R20", "R21", 45), ("R22", "R23", 315), ("R24", "R25", 225), ("R26", "R27", 135)):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    P[o] = (round(23.5 * c, 3), round(23.5 * s, 3), deg, "B")
    P[i] = (round(15.6 * c, 3), round(15.6 * s, 3), (deg + 180) % 360, "B")
# encoder (top, hand soldered)
P["U8"] = (0, 0, 0, "T"); P["C26"] = (1.9, 4.75, 180, "T")
# ESP32: antenna to +x (NE), flush with the top edge
P["U6"] = (-2.45, 24.68, 90, "B")
P["C20"] = (-11.0, 18.7, 90, "B"); P["C19"] = (-11.5, 22.2, 90, "B")
P["R13"] = (-14.6, 21.9, 90, "B")
P["R12"] = (-15.0, 25.8, 0, "B"); P["C18"] = (-15.0, 24.5, 0, "B")
# USB and power (bottom edge)
P["J1"] = (0, -29.26, 180, "B")
P["U1"] = (0, -22.6, 0, "B")
P["R1"] = (3.2, -23.6, 90, "B"); P["R2"] = (-3.2, -23.6, 90, "B")
P["U2"] = (-14.5, -27.8, 0, "B"); P["C2"] = (-14.5, -24.6, 0, "B"); P["C3"] = (-17.5, -26.6, 90, "B"); P["C4"] = (-17.5, -29.6, 90, "B")
# BOOT button: side push, actuator out of the bottom edge next to USB-C
P["SW1"] = (-8.6, -31.27, 180, "B")   # tab pads 0.30 mm from the edge; stem tip 0.25 mm past the edge (Alps land: tip is 2.05 from the boss holes)
P["U3"] = (8.8, -27.8, 0, "B"); P["C5"] = (6.6, -24.6, 0, "B"); P["R3"] = (11.8, -26.8, 90, "B")
P["R4"] = (9.0, -24.6, 0, "B"); P["R5"] = (11.8, -29.6, 90, "B"); P["C1"] = (8.0, -31.6, 0, "B")
P["R6"] = (14.2, -24.0, 90, "B"); P["U4"] = (15.6, -28.6, 0, "B"); P["C6"] = (18.4, -26.6, 90, "B")
# LEDs on the beam extension lines (diagonals), as far in as the outer strain resistors allow
LED_R = 29.0   # LED short side along the diagonal; 0.29 mm from the outer strain resistor body
# chain order NW -> SW -> SE -> NE: the data line never has to cross the top edge past the antenna (2026-12-06)
for d, cap, deg in (("LED1", "C22", 135), ("LED2", "C23", 225), ("LED3", "C24", 315), ("LED4", "C25", 45)):
    c, s_ = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    P[d] = (round(LED_R * c, 3), round(LED_R * s_, 3), (deg + 90) % 360, "B")
    pc, ps = math.cos(math.radians(deg + 90)), math.sin(math.radians(deg + 90))
    P[cap] = (round(LED_R * c + 2.4 * pc, 3), round(LED_R * s_ + 2.4 * ps, 3), deg, "B")
P["U7"] = (-19.5, 24.2, 0, "B"); P["C21"] = (-22.6, 24.2, 90, "B")   # LED level shifter next to the ESP32 and LED1 (NW)
# motor (right). Wire slot at (8.75, 0) -> solder pads (MOTPAD) innermost, J2 right behind them in line, mouth facing the slot.
# The driver cluster sits below J2 (shifted 5 mm down), closer to the power path and to the MCU bus that comes up from the south.
P["J2"] = (22.4, 0.0, 90, "B")
DY = -5.0
for d, (x, y, r) in {
    "U5": (28.3, 0.0, 90),
    "C11": (24.4, -4.45, 90), "C8": (25.65, -4.45, 90), "C7": (26.9, -4.45, 90),
    "R9": (28.15, -4.45, 90), "R10": (29.4, -4.45, 90), "R11": (30.65, -4.45, 90),
    "C15": (28.3, -7.05, 90), "C16": (29.55, -7.05, 90), "C17": (30.8, -7.05, 90),
    "C12": (24.5, -7.6, 90), "C9": (26.5, -7.6, 90), "C10": (25.5, -11.0, 0),
    "C13": (28.7, 3.7, 90), "R8": (30.3, 3.4, 90), "R7": (31.8, 0.4, 90), "C14": (31.8, -2.0, 90),
}.items():
    P[d] = (x, round(y + DY, 3), r, "B")
P["D1"] = (28.5, -18.6, 0, "B")   # TVS moved right: the SE beam slit and LED2/C23 are left of it
# ADCs (left). U9 rot 0 and U10 rot 180 so both 3V3/REFP rows face the gap between them
P["U9"] = (-22.5, 6.0, 0, "B"); P["U10"] = (-22.5, -6.0, 180, "B")
P["C29"] = (-22.5, 1.2, 0, "B"); P["C30"] = (-19.8, 1.2, 0, "B")
P["C31"] = (-22.5, -1.2, 0, "B"); P["C32"] = (-25.0, -1.2, 0, "B")
P["R14"] = (-24.4, 10.8, 0, "B"); P["R15"] = (-20.6, -10.8, 0, "B")
P["C33"] = (-18.4, 4.2, 90, "B"); P["C35"] = (-18.4, 6.6, 90, "B")
P["C34"] = (-26.5, -4.0, 90, "B"); P["C36"] = (-26.5, -6.3, 90, "B")
P["R28"] = (-29.6, 4.2, 90, "B"); P["R29"] = (-29.6, -4.2, 90, "B"); P["C37"] = (-26.7, 0.0, 90, "B")
P["FB1"] = (-24.3, -12.6, 0, "B"); P["C27"] = (-27.6, -12.6, 0, "B"); P["C28"] = (-21.3, -12.6, 0, "B")

EXTRA_PADS = {
  # debug pads: top side, round, 2.54 pitch, on the upper hole line (y=+29.5), left of the ESP32 so nothing is above its antenna
  # (antenna area x=5.15..10.25) and the bottom side behind them is free for the legend (names ending in _T are top side)
  "DBG_T": ([(round(-24.48 + 2.54 * i, 3), 29.5, n) for i, n in enumerate(['EN', 'BOOT', '3V3', 'GND', 'UART_TX', 'UART_RX'])], 1.6),
  "MOTPAD": ([(17.65, -2.5, "MOT_A"), (17.65, 0.0, "MOT_B"), (17.65, 2.5, "MOT_C")], (2.5, 1.5)),  # innermost frame spot, just outside the ring slit
  "MM": ([(-10.25, 0, ""), (5.125, 8.877, ""), (5.125, -8.877, "")], 3.0),
}
