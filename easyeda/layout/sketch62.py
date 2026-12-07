import math, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from shapely.geometry import box, Point
from shapely import affinity
from shapely.ops import unary_union
H,R=31.0,1.5
board=box(-H+R,-H+R,H-R,H-R).buffer(R,quad_segs=16)
slits=[]
for q in range(4):
    rot=lambda g: affinity.rotate(g,90*q,origin=(0,0))
    slits+= [rot(box(15.2,2.5,23.79,3.5)), rot(box(15.2,-3.5,23.79,-2.5))]
ring=Point(0,0).buffer(16).difference(Point(0,0).buffer(15))
res=[]
for q in range(4):
    rot=lambda g: affinity.rotate(g,90*q,origin=(0,0))
    res+=[rot(box(23.5-3.96,-1.98,23.5+3.96,1.98)), rot(box(15.6-3.96,-1.98,15.6+3.96,1.98))]
blocks={
 "ESP32-S3 (antenna up)":box(H-R-16.14,H-20.53,H-R,H),
 "USB-C":box(-H-0.5,8,-H+8.0,18.4),
 "POWER":box(-22,19,-8,29.5),
 "ADC x2 + FB":box(-25,-29.5,-9,-18),
 "MOTOR DRV":box(10,-29.5,22,-18),
 "J2":box(22.5,-16.5,29,-6.3),
 "SW1/U7/EN":box(17,4.6,29.5,9.8),
 "LED?":box(-29,4.6,-23,7.5),
}
holes=[(-27.5,27.5),(-27.5,-27.5),(27.5,-27.5),(9,27.5)]
fig,ax=plt.subplots(figsize=(8,8))
def draw(g,**kw):
    x,y=g.exterior.xy; ax.fill(x,y,**kw)
draw(board,fc="#e6e6e6",ec="k")
for s in slits: draw(s,fc="white",ec="r",lw=.5)
draw(Point(0,0).buffer(16),fc="none",ec="r"); draw(Point(0,0).buffer(15),fc="#f6f6f6",ec="r")
for r in res: draw(r,fc="#ddb060",ec="#805000")
draw(box(7,-3.5,10.5,3.5),fc="white",ec="r")
draw(box(-2,-2,2,2),fc="#6a9ee0",ec="k"); ax.text(0,-3,"ENC (top)",ha="center",fontsize=7)
clash=[]
K=unary_union([Point(0,0).buffer(16.5)]+res+[s.buffer(.5) for s in slits])
for n,b in blocks.items():
    draw(b,fc="#9fd09f" if "ESP" in n else "#c0c8e0",ec="k",alpha=.85)
    ax.text(b.centroid.x,b.centroid.y,n,ha="center",va="center",fontsize=7)
    if b.intersects(K) or not board.buffer(0.6).contains(b): clash.append(n)
for x,y in holes:
    draw(Point(x,y).buffer(1.75),fc="#bbb",ec="k"); draw(Point(x,y).buffer(1.1),fc="white",ec="k")
    for n,b in blocks.items():
        if Point(x,y).buffer(2.0).intersects(b): clash.append("hole/"+n)
ax.set_aspect("equal"); ax.set_xlim(-34,34); ax.set_ylim(-34,34)
ax.set_title(f"{2*H:.0f} mm square, R{R}, no chamfer (top view)")
fig.savefig("sketch62.png",dpi=110); print("clashes:",clash)
