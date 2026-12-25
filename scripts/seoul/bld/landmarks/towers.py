"""Seoul skyline. Heights in metres. Each tower has its own section, profile and crown."""
from mesh import *
silver='cdd4d6';white='eeeae0';blue='47657b';steel='758794';ink='213543'
def curtain(m,f,y,h,col,step=4,spacing=3.3,trim=silver):
    # Recessed shop glass and projecting transoms; repeated vertical members stop at corners.
    m.flat(f,h,'878987','metal')
    levels=max(1,round((h-y)/step))
    for k,(a,b) in enumerate(edges(f)):
        dx,dz=b[0]-a[0],b[1]-a[1];length=hypot(dx,dz)
        if length<.05:continue
        nx,nz=dz/length,-dx/length
        n=max(1,round(length/spacing)); tone=tint(col,.9+.18*abs(nx))
        for i in range(levels):
            lo=y+(h-y)*i/levels;hi=y+(h-y)*(i+1)/levels
            m.face(sheet(a,b,lo,hi-.31),tint(tone,.88+.28*i/levels+.04*sin(k*7+i)), 'glass')
            m.face(sheet(a,b,hi-.31,hi),trim,'metal')
        if not m.low and length>=1.5:
            for i in range(n):
                x,z=vlerp(a,b,i/n)
                m.box(x,(y+h)/2,z,.125,h-y,.14,trim,'metal')
        if length>4:m.bar(xyz(a,h),xyz(b,h),.38,trim)
