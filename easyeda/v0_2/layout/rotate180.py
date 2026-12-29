"""Rotate the whole PCB 180 degrees about the origin (USB-C moves from the bottom edge to the top edge).

Run with the project closed in EasyEDA:  python3 layout/rotate180.py detentdial_v0_2/pcb/PCB1.epcb2
A 180 degree rotation negates every coordinate, keeps arc sweep angles, and adds 180 to object angles.
Only records of the PCB document are touched; footprints, symbols and fonts keep their own frames.
"""
import json, sys

def neg(v):
    return v if v is None or v == 0 else round(-v, 6)

def turn(a):
    return None if a is None else (a + 180) % 360

def path(p):
    """[x, y, 'L', x, y, ..., 'ARC', angle, x, y, ...] or a list of such paths."""
    if p and isinstance(p[0], list):
        return [path(q) for q in p]
    out, mode, buf = [], 'L', []
    for v in p:
        if isinstance(v, str):
            assert v in ('L', 'ARC') and not buf, v
            mode = v; out.append(v); continue
        buf.append(v)
        if mode == 'L' and len(buf) == 2:
            out += [neg(buf[0]), neg(buf[1])]; buf = []
        elif mode == 'ARC' and len(buf) == 3:
            out += [buf[0], neg(buf[1]), neg(buf[2])]; buf = []
    assert not buf
    return out

def rot(t, b):
    if t in ('LINE', 'ARC'):
        for k in ('startX', 'startY', 'endX', 'endY'): b[k] = neg(b[k])
    elif t == 'VIA':
        b['centerX'] = neg(b['centerX']); b['centerY'] = neg(b['centerY'])
    elif t == 'PAD':
        b['centerX'] = neg(b['centerX']); b['centerY'] = neg(b['centerY']); b['padAngle'] = turn(b['padAngle'])
        assert not b['padOffsetX'] and not b['padOffsetY'] and not b['specialPad']
    elif t in ('COMPONENT', 'STRING', 'ATTR'):
        if b.get('x') is not None:
            b['x'] = neg(b['x']); b['y'] = neg(b['y'])
        if t != 'ATTR' or b.get('x') is not None:
            b['angle'] = turn(b['angle'])
    elif t in ('POLY', 'REGION', 'POUR'):
        b['path'] = path(b['path'])
    elif t == 'POURED':
        for f in b['pourFill']: f['path'] = path(f['path'])
    else:
        return False
    return True

KNOWN_STATIC = {'DOCHEAD', 'META', 'CANVAS', 'LAYER', 'LAYER_PHYS', 'ACTIVE_LAYER', 'NET', 'PAD_NET', 'PRIMITIVE', 'RULE',
                'RULE_SELECTOR', 'RULE_TEMPLATE', 'SILK_OPTS', 'D3_ATTRIBUTE', 'PREFERENCE', 'PANELIZE'}

def main(fn):
    out, doc, n = [], None, {}
    for line in open(fn, encoding='utf-8').read().split('\n'):
        if not line:
            out.append(line); continue
        head, sep, body = line.partition('||')
        t = json.loads(head)['type']
        tail = '|' if body.endswith('|') else ''
        body = body[:-1] if tail else body
        if t == 'DOCHEAD':
            doc = json.loads(body)['docType']
        if doc == 'PCB' and body:
            b = json.loads(body)
            if rot(t, b):
                n[t] = n.get(t, 0) + 1
                line = head + sep + json.dumps(b, ensure_ascii=False, separators=(',', ':')) + tail
            else:
                assert t in KNOWN_STATIC, t
        out.append(line)
    open(fn, 'w', encoding='utf-8').write('\n'.join(out))
    print(n)

main(sys.argv[1])
