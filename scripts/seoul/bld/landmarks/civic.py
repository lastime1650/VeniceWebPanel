"""Civic buildings and two Joseon gates. South = +Z, three actual arch openings at Gwanghwamun."""
from towers import *
stone='c1bbb1'; base='918b7e'; tile='30373c'; Jade='245f57';red='994337'; teal='528477'; cream='e2d6bb'
def hall(m):
    # A ruled glass curtain folds out above a recessed public passage.
    m.set()
    m.prism(rect(108,48),-5,.15,'969696')
    nx=30 if m.low else 62; ny=10 if m.low else 24
    def skin(i,j):
        u=i/nx;v=j/ny
        bulge=sin(pi*u)**1.1
        x=(u-.5)*(108+5*v**4)-4*v**5
        h=36+5.8*bulge+2.4*sin(tau*u+.45)
        y=.12+v*h
        z=20.7+4.6*bulge+2.6*cos(tau*u)-2.7*sin(v*pi)+9.6*v**6+3.4*sin(tau*u+v*1.8)
        return (x,y,z)
    def rear(i,j):
        x,y,z=skin(i,j);return x,y,-25+2*sin(pi*i/nx)
    for i in range(nx):
        for j in range(ny):
            a,b,c,d=skin(i,j),skin(i+1,j),skin(i+1,j+1),skin(i,j+1)
            s=sin((j/ny-.6)**2*10+i*.088)
            col=mix('203e4d','a2c4c8',.43+.25*s+.09*sin(i*7+j*.13)+.04*cos(5*j))
            m.quad(a,b,c,d,col,'glass')
            m.bar(a,d,.16 if i%6 else .28,'b5c0bc')
            if j:m.bar(a,b,.15,'5c737a')
            p,q,r,t=rear(i,j),rear(i+1,j),rear(i+1,j+1),rear(i,j+1)
            m.quad(p,q,r,t,'5a7880','glass')
            if j%2==0:m.bar(p,q,.4,silver)
            if i==0 or i==nx-1:
                e,f,g,h=(p,a,d,t) if i==0 else (q,b,c,r)
                m.quad(e,f,g,h,'567b88','glass')
                m.bar(e,f,.24,'a9b9bc')
                for l in range(1,16):m.bar(vlerp(e,f,l/16),vlerp(h,g,l/16),.16,'9aacb4')
        a,b,c,d=skin(i,ny),skin(i+1,ny),rear(i+1,ny),rear(i,ny)
        m.quad(a,b,c,d,'9da5a6','metal');m.bar(a,b,1.4,'c0c5c0')
        m.bar(a,d,.22,steel)
        if not m.low:
            for j in range(6):
                u=.16+.122*j;v=u+.097
                m.quad(*[(x,y+.22,z) for x,y,z in [vlerp(a,d,u),vlerp(b,c,u),vlerp(b,c,v),vlerp(a,d,v)]],'375571','glass')
    for x in (22,32,42):
        m.box(x,3.4,26.1,8,6.8,5,'2b4146','glass')
        m.box(x,6.86,28.6,9,.22,5,silver,'metal')
        for dx in (-3.8,0,3.8):m.box(x+dx,3,29,.16,6,.2,silver)
