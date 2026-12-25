"""Upper work only. Stationing is relative to deck.py, not the global chunk origin."""
from mesh import *
from deck import axes,section
specs={
 'olympic':('올림픽대교',210,240,7.1,.0009,12.7,-.25),
 'seongsu':('성수대교',-46,154,-5.35,.002,15.2,1.45),
 'dongho':('동호대교',-58,257,-.34,-.005,16.7,-.4),
 'banpo':('반포대교·잠수교',26,233,-8.24,.0044,10.1,-6),
 'hangang':('한강대교',-135,202,-11.7,.004,20.6,-10.2),
 'yanghwa':('양화대교',-184,174,-36.7,-.0021,15.4,-10),
 'wonhyo':('원효대교',20,303,1.16,.0002,7.7,-5.58),
 'mapo':('마포대교',0,437,.64,-.0004,20.15,-7.9)}
def make(m,key):
    name,c,L,off,drift,hw,h0=specs[key]
    x,z,slope=axes[key]
    m.set(0,0,0,-math.atan(slope))
    # Fit the outer shoulders independently. Reject off-ramps and lower decks before interpolating.
    stations=np.arange(c-L,c+L+1,5)
    rail={}
    for side in [-1,1]:
        samples=[]
        for s in stations:
            sections=section(key,float(s))
            u=off+s*drift+side*hw
            pairs=[(p[0],p[1]) if side<0 else (p[2],p[3]) for p in sections if p[2]-p[0]>2]
            opts=[(d,h) for d,h in pairs if abs(d-u)<2.7 and abs(h-h0)<5]
            if opts:
                d,h=min(opts,key=lambda p:abs(p[0]-u));samples.append((s,d,h))
        if len(samples)<len(stations)*.47:raise ValueError((key,side,len(samples)))
        rail[side]=np.array(samples).T
    @lru_cache(None)
    def edge(s,k):
        t,d,h=rail[k]
        return float(np.interp(s,t,d)),float(np.interp(s,t,h))
    def p(s,d=0,y=0):
        a,b=edge(s,-1),edge(s,1)
        return (a[0]+b[0])/2+d,(a[1]+b[1])/2+y,s-c
    def outside(s,k,y,d=0):
        a,b=edge(s,k)
        return a+k*d,b+y,s-c
    def beam(a,b,w,col,h=None):m.bar(a,b,w,col,'metal',h)
    def lamp(s,k):
        a=outside(s,k,-.5,.32);b=outside(s,k,7.25,.32);d=outside(s,k,8.34,-2.17)
        beam(a,b,.18,'53636d');beam(b,d,.155,'889092')
        m.box(*d,1.35,.22,.55,'62696c','metal')
        m.box(d[0],d[1]-.15,d[2],1.05,.12,.4,'ffefb0','lamp')
    # Longitudinal edging is below the road surface. Existing HD geometry supplies lane paint and barriers.
    for k in [-1,1]:
        n=math.ceil(2*L/(20 if m.low else 10))
        for i in range(n):
            s=c-L+2*L*i/n;t=s+2*L/n
            if key in ('wonhyo','mapo','banpo','dongho'):
                beam(outside(s,k,-.78,.17),outside(t,k,-.78,.17),.38,'426c7d' if key!='banpo' else '508e9f',1.3)
                beam(outside(s,k,.04,.17),outside(t,k,.04,.17),.29,'a6aaa7')
            if key=='banpo':
                # Both road levels already exist in the HD tile. Attach the lines to the upper deck only.
                beam(outside(s,k,-.44,.46),outside(t,k,-.44,.46),.27,'9eadb0')
                if not m.low:
                    for v in range(4):
                        a=s+(t-s)*v/4
                        beam(outside(a,k,-.44,.44),outside(a,k,-.2,.96),.124,'a5b5b6')
            if key in ('mapo','wonhyo'):
                beam(outside(s,k,1.72,.18),outside(t,k,1.72,.18),.105,'aab6bb')
                for v in range(2 if m.low else 4):
                    a=s+(t-s)*v/(2 if m.low else 4)
                    beam(outside(a,k,.04,.17),outside(a,k,1.72,.18),.105,'75929c')
        if key in ('mapo','wonhyo','banpo','dongho','olympic'):
            for s in range(c-L+16,c+L-10,76 if m.low else 38):lamp(s,k)
    if key=='olympic':
        warm='c4bbab'
        for s in range(c-208,c+208,8):
            beam(p(s,0,-1.22),p(s+8,0,-1.22),3.48,'8c8c88',2.26)
        beam(p(c,-11,-2.35),p(c,11,-2.35),24,'96968f',2.4)
        for k in [-1,1]:
            for side in [-1,1]:
                a=p(c+side*10,k*.75,-2);b=p(c+side*1.15,k*.57,79)
                beam(a,b,1.42,warm,2.85)
            for j in range(12):
                s=c+k*(34+12.6*j)
                beam(p(c+k*(1.95+.115*j),0,65+j*1.24),p(s,0,.83),.32 if j%2 else .39,'bfd1d9')
                m.box(*p(s,0,.58),1.65,1.4,2.64,'687a81','metal')
        m.box(*p(c,0,73),3,15.4,4.1,'b9b5a9')
        m.box(*p(c,0,80),3.4,2.1,4.6,warm)
        for j in range(7):
            a=j*tau/7
            beam(p(c+sin(a),cos(a),81),p(c+sin(a+.4)*2,cos(a+.4)*2,85+3*sin(a)**2),.73,'d59043')
    if key=='seongsu':
        for k in [-1,1]:
            for i in range(30):
                a=c-150+10*i;b=a+10
                def chord(s):return outside(s,k,-6.4-3.3*abs(cos((s-c)*pi/120))**4,.21)
                q=outside(a,k,-2,.17);r=outside(b,k,-2,.17)
                beam(q,r,.68,'a24534');beam(chord(a),chord(b),.82,'983728')
                beam(q,chord(a),.36,'ad4631')
                beam(q if i%2 else r,chord(b if i%2 else a),.49,'b95336')
                if i==29:beam(r,chord(b),.36,'ad4631')
                if k==1 and not m.low:
                    for s in ([a,b] if i==29 else [a]):
                        beam(chord(s),outside(s,-k,-6.4-3.3*abs(cos((s-c)*pi/120))**4,.21),.31,'8f3727')
    if key=='dongho':
        # Shared rail/road crossing. Place the longitudinal railway girder in the HD median gap.
        for i in range(-25,25):
            a=c+i*10;b=a+10
            for k in [-1,1]:
                beam(p(a,k*3,-1.55),p(b,k*3,-1.55),6,'71767a',2.71)
                for t in [-.72,.72]:
                    beam(p(a,k*2.47+t,-.11),p(b,k*2.47+t,-.11),.11,'a3a6ac',.18)
                beam(p(a,k*6,.2),p(b,k*6,.2),.28,'c7cac6',1.14)
                if i%4==0:beam(p(a,k*5.6),p(a,k*5.6,6.3),.21,'6e807e')
                if not m.low:
                    for j in range(10):beam(p(a+j,k*2.47-1.3,-.22),p(a+j,k*2.47+1.3,-.22),.18,'4e4d48')
            if i%4==0:beam(p(a,-5.6,6.3),p(a,5.6,6.3),.23,'67777a')
            for k in [-1,1]:beam(p(a,k*2.47,5.8),p(b,k*2.47,5.8),.047,'453f36')
        # Retain the mapped 2.8 x 5.2 m riverside structure in tile -41,-18 on its own plinth.
        u=c/hypot(1,slope)
        m.set(-8110.46-x-slope*u,-30.10,-3446.94-z-u,-.63)
        m.box(0,-.15,0,5.7,1.12,8.2,'9c9993')
        for k in (-1,1):
            beam((2.6*k,1.37,-3.9),(2.6*k,1.37,3.9),.09,'e0b651')
            for t in (-3.9,-1.3,1.3,3.9):beam((2.6*k,.38,t),(2.6*k,1.37,t),.085,'bbb9af')
    if key in ('hangang','yanghwa'):
        count,span,rise,col=(4,100,16,'879f9b') if key=='hangang' else (1,112,19,'e6e5db')
        for j in range(count):
            for k in (-1,1):
                def arch(t):
                    s=c+(j-count/2+t)*span
                    return outside(s,k,.24+rise*4*t*(1-t),.34)
                parts=20 if m.low else 40
                for i in range(parts):
                    a,b=i/parts,(i+1)/parts
                    beam(arch(a),arch(b),1.12,col,1.57)
                    if i%2==0 and i>0:
                        s=c+(j-count/2+a)*span
                        beam(outside(s,k,-.56,.34),arch(a),.32 if count==4 else .18,col)
                    if key=='hangang' and not m.low:
                        mid=outside(c+(j-count/2+a)*span,k,1.7+rise*4*a*(1-a),.34)
                        beam(mid,arch(b),.26,'b6bebc')
                for t in (0,1):
                    s=c+(j-count/2+t)*span
                    m.box(*outside(s,k,-.11,.27),1.7,2.8,3.7,'899393')
def generate(emit):
    for key,(name,c,*_) in specs.items():
        x,z,t=axes[key];u=c/hypot(1,t)
        emit(key,name,round(x+t*u,3),round(z+u,3),[],lambda m,f:make(m,key))
