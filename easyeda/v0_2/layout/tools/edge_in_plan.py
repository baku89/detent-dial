import sys
exec(open('libf9.py').read().replace('v02_fin','v02_e0'))
from shapely.ops import unary_union
from shapely.affinity import translate
T='TOP';B='BOTTOM';I='INNER_2'
C={c['designator']:c for c in d['components']}
# comp -> (x,y,extra rotation)   mm, y down
MV=dict(R9=(-25.3,-16.6,0),U4=(-25.67,-13.1,0),C6=(-24.4,-10.75,180),D1=(-25.17,-8.6,0),R5=(-25.0,-6.2,0),
 U3=(-12.2,-25.95,0),C4=(-8.8,-27.1,0),C5=(-7.4,-25.95,0),R4=(-15.5,-25.95,180),R3=(-15.5,-24.95,0),
 C8=(-25.7,5.9,0),C12=(-26.78,9.03,0),C11=(-19.5,6.15,0),
 U2=(8.8,-25.95,0),C1=(12.9,-26.9,0),C2=(12.4,-25.5,0))
pads=[]
for p in d['pads']:
    c=p.get('component'); g=pshape(p); q=(p['at']['x'],p['at']['y'])
    if c in MV:
        x,y=C[c]['at']['x'],C[c]['at']['y']; X,Y,r=MV[c]
        g=translate(rotate(g,r,origin=(x,y)),X-x,Y-y); s=-1 if r==180 else 1; q=(X+s*(q[0]-x),Y+s*(q[1]-y))
    pads.append(dict(id='p',n=p.get('net') or '%s.%s'%(c,p['number']),L=p['layers'],k='p',g=g,P=[q],c='%s.%s'%(c,p['number'])))
AT={p['c']:p['P'][0] for p in pads}
KT=[('VMOT',B,-30,-23,-17,-7.5),('VMOT_RAW',B,-28.5,-27,-15.2,-13.8),('3V3',B,-27,-22,-14.5,-11),('IMOT_SENSE',B,-30,-25,-13,-10),
 ('MOT_EN',B,-13,-10,-27,-24),('GND',B,-11.2,-10.5,-25.1,-24.2),('MOT_FAULT',B,-16,-13,-29,-24),('TPS_ILIM',B,-17,-13,-28,-26),('TPS_ILIM',I,-17,-13,-28,-26),
 ('3V3',B,-17,-15.5,-29,-26.5),('VMOT_RAW',B,-15,-13,-29,-28),('VSYS',B,-11,-7.5,-29,-26),('VSYS',I,-7.8,-5.9,-26.2,-23.3),
 ('VMOT',B,-29,-28,8,8.3),('GND',B,-29,-28,7,7.5),('DRV_CP',B,-27,-26.4,9.2,10),('DRV_CP',T,-26.7,-26.2,9.2,10.8),
 ('VSYS',B,6.5,7.6,-28.2,-24.2),('3V3',B,8.5,12.3,-28,-25.2),('3V3',T,10.2,10.6,-25.4,-25.2)]
EX=[('VMOT_RAW',I,(-17.2,-28.2),(-14.1,-28.2)),('IMOT_SENSE',T,(-29.4,13.5),(-29.4,-11.2)),('3V3',T,(22.4,-13.4),(10.5,-25.3)),
 ('VMOT',B,(-27.7,8.4),(-28.3,8.14)),('VMOT',B,(-27.52,9.25),(-28.03,8.73)),('VMOT',B,(-24.8,7.9),(-23.5,6.6)),('VMOT',B,(-24.8,7.9),(-25,8.1)),('VMOT',B,(-23.5,6.6),(-22.9,5.9)),
 ('VMOT',B,(-26.5,6.6),(-27.2,5.9)),('GND',B,(-25.1,7),(-25.2,5.9))]