def lotte(m):
    # The footprint in the public tile also contains the low podium west of the shaft.
    m.set(-63,0,-58,-.385)
    podium=[(-33,-39),(26,-39),(35,-19),(35,25),(20,44),(-15,44),(-33,23)]
    m.prism(podium,-5,1.1,'b2aca3')
    curtain(m,podium,1.1,36,'776556',5.1,3.5,'d4bc93')
    m.box(0,37,0,40,2,44,'85786c','metal')
    m.set(0,0,0,-.39)
    m.prism(ring(43,43,32,.52),-6,.24,'bdb6a8')
    n=40 if m.low else 88
    def point(i,h,r=0):
        v=min(1,h/555); t=tau*i/n
        # near-square shoulders becoming an elliptical top, a split in the last 80 m
        rad=41.6-8.4*v-15.9*v*v+r
        k=.52+.45*v
        def component(s):return math.copysign(abs(s)**k,s)
        return rad*component(cos(t)),h,rad*component(sin(t))
    def top(i):
        return 555-13*abs(sin(tau*i/n))**1.5
    steps=62 if m.low else 123
    for j in range(steps):
        a=497*j/steps;b=497*(j+1)/steps
        for i in range(n):
            t=(i+.5)*tau/n
            band=not m.low and any(abs(a-k)<2 for k in (48,146,255,351,430,476))
            slit=abs(cos(t))<.034+.03*(a/497)**3
            c=ink if slit else '859299' if band else mix('425867','a4becd',.17+.57*a/497+.15*cos(t*3)+.074*sin(i*12+j*8))
            z=b-(.75 if m.low else .43)
            m.quad(point(i,a),point(i+1,a),point(i+1,z),point(i,z),c,'glass')
            m.quad(point(i,z),point(i+1,z),point(i+1,b),point(i,b),'394954' if not band else 'd4dde2','metal')
    for i in range(n):
        if m.low and i%2:continue
        # Individual aluminium fins run vertically along the curved skin.
        parts=8 if m.low else 25
        p=[point(i,497*j/parts,.23) for j in range(parts+1)]
        w=.56 if i%(n//4)==0 else .26
        for a,b in zip(p,p[1:]):m.bar(a,b,w,'d5dfe4')
    m.flat([(p[0],p[2]) for p in [point(i,497) for i in range(n)]],497,'293f52')
    for i in range(n):
        top0=top(i);top1=top(i+1)
        for j in range(8):
            if abs(cos((i+.5)*tau/n))<.074+.255*j/8:continue
            p,q=point(i,497+(top0-497)*j/8),point(i+1,497+(top1-497)*j/8)
            r,s=point(i,497+(top0-497)*(j+1)/8),point(i+1,497+(top1-497)*(j+1)/8)
            if j<3:m.quad(p,q,s,r,'8eacbc','glass')
            m.bar(p,r,.38,silver);m.bar(r,s,.38,white)
            if i%2==0 and not m.low:m.bar(p,point(i+2,s[1]),.19,'a7b7bf')
    for i in range(0,4):
        m.set(0,0,0,-.39+i*pi/2)
        m.box(0,8,41.9,22,16,1.25,ink,'glass')
        m.box(0,7.45,45,29,.54,7.6,'d5d6d0','metal')
        for x in range(-12,13,3):m.box(x,4,42.6,.18,8,.26,silver,'metal')
        if i<2:text(m,'LOTTE WORLD TOWER',0,9.4,42.62,20,1.8,'f9f7ec')
        for x in [-12,12]:m.tube(x,47,-2,7.4,.52,.43,silver)
    m.set()
def mall(m,f):
    m.prism(f,-5,2,'ae9d86')
    curtain(m,f,2,33,'637882',5.1,4,'d3c2a3')
    m.set(-15,0,3,-.40)
    for x,w,h in [(-39,64,13),(36,74,9)]:
        m.box(x,33+h/2,0,w,h,44,'af9171','metal')
        for k in range(3):m.box(x,34+k*2,0,w+.3,.45,44.3,'f0dfc1')
    m.box(0,22,44,68,13,2,'574940','metal')
    text(m,'LOTTE WORLD MALL',0,20,45.08,54,4,white)
def namsan(m):
    # Plaza building, tapering concrete stalk, microwave decks, panoramic gallery and mast.
    m.set(0,0,1,.29)
    m.prism(rect(44,34),-13,1,'b7af9d')
    curtain(m,rect(44,34),1,12,'454849',3.6,2.8,'ae9f87')
    m.box(0,12.3,0,46,.7,36,'b6afa3')
    text(m,'N SEOUL TOWER',0,6.5,17.24,30,2.5,'efe7d0')
    m.tube(0,0,11,104,7.7,5.4,'d6cfbf','stone',36)
    for y,r in [(59,10),(65,10),(71,10),(83,7.6),(97,11.1)]:
        m.tube(0,0,y-1,y,7,r,'716f68')
        m.tube(0,0,y,y+1.2,r,r,'d7d0bf')
        if not m.low:
            for i in range(12):
                a=tau*i/12
                m.tube((r-.8)*cos(a),(r-.8)*sin(a),y+1,y+3.5,.46,.52,silver,n=8)
    for a,b,r,s,c in [(99,106,6,15,'c2beb2'),(106,110,15.2,15.6,ink),(110,112,15.8,15.8,'e6d8bf'),(112,117,15.7,16.8,'385167'),(117,119,16.9,16.7,'d8d6c9'),(119,124,16,17.7,'344350'),(124,126,18,18,white),(126,131,17.8,8,'aea99b'),(131,136,8,5,silver)]:
        m.tube(0,0,a,b,r,s,c,'glass' if b-a<=5 and s>15 else 'metal',32 if m.low else 64)
    for i in range(32):
        a=tau*i/32;m.bar((15.2*cos(a),106,15.2*sin(a)),(17.9*cos(a),125,17.9*sin(a)),.16,'f1ede6')
    for i in range(13):
        y=136+i*7.7;r=3.3-i*.22
        m.tube(0,0,y,y+7.7,r,r-.19,'bf513b' if i%2==0 else white,n=10)
        if i<10:m.tube(0,0,y+7.3,y+7.65,r+.36,r+.36,'837f76',n=12)
    m.tube(0,0,236,236.7,.35,.29,'f46136','lamp')
def gold(m):
    m.set(0,0,0,-.655)
    for j in range(63):
        y=249.6*j/63;h=249.6*(j+1)/63
        def cross(q):return [xyz(p,q) for p in rect(53,28+16*(1-q/249.6)**7)]
        a,b,c=cross(y),cross(h-.55),cross(h)
        for i in range(4):
            m.quad(a[i-1],a[i],b[i],b[i-1],mix('855220','e2b15e',.22+.5*j/63+.14*cos(j*.39)),'glass')
            m.quad(b[i-1],b[i],c[i],c[i-1],'90652e','metal')
        if not m.low:
            for i in range(4):
                side=i-1
                n=22 if side%2==0 else 12
                for k in range(1,n):
                    m.bar(vlerp(a[side],a[i],k/n),vlerp(c[side],c[i],k/n),.24,'885527' if k%4 else 'edc379')
    m.box(0,248.8,0,53.3,1.6,28.4,'bd8c4b','metal')
    m.box(0,250.8,0,36,2.4,18,'ac966a','metal')
    for side in [-1,1]:
        for x in [-24,24]:m.box(x,125,side*14.25,3.5,249,1,'c9984d','metal')
    m.box(0,0,0,55,4,46,'9d8153')
    text(m,'63',16,227,14.8,10,10,white)
    text(m,'63',-16,227,-14.8,10,10,white,angle=pi)
def parc(m,h):
    m.set(0,0,0,-.657)
    w=42
    curtain(m,rect(w,w),-3,h-11,'6693ab',4.6,2,'334d60')
    curtain(m,rect(37,37),h-11,h-.8,'445769',5,3,'677a85')
    red='b22c25';high='df4538'
    for k in range(4):
        m.set(0,0,0,-.657+k*pi/2)
        for x in (-20.8,20.8):
            m.box(x,h/2-1,21.5,1.8,h+2,1.36,red,'metal')
            m.box(x,h/2,22.2,1.04,h,.23,high,'metal')
        for j in range(6):
            y=6+(h-8)*j/5
            m.box(0,y,21.6,w+1,1.9,1.1,red,'metal')
            m.box(0,y+.72,22.27,w,.32,.23,high,'metal')
            for side in [-1,1]:
                m.bar((side*20,y-9,21.8),(side*10,y,21.8),1.04,high)
                if j<5:m.bar((side*20,y+9,21.8),(side*10,y,21.8),1.04,high)
    m.set(0,0,0,-.657)
    m.box(0,10,0,45,.8,45,red,'metal')
    text(m,'Parc.1',0,12,21.35,16,3,white)

def ifc(m,f,h):
    # oblique diamond plan and tilted crown
    curtain(m,f,-3,h-15,'527889',4.3,2.6,'96adb4')
    def pt(a):return xyz(a,h-8+7*a[0]/max(x for x,z in f))
    for a,b in edges(f):
        m.quad(xyz(a,h-15),xyz(b,h-15),pt(b),pt(a),'43596b','glass')
        m.bar(xyz(a,-2),pt(a),.8,white)
        m.bar(pt(a),pt(b),.62,silver)
        m.face([pt(a),pt(b),(0,h-8,0)],'8a8b84','metal')
        for y in (9,h-16,h-19):
            m.bar(xyz(a,y),xyz(b,y),.65,silver)
def coex(m,f):
    # The east side of the exhibition hall faces a lower street than its centre.
    curtain(m,f,-23,1,'42505b',4.8,4.1,'9d978f')
    curtain(m,f,1,25,'5b757d',6,4.1,'cecfc9')
    m.set(-15,0,4,-.405)
    m.box(0,25.6,0,118,1.1,205,'adadab','metal')
    for x in range(-49,52,24):
        m.box(x,27,0,11,2.1,182,'6f8996','glass')
        if not m.low:
            for z in range(-80,84,10):m.box(x,28,z,11.3,.27,.36,silver)
    m.set(112,0,-4,-.4)
    m.box(0,2,0,24,46,40,'3b586e','glass')
    m.box(12.6,20,0,1.4,9,40,'242f3a','metal')
    text(m,'COEX',13.4,18,0,26,4.7,white,angle=-pi/2)
def trade(m):
    m.set(0,0,0,-.409)
    # stepped serrated wings around a diagonal core
    for j in range(7):
        x=-23.4+j*7.8
        h=215-abs(j-4)*7.6
        d=30+abs(j-3)*2
        m.box(x,(h-4)/2,0,7.79,h+4,d,'375362','glass')
        for sign in (-1,1):
            z=sign*(d/2+.12)
            for u in (-3.72,3.72):m.box(x+u,h/2,z,.45,h,.66,'babfc0','metal')
            for i in range(1,int(h/4.1),3 if m.low else 1):
                m.box(x,4.1*i,z,7.6,.38,.2,'8c9799','metal')
        if j in (0,6):
            end=x+(-3.96 if not j else 3.96)
            for i in range(1,int(h/4.1),3 if m.low else 1):
                m.box(end,4.1*i,0,.3,.45,d,'8c9799','metal')
            for i in range(-5,6,2 if m.low else 1):
                m.box(end,h/2,i*d/12,.44,h,.26,'aeb9be','metal')
        m.box(x,h+1,0,7.8,2,d,'abaeaa')
    m.box(4,217,0,9,6,22,steel)
    m.tube(5,2,220,228,.27,.17,silver)
    m.box(0,6.3,0,60,2,42,'abb1b1')
def teheran(m,f,h):
    curtain(m,f,-4,h,'557781',4.2,2,'8da2a6')
    for a,b in edges(f):
        if math.dist(a,b)<12:continue
        for t in (.08,.12,.85):
            p=vlerp(a,b,t)
            m.bar(xyz(p,0),xyz(p,h),1.25,'bfc9c7')
        for y in (h*.37,h*.58,h-8,h):m.bar(xyz(a,y),xyz(b,y),1.36,'455965')
    m.box(0,h+1,0,25,2,26,steel)
def podium(m,f,h):
    m.prism(f,-5,.1,'8d8984')
    curtain(m,f,.1,h,'757c80',4,3.6,'bea87d')
