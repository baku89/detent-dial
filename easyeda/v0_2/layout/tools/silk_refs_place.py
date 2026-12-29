exec(open('libf9.py').read().replace('v02_fin','v02_e1'))
import random,numpy as np,shapely,sys
from shapely.ops import unary_union
from shapely.affinity import translate
from PIL import ImageFont
F=ImageFont.truetype('/Users/baku/Library/Fonts/Geist-VariableFont_wght.ttf',1000)
try: F.set_variation_by_name('Regular')
except Exception: pass
SZ=1.016; LIM=26.8
def tw(t,s=SZ): return F.getlength(t)/1000*s, .73*s
GR=[['C16','C17','C18'],['R11','R12','R13','R14'],['R6','R7'],['C31','C32','C33','C34'],['C29','C30'],['C28','R16'],['C35','C36']]
NAME={0:'C16-C18',1:'R11-R14',2:'R6 R7',3:'C31-C34'}
by={};side={}
for p in d['pads']:
    c=p.get('component')
    if c: by.setdefault(c,[]).append(pshape(p)); side[c]='B' if 'BOTTOM' in p['layers'] else side.get(c,'T')
hull={c:unary_union(v).convex_hull for c,v in by.items()}
hull['J1']=box(-4.8,-30,4.8,-22.8); hull['J2']=box(-30,-5,-23.4,5)
for c,y in(('LED1',10.2),('LED2',-10.2)): hull[c]=unary_union([hull[c],box(-1.9,y-1.7,1.9,y+1.7),box(-1.9,min(y*1.3,y),1.9,max(y*1.3,y))]).convex_hull
hull['U8']=hull['U8'].buffer(.1)
cut=[Polygon([(p['x'],p['y']) for p in c]) for c in d['cutouts']]
board=Polygon([(p['x'],p['y']) for p in d['outline']]).buffer(0); inner=box(-LIM,-LIM,LIM,LIM)
BEAM=[('R24-R25',1,-1,315),('R22-R23',-1,-1,45),('R26-R27',1,1,45),('R20-R21',-1,1,315)]
BC=21.75; BEAMB=[]
for t,sx,sy,r in BEAM:
    w,h=tw(t); BEAMB.append(rotate(box(sx*BC-w/2,sy*BC-h/2,sx*BC+w/2,sy*BC+h/2),45 if sx*sy>0 else -45,origin=(sx*BC,sy*BC)))
def texts():
    o=[]
    for t,x,y,v in [('Detent Dial',-13.25,-28.5,0),('v0.2',13.25,-28.5,0),('baku89.com/detent-dial',-13.25,28.5,0),('CERN-OHL-S-2.0',13.25,28.5,0),('Based on SmartKnob',-28.5,13.25,1),('by Scott Bezek',-28.5,-13.25,1),('GND • 3V3 • TX',28.5,-14.8,1),('RX • IO1 • IO2',28.5,11.7,1)]:
        w,h=tw(t,1.27); h=1.2
        if v: w,h=h,w
        o.append(box(x-w/2,y-h/2,x+w/2,y+h/2).buffer(.45))
    o.append(box(-1.5,27.4,1.5,29.7)); o+=[box(-1.4,y-.45,1.4,y+.45).buffer(.4) for y in(10.81,-10.81)]; return o
def obstacles(s):
    lay='BOTTOM' if s=='B' else 'TOP'; o=[c.buffer(.5) for c in cut]+([b.buffer(.45) for b in BEAMB] if s=='B' else [])
    for p in d['pads']:
        if lay in p['layers']: o.append(pshape(p).buffer(.12))
    o+=[Point(x,y).buffer(3.4) for x in(-26.5,26.5) for y in(-26.5,26.5)]
    if s=='B':
        o+=texts()
        o+=[Point(x,-y).buffer(.25) for x,y in((25.06*-1,-13.41),(11.65,-24.95))]
    o+=[h.buffer(.22) for c,h in hull.items() if side[c]==s]
    return unary_union(o)
OB={s:obstacles(s) for s in 'BT'}
for u in OB.values(): shapely.prepare(u)
vias=[Point(v['at']['x'],v['at']['y']).buffer(.22) for v in d['copper']['fixed']['vias']]; vt=shapely.STRtree(vias)
used=set(sum(GR,[]))|{'R%d'%i for i in range(20,28)}|{'LED1','LED2','U8','C38','C39','C40'}
allb=[pshape(p) for p in d['pads'] if 'BOTTOM' in p['layers']]
for (t,*_),b in zip(BEAM,BEAMB): print('R beam',t,'pad',round(min(q.distance(b) for q in allb),2),'cut',round(min(q.distance(b) for q in cut),2),'vias',sum(q.intersects(b) for q in vias)); items=[(NAME.get(i,' '.join(g)),g) for i,g in enumerate(GR)]+[(c,[c]) for c in by if c not in used]
def cands(t,g):
    s=side[g[0]]; own=unary_union([hull[c] for c in g]); own=own.convex_hull if len(g)>1 else own
    cx,cy=own.centroid.x,own.centroid.y; vert=abs(cx)>abs(cy)+.3
    w,h=tw(t); 
    if vert: w,h=h,w
    b=own.bounds; oth=[(c,hh) for c,hh in hull.items() if c not in g and side[c]==s and hh.distance(own)<6]; ot=shapely.STRtree([hh for _,hh in oth]) if oth else None
    r=[]; R=3.4
    xs=np.arange(b[0]-w/2-R,b[2]+w/2+R,.1); ys=np.arange(b[1]-h/2-R,b[3]+h/2+R,.1)
    X,Y=np.meshgrid(xs,ys); X=X.ravel();Y=Y.ravel(); B=shapely.box(X-w/2,Y-h/2,X+w/2,Y+h/2)
    ok=shapely.contains(inner,B)&~shapely.intersects(OB[s],B); D=shapely.distance(own,B); ok&=D<R
    for i in np.nonzero(ok)[0]:
        q=B[i]; dd=D[i]; al=min(abs(X[i]-cx)/ (1+w/2),abs(Y[i]-cy)/(1+h/2)); 
        c=3*max(0,dd-.3)+.8*al+.45*len(vt.query(q,predicate='intersects'))
        out_=(abs(X[i])-abs(cx)) if vert else (abs(Y[i])-abs(cy)); c+=.9*max(0,out_-.15)
        for _,hh in oth:
            e=hh.distance(q)
            if e<dd+.15: c+=1.2+1.5*(dd+.15-e)
        r.append((c,round(float(X[i]),2),round(float(Y[i]),2),q))
    r.sort(key=lambda a:a[0]); 
    # thin out
    out=[]
    for a in r:
        if all(abs(a[1]-o[1])+abs(a[2]-o[2])>.25 for o in out): out.append(a)
        if len(out)>=60: break
    return out,vert,s