KV=[('IMOT_SENSE',-29.4,-11.2),('MOT_EN',-12.9,-24.7),('GND',-10.81,-24.98),('TPS_ILIM',-14.1,-27.2),('TPS_ILIM',-15.9,-27.2),('VMOT_RAW',-14.1,-28.2),('VSYS',-7.7,-26.1),('DRV_CP',-26.52,9.32),('3V3',10.3,-25.3)]
nr=lambda a,b:math.dist(a,b)<.03
dele=[];keep=list(pads);used=set()
for t in d['copper']['fixed']['tracks']:
    P=[(q['x'],q['y']) for q in t['points']];n=N(t);x=False
    for i,(m,l,a,b,c,e) in enumerate(KT):
        if m==n and l==t['layer'] and all(a<=u<=b and c<=v<=e for u,v in P): x=True;used.add(i)
    for i,(m,l,u,v) in enumerate(EX):
        if m==n and l==t['layer'] and (nr(P[0],u) and nr(P[-1],v) or nr(P[0],v) and nr(P[-1],u)): x=True;used.add('e%d'%i)
    (dele if x else keep).append(dict(id=t['id'],n=n,L=[t['layer']],k='t',g=LineString(P).buffer(t['widthMm']/2),P=P))
for v in d['copper']['fixed']['vias']:
    q=(v['at']['x'],v['at']['y']);n=N(v);x=False
    for i,(m,a,b) in enumerate(KV):
        if m==n and nr(q,(a,b)): x=True;used.add('v%d'%i)
    (dele if x else keep).append(dict(id=v['id'],n=n,L=ALL,k='v',g=Point(q).buffer(v['diameterMm']/2),P=[q]))
print('unused',[k for k in list(range(len(KT)))+['e%d'%i for i in range(len(EX))]+['v%d'%i for i in range(len(KV))] if k not in used])
new=[]
def L(n,l,w,*P):
    P=[AT[p] if isinstance(p,str) else p for p in P]
    for a,b in zip(P,P[1:]): new.append(dict(id='n',n=n,L=[l],k='t',w=w,P=[a,b],g=LineString([a,b]).buffer(w/2)))
