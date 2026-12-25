"""Deterministic Y-up GLB writer. Sheets, folded skins, tubes and solid profiles in metres."""
import math,json,struct,collections,hashlib
import numpy as np
from math import sin,cos,sqrt,pi,tau,hypot
from pathlib import Path
from functools import lru_cache
from shapely import Polygon, constrained_delaunay_triangles
ROOT=Path('public/seoul-landmarks')
ROOT.mkdir(parents=True,exist_ok=True)
mat={'stone':(.79,.04),'glass':(.23,.42),'metal':(.36,.56),'tile':(.61,.14),'lamp':(.25,.2)}
@lru_cache(None)
def rgb(s):
    if isinstance(s,tuple):return s
    return tuple(bytes.fromhex(s))
def tint(c,t):
    return tuple(max(0,min(255,round(f*t))) for f in rgb(c))
def mix(c,e,t):
    return tuple(round(a+(b-a)*t) for a,b in zip(rgb(c),rgb(e)))
def unit(a):
    return a/max(np.linalg.norm(a),1e-9)
def ring(w,d=None,n=24,k=1,phase=0):
    if not d:d=w
    def p(x):return math.copysign(abs(x)**k,x)
    return [(w*p(cos(tau*i/n+phase)),d*p(sin(tau*i/n+phase))) for i in range(n)]