def library(m):
    # Stepped cornice, a clock tower over the former city hall and high granite entrance bays.
    m.prism(rect(68,21),-4,17.2,stone,roof='817a70')
    for side in (-1,1):
        m.set(32*side,0,-1,-side*.68)
        m.prism(rect(14,18),-4,17.3,'b7afa4')
        for k in range(3):
            for x in (-4,0,4):m.box(x,3.8+4.4*k,9,2.15,3.15,.17,'445665','glass')
        m.box(0,17.4,0,15,.6,19,cream)
    m.set()
    m.box(-34,7,-13,15,21,28,'b4ada1')
    for j in range(4):
        y=2.3+4.15*j
        for side in (-1,1):
            for i in range(-9,10):
                x=i*3.24
                if side==1 and abs(x)<7:continue
                m.box(x,y,side*10.56,1.95,2.79,.18,'3b494c','glass')
                if not m.low:
                    m.box(x,y,side*10.7,.09,2.8,.15,'b8ac99')
                    m.box(x,y+.57,side*10.7,1.99,.08,.15,'cec6b5')
                    m.box(x,y-1.41,side*10.68,2.33,.17,.41,cream)
    for i in range(-9,9):
        x=(i+.5)*3.24
        if abs(x)>8:m.box(x,9,10.68,.28,13,.4,'b9b1a3')
    for h in [1.1,5,13.6,16.6,17.5]:m.box(0,h,0,67.8,.38,22.2,cream)
    m.box(0,9,11.5,16,21,4,stone);m.box(0,17.8,3.2,12,5,12,'b7ab9a')
    for i in range(-2,3):
        x=i*3
        m.box(x,7.4,13.6,2.17,13.3,.24,'414f54','glass')
        for h in [4.7,8.9,12.9]:m.box(x,h,13.76,2.4,.32,.25,'a89c89')
        if i<2:
            m.box(x+1.5,8,14,.66,15,1.15,cream)
            m.box(x+1.5,15.2,14,1.04,.67,1.41,cream)
    for i in range(6):m.box(0,.06+i*.11,17-i*.37,16,1+i*.12,1.9,'bbb3a7')
    m.box(0,17,14,16.3,2.5,.52,'a69d8e')
    text(m,'서울도서관',0,16.47,14.29,9,1.41,'242c2f')
    m.box(0,20.3,10.6,7.8,6.3,7,'b6afa2')
    m.box(0,23.6,10.6,8.9,.62,8.1,cream)
    for i in range(4):m.box(0,24.1+i*.41,10.6,7-i,.47,7-i,'67706d')
    for i in range(24):
        a,b=tau*i/24,tau*(i+1)/24
        p=lambda r,t:(r*sin(t),20.98+r*cos(t),14.21)
        m.face([(0,20.98,14.21),p(1.78,a),p(1.78,b)],'f3efdc')
        m.bar(p(1.8,a),p(1.8,b),.14,ink)
        if i%2==0:m.bar(p(1.32,a),p(1.65,a),.1,ink)
    for x,y in [(-.72,.55),(.5,1.2)]:m.bar((0,20.98,14.30),(x,20.98+y,14.30),.115,ink)
    for x in [-6,-3,0,3,6]:
        m.box(x,2.74,13.87,2.1,3.12,.22,'253239','glass')
        for dx in [-1,0,1]:m.box(x+dx,2.74,14.01,.075,3.14,.1,'ad9c79','metal')
def assembly(m):
    m.set(0,0,0,-.66)
    for i in range(7):m.box(0,-.7+i*.43,0,155-1.55*i,4,114-i*1.5,'c9c6b8')
    m.box(0,14,0,126,22,84,'39494e','glass')
    for s in [-1,1]:
        for x in range(-60,61,3):m.box(x,14,s*42.15,.55,22,.44,'b2b1a1')
        for y in [7,11,15,19,23]:m.box(0,y,s*42.15,124,.54,.4,'bfbca9')
        for i in range(12):
            x=(i-5.5)*12.3
            m.box(x,14.5,s*48.5,2.6,24,3,'e0dccb')
            m.box(x,4.9,s*48.5,3.35,3,3.6,'c5bfac')
        for i in range(5):m.box(s*67.65,14.5,(i-2)*16.1,3,24,2.6,'dedccd')
    for i in range(17):m.box(0,i*.26-.02,59-i*.47,49,.64,1.5,'c4bcad')
    for y,w,h,d,c in [(26,142,2,104,'e2decf'),(27.8,144,1.6,105,base),(29,145,1,106,cream),(30,91,2,82,stone)]:m.box(0,y,0,w,h,d,c)
    m.tube(0,0,31,35,34,34,'a9af9d','stone',64)
    m.tube(0,0,34.2,35.3,35,35,'598674',n=64)
    n=32 if m.low else 76
    def cap(i,j):
        a=tau*i/n;r=34*cos(pi*j/32)
        return r*cos(a),35+23*sin(pi*j/32),r*sin(a)
    for i in range(n):
        for j in range(16):
            p,q=cap(i,j),cap(i,j+1)
            m.quad(p,cap(i+1,j),cap(i+1,j+1),q,tint('78aaa0',.93+.065*cos(i*1.7)),'metal')
            if i%2==0:m.bar(p,q,.25,'598979')
    m.tube(0,0,57.8,59,4,2,'446e64')
