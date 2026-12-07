# Feasibility sketch of a compact board (top view, mm, +y up). Pure Python SVG.
import math, sys
H = float(sys.argv[1]) if len(sys.argv) > 1 else 31.0   # half size
CH = float(sys.argv[2]) if len(sys.argv) > 2 else 9.0    # NE corner chamfer leg
out = sys.argv[3] if len(sys.argv) > 3 else 'concept.svg'
S = 10  # px per mm
W = 2*H*S + 80
def X(x): return W/2 + x*S
def Y(y): return W/2 - y*S
el = []
def poly(pts, fill='none', stroke='#000', sw=1, op=1):
    el.append(f'<polygon points="{" ".join(f"{X(x):.1f},{Y(y):.1f}" for x,y in pts)}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" fill-opacity="{op}"/>')
def circ(x,y,r,fill='none',stroke='#000',sw=1,op=1):
    el.append(f'<circle cx="{X(x):.1f}" cy="{Y(y):.1f}" r="{r*S:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" fill-opacity="{op}"/>')
def rect(cx,cy,w,h,ang=0,**k):
    c,s=math.cos(math.radians(ang)),math.sin(math.radians(ang))
    pts=[(cx+dx*c-dy*s, cy+dx*s+dy*c) for dx,dy in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]]
    poly(pts,**k); return pts
def text(x,y,t,size=11,color='#000'):
    el.append(f'<text x="{X(x):.1f}" y="{Y(y):.1f}" font-size="{size}" text-anchor="middle" dominant-baseline="middle" fill="{color}" font-family="Helvetica">{t}</text>')
# board outline: square with R2 corners except NE chamfer
pts=[(-H,-H),(H,-H),(H,H-CH),(H-CH,H),(-H,H)]
poly(pts, fill='#2b2b2b', stroke='#000', sw=2, op=0.12)
# island + ring slit (r15..16) and radial slits (|t| 2.5..3.5 up to r 23.79)
circ(0,0,16,fill='#fff',stroke='#c00'); circ(0,0,15,fill='#f4f4f4',stroke='#c00')
for a in range(0,360,90):
    for side in (-1,1):
        c,s=math.cos(math.radians(a)),math.sin(math.radians(a))
        t=3.0*side
        cx,cy=(19.9*c - t*s, 19.9*s + t*c)
        rect(cx,cy,7.8,1.0,a,fill='#fff',stroke='#c00')
# motor wire slot on island
rect(8.75,0,3.5,7,fill='#fff',stroke='#c00')
# strain resistors 2512 (body+pads ~7.9 x 4.0) outer r23.5, island r15.6
for a in range(0,360,90):
    c,s=math.cos(math.radians(a)),math.sin(math.radians(a))
    for r in (23.5,15.6):
        rect(r*c,r*s,7.9,4.0,a,fill='#d9a441',stroke='#7a5a10',op=0.8)
# encoder
rect(0,0,5.75,8.0,fill='#4a90d9',stroke='#235',op=0.8); text(0,0,'ENC',9,'#fff')
# ESP32 diagonal in NE corner, antenna outward
r_in=16.6; L=20.53; Wm=16.14
rc=r_in+L/2
p=rect(rc/math.sqrt(2), rc/math.sqrt(2), L, Wm, 45, fill='#5aa05a', stroke='#174', op=0.6)
ra=r_in+L-3.5
rect(ra/math.sqrt(2), ra/math.sqrt(2), 7, Wm, 45, fill='#fff', stroke='#174', op=0.5)
text(rc/math.sqrt(2)-1, rc/math.sqrt(2)-1,'ESP32-S3',10)
# USB-C on west edge
rect(-H+8.47/2-1.1, 12, 8.47, 10.36, fill='#999', stroke='#333', op=0.8); text(-H+4,12,'USB',9)
# holes M2 (pad 3.5)
for hx,hy in [(12,H-3),(-12,H-3),(12,-H+3),(-12,-H+3)]:
    circ(hx,hy,1.75,fill='#ccc',stroke='#333'); circ(hx,hy,1.1,fill='#fff',stroke='#333')
# motor connector near slot side (SE)
rect(18,-14,10.2,6.3,fill='#bbb',stroke='#333',op=0.8); text(18,-14,'MOT J2',9)
# keepout ring for parts
circ(0,0,17,stroke='#c00',sw=1)
# ADCs + ref bridge (NW), power (SW), driver (SE)
rect(-17,22,5.75,8,fill='#4a90d9',op=0.6); text(-17,22,'ADC1',8)
rect(-22,18,5.75,8,90,fill='#4a90d9',op=0.6); text(-22,17.5,'ADC2',8)
rect(-22,-22,12,10,fill='#e07070',op=0.4); text(-22,-22,'POWER',9)
rect(20,-23,9,8,fill='#e0a070',op=0.4); text(20,-23,'DRV',9)
# check: ESP32 polygon inside board
inside=all(abs(x)<=H-0.3 and abs(y)<=H-0.3 and x+y <= 2*H-CH-0.3 for x,y in p)
text(0,-H-2.5,f'{2*H:.0f} mm square, NE chamfer {CH} mm, ESP32 inside: {inside}',12)
svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{W+30}" viewBox="0 0 {W} {W+30}"><rect width="100%" height="100%" fill="#fff"/>' + ''.join(el) + '</svg>'
open(out,'w').write(svg)
print('ESP32 corners', [(round(x,2),round(y,2)) for x,y in p], 'inside', inside)
