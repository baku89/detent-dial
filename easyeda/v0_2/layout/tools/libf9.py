# Helpers for silk_refs_place.py. v02_fin.json = output of export_pcb_routing_board, in the working directory.
import json,math
from shapely.geometry import LineString,Point,box,Polygon
from shapely.affinity import rotate
d=json.load(open('v02_fin.json'))['board'];N=lambda t:t.get('net') or t.get('netName') or ''
ALL=['TOP','INNER_1','INNER_2','BOTTOM']
def pshape(p):
    s=p['shape'];x,y=p['at']['x'],p['at']['y'];w,h=s.get('widthMm') or s.get('diameterMm'),s.get('heightMm') or s.get('diameterMm')
    if w is None:
        q=s.get('points') or s.get('outer') or s['polygon']['outer'];P=[(a['x'],a['y']) for a in q]
        if max(abs(a) for z in P for a in z)<8 and math.hypot(x,y)>8: P=[(x+a,y+b) for a,b in P]
        return Polygon(P)
    g=box(x-w/2,y-h/2,x+w/2,y+h/2)
    if s['kind']=='circle': g=Point(x,y).buffer(w/2)
    return rotate(g,p.get('rotationDeg',0),origin=(x,y))
def obst(layer,skipnet=()):
    o=[]
    for t in d['copper']['fixed']['tracks']:
        if t['layer']==layer and N(t) not in skipnet: o.append((N(t),'track',LineString([(q['x'],q['y']) for q in t['points']]).buffer(t['widthMm']/2)))
    for v in d['copper']['fixed']['vias']:
        if N(v) not in skipnet: o.append((N(v),'via',Point(v['at']['x'],v['at']['y']).buffer(v['diameterMm']/2)))
    for p in d['pads']:
        if layer in p['layers'] and (p.get('net') or '') not in skipnet: o.append((p.get('net') or p.get('component') or p['number'],'pad '+str(p.get('component'))+'.'+str(p['number']),pshape(p)))
    return o