def ddp(m):
    # Two continuous lobes shaped round the plaza. Elliptic sections roll over glazed bases.
    for x,z,a,w,d,h in [(-17,69,-.72,76,42,28),(20,-46,.18,30,86,25)]:
        m.set(x,0,z,a)
        n=40 if m.low else 104
        def point(i,j):
            t=tau*i/n;f=j/18
            r=(.78+.26*sin(pi*min(1,f*1.56))) if f<.32 else 1.04*cos((f-.32)/.68*pi/2)
            return (w*r*cos(t)*(1-.16*sin(t))+8*sin(3*t)*r*r, h*(.16+.84*sin(pi*f*.5))+(3*sin(t*2)+2.7*cos(t*3))*r,d*r*sin(t))
        for i in range(n):
            p,q=point(i,0),point(i+1,0)
            m.quad((p[0],-6,p[2]),(q[0],-6,q[2]),q,p,'2f4953','glass')
            m.bar(p,(p[0],-2,p[2]),.27,silver)
            for j in range(18):
                a,b,c,e=point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1)
                col=tint('b3b9bb',.925+.05*sin(13*i+j*71)+.055*sin(tau*i/n))
                m.quad(a,b,c,e,col,'metal')
                if not m.low and j<15:
                    m.bar(a,b,.047,'797f84')
                    m.bar(a,e,.046,'747c80')
    m.set(-38,0,55,2.28)
    m.box(0,2.3,20,36,10,15,'3b5762','glass')
    text(m,'DDP',-9,2.9,27.58,12,3.1,white)

def roof(m,w,d,y,rise,hip):
    # Four sweeps, flared eaves. The upper hip-and-gable narrows to a raised white ridge.
    for a,b in edges(rect(w,d)):
        A=(math.copysign(w*.275,a[0]),math.copysign(.15,a[1]))
        B=(math.copysign(w*.275,b[0]),math.copysign(.15,b[1]))
        n=max(6,round(math.dist(a,b)/(.88 if m.low else .37)));k=3 if m.low else 7
        def at(i,j):
            u=i/n;v=j/k
            p=vlerp(vlerp(a,b,u),vlerp(A,B,u),v)
            return xyz(p,y+rise*v**1.33+1.04*abs(2*u-1)**3*(1-v)**2)
        for i in range(n):
            for j in range(k):
                p,q,r,s=at(i,j),at(i+1,j),at(i+1,j+1),at(i,j+1)
                m.quad(p,q,r,s,tint(tile,.87+.11*(i%3)),'tile')
                if not m.low:m.bar(p,s,.098,'555e63','tile')
                if i==0:m.bar((p[0],p[1]+.12,p[2]),(s[0],s[1]+.12,s[2]),.37,'aba9a2','tile')
            p,q=at(i,0),at(i+1,0)
            m.bar(p,q,.32,'454945','tile')
            for dy,c in [(-.22,'e5d7c6'),(-.4,Jade),(-.56,red)]:
                m.bar((p[0],p[1]+dy,p[2]),(q[0],q[1]+dy,q[2]),.18,c,'tile')
            x,z=vlerp(a,b,i/n)
            if not m.low:m.bar((x,p[1]-.48,z),(x*.72,y-1.25,z*.72),.175,'38766a','stone')
        if a[0]==b[0] and hip:
            m.face([at(0,k),at(0,2),at(n,2)],'ede6d6')
    m.box(0,y+rise+.23,0,w*.57,.53,.62,'dad6cb','tile')
    for s in (-1,1):
        m.box(w*.284*s,y+rise+.48,0,.31,.83,.51,tile,'tile')
        if not m.low:
            for i in range(6):
                t=i/6
                for a in [-1,1]:m.tube((w*.5-w*.22*t)*s,d*.5*(1-t)*a,y+1.17+.65*t,y+1.58+.7*t,.135,.095,tile,'tile',6)