def rect(w,d):
    return [(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]
def xyz(p,h):
    return p[0],h,p[1]
def edges(pts):return zip(pts,pts[1:]+pts[:1])
def vlerp(a,b,u):return tuple(i+(j-i)*u for i,j in zip(a,b))
def sheet(a,b,y,z):return xyz(a,y),xyz(b,y),xyz(b,z),xyz(a,z)
def tris(f):
    for p in constrained_delaunay_triangles(Polygon(f).buffer(0)).geoms:yield list(p.exterior.coords)[:3]
class Model:
    def __init__(self,low=False):
        self.low=low
        self.parts=collections.defaultdict(list)
        self.origin=(0,0,0)
        self.angle=0
        self.profiles=[]
    def set(self,x=0,y=0,z=0,angle=0):
        self.origin=(x,y,z);self.angle=angle
    def face(self,P,c,m='stone'):
        # Adjacent quads share the same face normal, no interpolated seams at corners.
        self.parts[m].append((P,rgb(c),self.origin,self.angle))
    def quad(self,a,b,c,d,col,mat='stone'):self.face([a,b,c,d],col,mat)
    def flat(self,outline,h,col,mat='stone'):
        for p in tris(outline):self.face([xyz(v,h) for v in p],col,mat)
    def prism(self,outline,y,z,col,mat='stone',roof=None):
        for a,b in edges(outline):self.face(sheet(a,b,y,z),col,mat)
        self.flat(outline,z,roof or col,mat)
    def box(self,x,y,z,w,h,d,c,m='stone',a=0):
        u,v=cos(a),sin(a)
        f=[(x+i*u-j*v,z+i*v+j*u) for i,j in rect(w,d)]
        for p,q in edges(f):self.face(sheet(p,q,y-h/2,y+h/2),c,m)
        for r in [y-h/2,y+h/2]:self.face([xyz(p,r) for p in f],c,m)
    def bar(self,a,b,w,c,m='metal',d=None):
        ax,ay,az=a;bx,by,bz=b
        dx,dy,dz=bx-ax,by-ay,bz-az;L=math.hypot(dx,dy,dz)
        if L<.00001:return
        h=hypot(dx,dz);d=d or w
        u,v=(dx/h,dz/h) if h>1e-8 else (1,0)
        f=[(-v*i-u*dy/L*j,h/L*j,u*i-v*dy/L*j) for i,j in rect(w,d)]
        p=[(ax+x,ay+y,az+z) for x,y,z in f];q=[(bx+x,by+y,bz+z) for x,y,z in f]
        for i in range(4):self.quad(p[i-1],p[i],q[i],q[i-1],c,m)
        self.face(p,c,m);self.face(q,c,m)
    def tube(self,x,z,y0,y1,r0,r1,c,m='metal',n=0):
        n=n or (10 if self.low else 24)
        f=ring(1,n=n)
        def at(p,r,h):return x+p[0]*r,h,z+p[1]*r
        for a,b in edges(f):
            self.quad(at(a,r0,y0),at(b,r0,y0),at(b,r1,y1),at(a,r1,y1),c,m)
            self.face([(x,y1,z),at(a,r1,y1),at(b,r1,y1)],c,m)
            self.face([(x,y0,z),at(a,r0,y0),at(b,r0,y0)],c,m)
    def export(self,key):
        # Model is packed by material, all colours use the glTF linear colour space.
        binary=bytearray()
        doc=dict(asset=dict(version='2.0',generator='Seoul landmark studies'),scene=0,scenes=[dict(nodes=[0])],
           nodes=[dict(name=key,mesh=0)],meshes=[dict(primitives=[])],materials=[],bufferViews=[],accessors=[])
        def attr(buf,kind,typ,target=34962,**kw):
            while len(binary)%4:binary.append(0)
            doc['bufferViews'].append(dict(buffer=0,byteOffset=len(binary),byteLength=buf.nbytes,target=target))
            binary.extend(buf.tobytes())
            doc['accessors'].append(dict(bufferView=len(doc['bufferViews'])-1,componentType=typ,count=len(buf),type=kind,**kw))
            return len(doc['accessors'])-1
        count=0;extent=[]
        for m,entries in self.parts.items():
            ps=[];cs=[];indices=[];offset=0
            for P,c,(x,y,z),theta in entries:
                u,v=cos(theta),sin(theta)
                ps.extend((x+i*u-k*v,y+j,z+i*v+k*u) for i,j,k in P)
                cs.extend([c]*len(P))
                for k in range(2,len(P)):indices.extend([offset,offset+k-1,offset+k])
                offset+=len(P)
            pos=np.array(ps,dtype='<f4');ix=np.array(indices,dtype='<u4').reshape(-1,3)
            nn=np.cross(pos[ix[:,1]]-pos[ix[:,0]],pos[ix[:,2]]-pos[ix[:,0]])
            length=np.linalg.norm(nn,axis=1)
            good=length>1e-8;ix=ix[good];nn=nn[good]/length[good,None]
            if not len(ix):continue
            nor=np.zeros_like(pos);nor[ix]=nn[:,None,:]
            assert np.isfinite(pos).all()
            extent.append(pos);count+=len(ix)
            col=np.asarray(cs)/255
            col=(255*np.where(col<=.04045,col/12.92,((col+.055)/1.055)**2.4)).round().astype('u1')
            col=np.c_[col,np.full(len(col),255,dtype='u1')]
            at=dict(POSITION=attr(pos,'VEC3',5126,min=pos.min(0).tolist(),max=pos.max(0).tolist()),
                    NORMAL=attr(nor,'VEC3',5126),COLOR_0=attr(col,'VEC4',5121,normalized=True))
            rough,metal=mat[m]
            material=dict(name=m,doubleSided=True,pbrMetallicRoughness=dict(metallicFactor=metal,roughnessFactor=rough))
            if m=='lamp':material['emissiveFactor']=[.33,.242,.127]
            doc['meshes'][0]['primitives'].append(dict(attributes=at,indices=attr(ix.astype('<u2' if offset<65535 else '<u4').ravel(),'SCALAR',5123 if offset<65535 else 5125,34963),material=len(doc['materials'])))
            doc['materials'].append(material)
        while len(binary)%4:binary.append(0)
        doc['buffers']=[dict(byteLength=len(binary))]
        data=json.dumps(doc,separators=(',',':')).encode('utf8')
        data+=b' '*((-len(data))%4)
        buf=struct.pack('<4sIIII',b'glTF',2,28+len(data)+len(binary),len(data),0x4e4f534a)+data+struct.pack('<II',len(binary),0x004e4942)+binary
        out=ROOT/(key+('.lod1' if self.low else '')+'.glb')
        out.write_bytes(buf)
        bb=np.concatenate(extent)
        return dict(tris=count,size=len(buf),hash=hashlib.sha256(buf).hexdigest()[:12],bounds=[bb.min(0).round(2).tolist(),bb.max(0).round(2).tolist()])

@lru_cache(None)
def lettering(s,classic):
    # Vector contours are baked once. The viewer has no font or platform dependencies.
    from fontTools.ttLib import TTFont
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    from shapely import symmetric_difference_all
    font=TTFont('C:/Windows/Fonts/'+('batang.ttc' if classic else 'malgunbd.ttf'),fontNumber=0)
    gs=font.getGlyphSet();cmap=font.getBestCmap()
    out=[];u=0;em=font['head'].unitsPerEm
    for letter in s:
        g=gs[cmap[ord(letter)]];pen=DecomposingRecordingPen(gs);g.draw(pen)
        paths=[];line=[]
        for op,points in pen.value:
            if op=='moveTo':line=[points[0]]
            if op in ('lineTo','qCurveTo','curveTo'):line.extend(p for p in points if p is not None)
            if op in ('closePath','endPath') and len(line)>2:
                paths.append(Polygon([(u+x/em,y/em) for x,y in line]).buffer(0))
        shape=symmetric_difference_all(paths)
        for tri in constrained_delaunay_triangles(shape).geoms:out.append(list(tri.exterior.coords)[:3])
        u+=g.width/em+.07
    font.close()
    return out,u
def text(m,s,x,y,z,w,h,c,classic=False,angle=0):
    if m.low:return
    polys,u=lettering(s,classic)
    for f in polys:
        m.face([(x+(i/u-.5)*w*cos(angle),y+j*h,z+(i/u-.5)*w*sin(angle)) for i,j in f],c,'metal')