C=[]; 
for t,g in items:
    o,v,s=cands(t,g); C.append((t,g,o,v,s)); 
    if not o: print('R none',t)
n=len(C); conf={}
B=[[a[3] for a in c[2]] for c in C]
import itertools
nb=[[] for _ in range(n)]
M={}
for i,j in itertools.combinations(range(n),2):
    if C[i][4]!=C[j][4] or not B[i] or not B[j]: continue
    if shapely.union_all(B[i]).distance(shapely.union_all(B[j]))>.3: continue
    m=np.array([[a.distance(b)<(.5) for b in B[j]] for a in B[i]]); 
    if m.any(): M[i,j]=m; M[j,i]=m.T; nb[i].append(j); nb[j].append(i)
best=None
import time; T0=time.time()
for seed in range(40):
    if time.time()-T0>40: break
    rnd=random.Random(seed); st=[0 if B[i] else -1 for i in range(n)]
    UN=9
    def cost(i,k): 
        if k<0: return UN
        return C[i][2][k][0]+sum(7 for j in nb[i] if st[j]>=0 and M[i,j][k,st[j]])
    for T in np.geomspace(3,.05,120):
        for i in rnd.sample(range(n),n):
            if not B[i]: continue
            k=rnd.randrange(-1,len(B[i])) if rnd.random()<.6 else max(-1,min(len(B[i])-1,st[i]+rnd.choice((-3,-2,-1,1,2,3))))
            de=cost(i,k)-cost(i,st[i])
            if de<0 or rnd.random()<math.exp(-de/T): st[i]=k
    for _ in range(3):
        for i in range(n):
            if B[i]: st[i]=min(range(-1,len(B[i])),key=lambda k:cost(i,k))
    E=sum(cost(i,st[i]) if st[i]>=0 else UN for i in range(n))
    if best is None or E<best[0]: best=(E,st[:])
E0,st=best; print('R cost',round(E0,1),'unplaced',[C[i][0] for i in range(n) if st[i]<0])
bad=sorted([(round(C[i][2][st[i]][0],1),C[i][0]) for i in range(n) if st[i]>=0],reverse=True); print('R worst',bad[:24])
res=[[C[i][0],C[i][4],C[i][2][st[i]][1],C[i][2][st[i]][2],int(C[i][3])] for i in range(n) if st[i]>=0]
json.dump(res,open('refs_c.json','w'))
json.dump([[t,sx*BC,sy*BC,r] for t,sx,sy,r in BEAM],open('beam.json','w'))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt, matplotlib.font_manager as fm
fp='/Users/baku/Library/Fonts/Geist-VariableFont_wght.ttf'
f,ax=plt.subplots(figsize=(20,20)); ax.set_facecolor('#0a3a2a')
for q in cut: ax.fill(*q.exterior.xy,fc='#ddd')
for c,h in hull.items():
    if side[c]=='B': ax.fill(*h.exterior.xy,fc='#222',ec='#777')
for p in d['pads']:
    if 'BOTTOM' in p['layers']:
        for q in getattr(pshape(p),'geoms',[pshape(p)]): ax.fill(*q.exterior.xy,fc='#c90')
for v in vias: ax.fill(*v.exterior.xy,fc='#1a6a50')
pt=lambda mm:mm*20*72*.775/60
for t,s,x,y,v in res:
    if s=='B': ax.text(x,y,t,color='w',rotation=-90 if v else 0,ha='center',va='center',fontproperties=fm.FontProperties(fname=fp,size=pt(SZ)))
for t,x,y in(('LED1',0,10.81),('LED2',0,-10.81),('BOOT',0,27.9)): ax.text(x,y,t,color='w',ha='center',va='center',fontproperties=fm.FontProperties(fname=fp,size=pt(SZ)))
for (t,sx,sy,r) in BEAM: ax.text(sx*BC,sy*BC,t,color='w',rotation=r,ha='center',va='center',fontproperties=fm.FontProperties(fname=fp,size=pt(SZ)))
for b in texts(): ax.plot(*b.exterior.xy,color='#7f7',lw=1)
ax.set_xlim(30,-30);ax.set_ylim(30,-30);ax.set_aspect('equal');f.savefig('refs_c.png',dpi=78,bbox_inches='tight')
