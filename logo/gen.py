import math, sys
R=10.0
def rot(u,v,a=-45):
    a=math.radians(a); return (R+u*math.cos(a)-v*math.sin(a), R+u*math.sin(a)+v*math.cos(a))
def f(x): return ('%.3f'%x).rstrip('0').rstrip('.')
def P(u,v): x,y=rot(u,v); return f'{f(x)},{f(y)}'
DISC=f'M{f(R)},0a{f(R)},{f(R)} 0 1 0 0,{f(2*R)}a{f(R)},{f(R)} 0 1 0 0,{f(-2*R)}Z'
def fil(ri,h,r):
    uf=math.sqrt((ri-r)**2-(h+r)**2); k=ri/(ri-r)
    return uf,(uf*k,(h+r)*k)
def diameter(ring=2,w=2,r=1):
    ri=R-ring; h=w/2; uf,(tu,tv)=fil(ri,h,r); d=''
    for s in (1,-1):
        d+=f'M{P(-s*uf,s*h)}L{P(s*uf,s*h)}A{f(r)},{f(r)} 0 0 1 {P(s*tu,s*tv)}A{f(ri)},{f(ri)} 0 0 1 {P(-s*tu,s*tv)}A{f(r)},{f(r)} 0 0 1 {P(-s*uf,s*h)}Z'
    return DISC+d
def pointer(ring=2,w=2,r=1,u0=0):
    ri=R-ring; h=w/2; uf,(tu,tv)=fil(ri,h,r)
    return DISC+(f'M{P(u0,h)}L{P(uf,h)}A{f(r)},{f(r)} 0 0 1 {P(tu,tv)}A{f(ri)},{f(ri)} 0 1 1 {P(tu,-tv)}'
      f'A{f(r)},{f(r)} 0 0 1 {P(uf,-h)}L{P(u0,-h)}A{f(h)},{f(h)} 0 0 0 {P(u0,h)}Z')
V={"A_diameter":diameter(),"B_pointer":pointer(),"C_tick":pointer(u0=4),"D_diameter_bigR":diameter(r=2.5),"E_pointer_bigR":pointer(r=2.5),"BC_2":pointer(u0=2)}  # 採用: BC_2 (logo.svg)
if __name__=='__main__':
    out='<svg xmlns="http://www.w3.org/2000/svg" width="1300" height="420" viewBox="0 0 1300 420"><rect width="1300" height="420" fill="#fff"/>'
    for i,(k,d) in enumerate(V.items()):
        x=30+i*255
        out+=f'<g transform="translate({x},30) scale(10)"><path d="{d}" fill-rule="evenodd"/></g>'
        out+=f'<g transform="translate({x},260) scale(3.2)"><path d="{d}" fill-rule="evenodd"/></g>'
        out+=f'<g transform="translate({x+90},260) scale(1.6)"><path d="{d}" fill-rule="evenodd"/></g>'
        out+=f'<g transform="translate({x+140},260) scale(0.8)"><path d="{d}" fill-rule="evenodd"/></g>'
        out+=f'<text x="{x}" y="370" font-family="Helvetica" font-size="16">{k}</text>'
        open(k+'.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path fill-rule="evenodd" d="{d}"/></svg>\n')
    open('sheet.svg','w').write(out+'</svg>')