def gate(m,gwang=True):
    w,d,H=(47,14.2,7.2) if gwang else (31,13.5,7.6)
    m.set(0,0,0,-.017 if gwang else .725)
    centers=[-10.1,0,10.1] if gwang else [0]
    cuts=[]
    for center in centers:
        r=(2.95 if center==0 else 2.38) if gwang else 4
        cuts.append((center-r,center+r))
    ends=[-w/2]+[v for cut in cuts for v in cut]+[w/2]
    for a,b in zip(ends[::2],ends[1::2]):
        m.box((a+b)/2,(H-4)/2,0,b-a,H+4,d,stone)
        m.profiles.append([(a,-d/2),(b,-d/2),(b,d/2),(a,d/2)])
        for j in range(int(H/.54)):
            y=j*.54
            n=max(1,round((b-a)/(3 if m.low else 1.28)))
            prev=a
            for i in range(1,n+1):
                x=b if i==n else a+(b-a)*(i-(j%2)*.5)/n
                if x-prev>.06:m.box((x+prev)/2,y+.264,0,x-prev-.027,.523,d+.09,tint('b9b3a8',.92+.04*((j*3+i*7)%5)))
                prev=x
    for x,(lo,hi) in zip(centers,cuts):
        r=hi-x;h=2.5 if gwang else 2.86
        n=18 if m.low else 32
        for i in range(n):
            for s in (-1,1):
                z=s*d/2
                def point(j,l):return (x+l*cos(pi*j/n),h+l*sin(pi*j/n),z)
                p,q=point(i,r),point(i+1,r)
                m.quad(p,q,(q[0],H,z),(p[0],H,z),'b6afa2')
                t=lambda v:(v[0],v[1],v[2]+.11*s)
                m.quad(t(p),t(q),t(point(i+1,r+.64)),t(point(i,r+.64)),tint('d4cfc3',.9+.08*(i%2)))
            m.quad(p,q,(q[0],q[1],-z),(p[0],p[1],-z),'827d73')
        if not gwang:
            m.box(x,1.97,-1,2*r,5,.17,'763a2d')
            for i in range(15):m.box(x-3.68+i*.52,1.95,-.89,.08,4,.08,'422d25')
    m.box(0,H+.06,0,w+.36,.31,d+.31,'a7a39c')
    for side in (-1,1):
        for i in range(round(w/1.6)):
            x=(i+.5)*w/round(w/1.6)-w/2
            m.box(x,H+.55,side*(d/2-.15),1.45,.76,.49,'bebbad')
            m.box(x,H+.99,side*(d/2-.15),1.51,.14,.55,'686965')
    if gwang:
        for i in range(6):
            m.box(0,-.63+i*.1,28-i*.58,30,1.4,1.3,stone)
        m.box(0,-.52,15.82,30,2.1,18,'b4aea4')
        for z in range(9,25,2):m.box(0,.535,z,29.6,.02,.034,'827d77')
        for s in [-1,1]:
            m.box(s*14.95,.62,15.9,.56,.28,18,cream)
            m.box(s*14.95,1.29,15.9,.21,.18,18,stone)
            for z in range(8,26,2):
                m.box(s*14.95,.99,z,.34,1.04,.34,stone)
                m.tube(s*14.95,z,1.46,1.72,.27,.075,cream,'stone',8)
            m.box(s*30,1.6,-.25,13,7,3.2,stone)
            m.box(s*30,5.2,-.25,13.7,.48,3.84,tile)
    for upper in (False,True):
        w0=(27.8 if gwang else 22.8)-(3.3 if upper else 0)
        d0=8.1 if upper else 10.4
        y=H+.25+(5.05 if upper else 0);h=4.1 if upper else 4.5
        m.box(0,y+h*.5,0,w0,h,d0,red)
        bays=3 if gwang else 5
        for side in (-1,1):
            z=side*(d0/2+.13)
            for i in range(bays):
                x=w0*((i+.5)/bays-.5);space=w0/bays
                m.box(x,y+1.88,z,space-.65,2.29,.12,'292826' if not upper else '386657')
                for t in range(1,8):
                    m.box(x+(t/8-.5)*(space-.62),y+1.89,z+side*.09,.086,2.34,.12,'813628' if not upper else '589578')
                for dy in (.8,1.49,2.31,2.91):m.box(x,y+dy,z+side*.13,space-.58,.085,.08,'6e382b' if not upper else '6a9b80')
            for i in range(bays+1):m.tube(w0*(i/bays-.5),z,y,y+h,.36,.29,'a64232','stone',10)
            for j,c in enumerate([Jade,red,'d4af65',Jade,teal]):m.box(0,y+h-1+j*.18,z,w0+1,.19,.96+j*.27,c)
            for i in range(19):
                x=w0*(i/18-.5)
                m.box(x,y+h-.57,z,.35,.6,2.6,Jade)
                if not m.low:m.box(x,y+h-.54,z+side*1.31,.21,.23,.12,'df9b54')
        roof(m,w0+6,d0+5,y+h+.38,3.92 if upper else 3.0,upper and gwang)
        if upper:
            if gwang:
                m.box(0,y+2.54,5.25,5.5,1.87,.32,'ad864b')
                m.box(0,y+2.54,5.46,5.27,1.69,.16,'1d2425')
                text(m,'門化光',0,y+2.04,5.56,4.48,1.43,'efd988',True)
            else:
                m.box(0,y+2.39,5.31,1.21,3.4,.27,'221f1b')
                for i,c in enumerate('崇禮門'):text(m,c,0,y+3-i*1.01,5.47,.99,1.04,'fff5d2',True)
