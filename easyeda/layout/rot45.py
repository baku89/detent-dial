import math, matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from shapely.geometry import box, Point
from shapely import affinity
from shapely.ops import unary_union
ROT=45
def flex():
    slits=[];res=[]
    for q in range(4):
        a=ROT+90*q
        r=lambda g: affinity.rotate(g,a,origin=(0,0))
        slits+=[r(box(15.2,2.5,23.79,3.5)),r(box(15.2,-3.5,23.79,-2.5))]
        res+=[r(box(23.5-3.96,-1.98,23.5+3.96,1.98)),r(box(15.6-3.96,-1.98,15.6+3.96,1.98))]
    return slits,res
slits,res=flex()
K=unary_union([Point(0,0).buffer(16.5)]+[x.buffer(.3) for x in res]+[s.buffer(.5) for s in slits])
# ESP32 lying along top edge: 20.53 wide (x), 16.14 deep (y), antenna at the right end
for H in [x/10 for x in range(315,345,1)]:
    R=1.5
    mod=box(-10.265,H-16.14,10.265,H)
    if not mod.intersects(K) and mod.distance(K)>=0.3: break
print("min H for module along top edge:",H, "board",2*H)
H=max(H,32.5); R=1.5
board=box(-H+R,-H+R,H-R,H-R).buffer(R,quad_segs=16)
blocks={
 "ESP32 (antenna->right)":box(-10.265,H-16.14,10.265,H),
 "USB-C":box(-4.5,-H-1.0,4.5,-H+7.5),
 "POWER L":box(-15,-H+0.8,-5.5,-H+10),
 "POWER R":box(5.5,-H+0.8,15,-H+10),
 "ADC x2":box(-H+0.8,-8,-H+12,8),
 "DRV":box(H-12,-8,H-0.8,2),
 "J2":box(H-7.5,2.5,H-0.8,12.7),
}
fig,ax=plt.subplots(figsize=(8,8))
def draw(g,**kw):
    x,y=g.exterior.xy; ax.fill(x,y,**kw)
draw(board,fc="#e6e6e6",ec="k")
for s in slits: draw(s,fc="white",ec="r",lw=.5)
draw(Point(0,0).buffer(16),fc="none",ec="r"); draw(Point(0,0).buffer(15),fc="#f6f6f6",ec="r")
for r_ in res: draw(r_,fc="#ddb060",ec="#805000")
draw(affinity.rotate(box(7,-3.5,10.5,3.5),ROT,origin=(0,0)),fc="white",ec="r")
draw(box(-2,-2,2,2),fc="#6a9ee0",ec="k")
clash=[]
for n,b in blocks.items():
    draw(b,fc="#9fd09f" if "ESP" in n else "#c0c8e0",ec="k",alpha=.85)
    ax.text(b.centroid.x,b.centroid.y,n,ha="center",va="center",fontsize=7)
    if b.intersects(K): clash.append(n)
c=H-3.5
for x,y in [(c,c),(-c,c),(c,-c),(-c,-c)]:
    draw(Point(x,y).buffer(1.75),fc="#bbb",ec="k"); draw(Point(x,y).buffer(1.1),fc="white",ec="k")
    if Point(x,y).buffer(1.75).intersects(K): clash.append("hole")
ax.set_aspect("equal"); ax.set_xlim(-36,36); ax.set_ylim(-36,36)
ax.set_title(f"flexure rotated 45deg, {2*H:.0f} mm square, USB at bottom center")
fig.savefig("rot45.png",dpi=110); print("H",H,"clashes",clash)