def V(n,x,y): new.append(dict(id='n',n=n,L=ALL,k='v',P=[(x,y)],g=Point(x,y).buffer(.25)))
# --- left, above J2: R9 -> U4 -> D1
L('VMOT_RAW',B,.5,(-27.2,-15.1),(-26.85,-14.5)); L('VMOT_RAW',B,.4,(-26.85,-14.5),'U4.3')
L('VMOT',B,.5,'R9.2',(-23.95,-15.2),(-24.85,-14.3)); L('VMOT',B,.4,(-24.85,-14.3),'U4.4')
L('VMOT',B,.5,'U4.4',(-25.5,-14.05),(-25.67,-13.88),(-25.67,-10.2),(-26.4,-9.45),(-26.8,-8.6),(-27.4,-7.95))
L('3V3',B,.3,(-25,-13.3),(-24.7,-12.4),'U4.5','C6.1')
V('IMOT_SENSE',-27.3,-11.2); L('IMOT_SENSE',B,.15,'U4.1',(-27.3,-11.2)); L('IMOT_SENSE',T,.15,(-27.3,-11.2),(-29.4,-9.1),(-29.4,13.5))
L('MOT_EN',B,.15,(-25.8,-7.6),'R5.1')
# --- top, left of J1: U3
V('VMOT_RAW',-14.4,-26.95); L('VMOT_RAW',B,.4,'U3.6',(-14.4,-26.95)); L('VMOT_RAW',I,.5,(-17.2,-28.2),(-15.65,-28.2),(-14.4,-26.95))
L('TPS_ILIM',B,.15,'U3.5','R4.1'); L('MOT_FAULT',B,.15,'U3.4','R3.2',(-14.9,-24.3))
L('3V3',B,.3,'R3.1',(-16.25,-24.95),(-16.6,-25.3),(-16.6,-26.8))
V('GND',-15.6,-26.75); L('GND',B,.2,'R4.2',(-15.6,-26.75))
V('MOT_EN',-12.4,-25.2); L('MOT_EN',I,.15,(-12.9,-24.7),(-12.4,-25.2)); L('MOT_EN',B,.15,'U3.3',(-11.6,-25.0),(-12.4,-25.2))
V('GND',-9.85,-25.9); L('GND',B,.3,'U3.2',(-9.85,-25.9))
V('VSYS',-7.95,-25.15); L('VSYS',B,.4,'U3.1',(-9.3,-27.0),(-9.25,-26.7),(-8.6,-26.05),'C5.1',(-7.95,-25.15)); L('VSYS',B,.3,'C4.1',(-9.25,-26.7))
L('VSYS',I,.4,(-7.95,-25.15),(-6.2,-23.4),(-6,-23.4))
# --- left, below J2
L('VMOT',B,.4,(-26.5,6.6),'C8.1'); L('GND',B,.3,(-25.1,7),'C8.2')
L('VMOT',B,.4,'C12.2',(-27.5,8.25)); V('DRV_CP',-27.1,9.6); L('DRV_CP',B,.2,'C12.1',(-27.1,9.6)); L('DRV_CP',T,.2,(-27.1,9.6),(-27.1,9.9),(-26.3,10.7))
L('VMOT',B,.4,'C7.1',(-23.2,6.5)); L('VMOT',B,.5,(-23.2,6.5),(-24.9,8.2))
L('VMOT',B,.4,'C11.1',(-19.5,7.2)); V('GND',-19.5,4.9); L('GND',B,.3,'C11.2',(-19.5,4.9))
# --- top, right of J1: U2
L('VSYS',B,.4,(7,-24.3),(7,-24.9)); L('VSYS',B,.2,'U2.1',(6.9,-25.05),(6.6,-25.35),(6.6,-26.55),(6.9,-26.85),'U2.3')
L('3V3',B,.3,(8.6,-27.3),(8.8,-27.1),(8.8,-25.75),(9.5,-25.05),'U2.5',(11.2,-25.0),(11.7,-25.5),'C2.1','C1.1')
V('3V3',11.0,-24.6); L('3V3',B,.3,(11.2,-25.0),(11.0,-24.6)); L('3V3',T,.3,(11.0,-24.6),(11.2,-24.6),(22.4,-13.4))
hole=unary_union([Polygon([(p['x'],p['y']) for p in c]) for c in d['cutouts']]); bad=0
hot=new+[p for p in pads if p['c'].split('.')[0] in MV]
for i,t in enumerate(hot):
    for o in keep+new:
        if o is t: continue
        if o['n']!=t['n'] and set(o['L'])&set(t['L']):
            q=o['g'].distance(t['g'])
            if q<.152: bad+=1;print('CLR',t['n'],t.get('c') or t['k'],t['L'][0],[(round(a,2),round(b,2)) for a,b in t['P']],'|',o['n'],o['k'],o.get('c'),[(round(a,2),round(b,2)) for a,b in o['P'][:2]],round(q,3))
    if t['g'].distance(hole)<.299: print('EDGE',t['n'],t['P'],round(t['g'].distance(hole),3))
    if t['k']=='v':
        for o in keep+new:
            if o['k']=='v' and o is not t and math.dist(o['P'][0],t['P'][0])<.55: print('HOLE',t['n'],o['n'],t['P'])
for n in sorted({t['n'] for t in new}|{t['n'] for t in dele}):
    A=[t for t in keep+new if t['n']==n]; par=list(range(len(A)))
    def f(a):
        while par[a]!=a: a=par[a]
        return a
    for i in range(len(A)):
        for j in range(i):
            if set(A[i]['L'])&set(A[j]['L']) and A[i]['g'].intersects(A[j]['g']): par[f(i)]=f(j)
    g={}
    for i,a in enumerate(A): g.setdefault(f(i),[]).append(a.get('c') or (a['k'],a['P'][0]))
    if n!='GND': print(n,len(g),[v[:6] for v in g.values()] if len(g)>1 else '')
hl={}
for p in pads: hl.setdefault(p['c'].split('.')[0],[]).append(p['g'])
hl={c:unary_union(v).convex_hull for c,v in hl.items()}
for c in MV:
    print(c,[round(v,2) for v in hl[c].bounds],sorted((round(hl[c].distance(h),2),o) for o,h in hl.items() if o!=c and hl[c].distance(h)<.45))
print('del',len(dele),'new',len(new),'bad',bad)
f3=lambda q:[round(q[0],3),round(q[1],3)]
json.dump(dict(move={c:[*v] for c,v in MV.items()},delete=[t['id'] for t in dele],vias=[[t['n'],*f3(t['P'][0])] for t in new if t['k']=='v'],lines=[[t['n'],t['L'][0],t['w'],*f3(t['P'][0]),*f3(t['P'][1])] for t in new if t['k']=='t' and math.dist(*t['P'])>.01]),open('edge_in.json','w'))
