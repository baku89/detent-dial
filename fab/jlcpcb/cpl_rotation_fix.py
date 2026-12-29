"""Rotation corrections for JLCPCB's placement, on top of the CPL that EasyEDA exports.

JLCPCB's placement picture for the v0.1 order (2026-12-09) showed these parts turned 180 degrees
from the design: their orientation mark sat on the corner opposite our pin 1 (U1, U9, U10), the '+' (anode) sat on our cathode pad
(D1, D2), and the corner of the module with the antenna connector sat opposite our pin 1 (U6). The other polarized parts
(U2, U3, U4, U5, U7, LED1) matched. The board has no silkscreen polarity marks, so JLCPCB cannot correct these by itself.

Usage: python3 cpl_rotation_fix.py DetentDial_CPL_utf8.csv DetentDial_CPL_utf8_jlcfix.csv
After uploading the result, check every polarized part again in JLCPCB's placement preview before paying.
"""
import csv, sys

FIX = {  # designator: degrees to add
    'U1': 180,   # USBLC6-2SC6 (SOT-23-6)
    'U9': 180,   # ADS1220IPWR (TSSOP-16)
    'U10': 180,  # ADS1220IPWR (TSSOP-16)
    'U6': 180,   # ESP32-S3-MINI-1U
    'D1': 180,   # SMF5.0A (SOD-123FL)
    'D2': 180,   # SMF6.0A (SOD-123F)
}

src, dst = sys.argv[1], sys.argv[2]
rows = list(csv.reader(open(src, newline=''), delimiter='\t'))
head = rows[0]; d, r = head.index('Designator'), head.index('Rotation')
done = []
for row in rows[1:]:
    if row[d] in FIX:
        old = row[r]; row[r] = str(int((float(old) + FIX[row[d]]) % 360)); done.append((row[d], old, row[r]))
missing = sorted(set(FIX) - {x[0] for x in done})
csv.writer(open(dst, 'w', newline=''), delimiter='\t', quoting=csv.QUOTE_ALL).writerows(rows)
print('changed', done, 'missing', missing)
