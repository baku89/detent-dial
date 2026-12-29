"""Make the BOM and CPL to upload to JLCPCB from the files that EasyEDA exports.

Two things are changed (2026-12-29, from JLCPCB's own upload page):
- Format: JLCPCB answered "Failed processing the CPL file" to the tab-separated EasyEDA export, and took comma-separated files
  with only the columns of its samples. The values are the same. D1 and D2 (same part, two footprint names) share one BOM line,
  or JLCPCB leaves both unselected.
- Rotation: the parts in FIX were turned 180 degrees in JLCPCB's placement preview. U7 (SOT-23-5) shows it without doubt:
  its three legs sat on the side with two pads. The list is NOT the one of v0.1 (there U1 needed it and U3, U5, U7 did not).

Usage: python3 cpl_rotation_fix.py
After uploading, compare the pink pin-1 dot of every polarized part with the white dot on the board's silkscreen.
"""
import csv, os

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = {'U3': 180, 'U5': 180, 'U7': 180, 'U9': 180, 'D1': 180, 'D2': 180}

def read(name):
    return list(csv.DictReader(open(os.path.join(HERE, name), encoding='utf-8-sig', newline=''), delimiter='\t'))

def write(name, head, rows):
    with open(os.path.join(HERE, name), 'w', encoding='utf-8', newline='') as f:
        w = csv.writer(f); w.writerow(head); w.writerows(rows)

cpl = read('DetentDial_v0_2_CPL_utf8.csv')
assert set(FIX) <= {r['Designator'] for r in cpl}
write('DetentDial_v0_2_CPL_upload.csv', ['Designator', 'Mid X', 'Mid Y', 'Layer', 'Rotation'],
      [[r['Designator'], r['Mid X'], r['Mid Y'], {'T': 'Top', 'B': 'Bottom'}[r['Layer']],
        '%g' % ((float(r['Rotation']) + FIX.get(r['Designator'], 0)) % 360)] for r in cpl])

bom = {}
for r in read('DetentDial_v0_2_BOM_utf8.csv'):
    line = bom.setdefault(r['Supplier Part'], [r['Comment'].replace('Ω', 'ohm'), [], r['Footprint'], r['Supplier Part']])
    line[1] += r['Designator'].split(',')
write('DetentDial_v0_2_BOM_upload.csv', ['Comment', 'Designator', 'Footprint', 'JLCPCB Part #'],
      [[c, ','.join(d), f, p] for c, d, f, p in bom.values()])
names = [d for l in bom.values() for d in l[1]]
assert sorted(names) == sorted(r['Designator'] for r in cpl)
print(len(cpl), 'parts,', len(bom), 'BOM lines')
