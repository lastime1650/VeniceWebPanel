"""Observed apartment planting strips. Narrow profiles are referenced to B002,
F004, or to the named, newly reconciled roads. Every cross section is tested
against existing geometry before its samples are emitted (metres in map space).
"""
from importlib import import_module
from pathlib import Path
from collections import defaultdict
import math,json,struct,gzip,sys
import shapely as sh,numpy as np
b=import_module('garden-bake')
geo=b.geo;r=geo.root
from spatial import read
from atomic_write import atomic_write_text
base=Path('public/seoul-estate-garden')
digest=read(base/'index.json')
geo.inputs += [r/name for name in ('reconcile-imun.json','reconcile-deck.json','reconcile-street.json','approach-clear.json')]
geo.hidden,geo.new,geo.revision=geo.load_changes()
def polygon(a):return sh.Polygon(np.array(a[0]).reshape(-1,2),[np.array(k).reshape(-1,2)for k in a[1:]])
def ring(a):return sh.Polygon(np.array(a).reshape(-1,2))
play=json.loads(gzip.decompress((r/'play-active.json.gz').read_bytes()))
playmask=sh.STRtree([polygon(item['floor'])for item in play]+[polygon(item['access'])for item in play if item['access']])
court=sh.STRtree([ring(row['outline'])for row in read(r/'court-soil.json')['rings']])
roads=read(r/'approach-rings.json')
drive=sh.STRtree([polygon(row)for site in roads.values()for row in site['carr']])
walk=sh.STRtree([polygon(row)for site in roads.values()for row in site['walk']])
frames=read(r/'boundary-live.json')
imun=[[-4761.402773,-10727.767849]]
parallel=[[133,-3.72],[145,-4.47],[154.2,-5.02],[172,-6.05],[190.1,-6.37],[204.4,-6.75],
          [228,-6.78],[252.2,-6.21],[263.3,-5.73],[272.7,-5.08],[282.0,-3.19],[290,-1.69]]
def imu(d):return np.array(imun)+np.array([[u,v+d]for u,v in parallel])@np.array([[.872,.489],[-.489,.872]])
def local_profile(p,u,s0,s1,off=0,slope=0):
    e,h=u
    return sh.LineString([np.array(p)+np.array([e*s-h*(off+slope*s),h*s+e*(off+slope*s)]) for s in (s0,s1)])
def axis(n):
    if n==26: # w1456459309
        return sh.LineString([[-3513.54,-11111.35],[-3428.63,-11124.83]])
    if n==40: # B002 0712647
        return sh.LineString([[-4910.34,-2014.73],[-4855.7,-2038.86]])
    if n==96: # B002 0106170
        return sh.LineString([[-26300.93,-6409.85],[-26238.88,-6401.85]])
    if n==122:return sh.LineString(imu(0))
    if n==142:
        # North limit of the measured walk, up to the break before Gate 3.
        return sh.LineString([[-4883.249,-10783.494],[-4918.174,-10791.152],[-4924.454,-10792.839]])
    if n==146:
        return local_profile((-4413.714,-10780.412),(.02,1.),-10.3,38.9)
    if n==147: # East section of r15073106 confirmed from both 147 and 148.
        return sh.LineString([[-4417.6,-10723.86],[-4362.6,-10720.65]])
    if n==149:
        return local_profile((-4675.509416,-10577.564127),(-.375,.927),-55.,40.,0,.016)
    l=[(a,b,c,d)for m,k,a,b,c,d,h,w in frames if m==n]
    h=sh.line_merge(sh.union_all(sh.linestrings(np.array(l).reshape(-1,2,2))))
    assert h.geom_type=='LineString'
    return h
# [front,back,front setback at first/last station,tree pitch,height,crown]
# 28, 39, 41 follow the exact interior side of the surveyed fence return.
bands={26:(1.66,7.22,6.,7.,6.4,6.2,4.2),28:(-.32,-3.86,.7,1.35,5.52,7.91,3.1),
       # The sharp rear corner at station 34 folds beyond 3.55 m.
       39:(-.17,-3.52,.11,.5,5.2,8.32,5.9),40:(.27,1.375,3.,3.6,7.,3.71,2.31),
       41:(-.18,-4.52,.22,.35,4.43,8.44,6.42),96:(-.95,.53,2.9,3.6,6.67,4.73,2.36),
       122:(4.785,10.87,22.4,16.2,5.95,6.12,4.33),
       142:(.095,5.98,3.41,6.4,6.75,7.1,4.56),
       146:(3.83,8.53,2.03,2.46,6.39,4.43,3.28),
       147:(1.34,5.21,3.4,15.2,8.12,5.12,3.69),
       149:(-4.45,-9.81,13.8,18.6,6.51,6.67,4.17)}
def packed(file):
    raw=gzip.decompress(file.read_bytes())
    _,i,j,n,k,m,*_=struct.unpack_from('<4siiIIIII',raw)
    rows=np.frombuffer(raw,'u1',k*8,32+8*n).reshape(-1,8)
    pts=rows[:,:4].copy().view('<u2')*.1+[i*1000,j*1000]
    xyz=np.frombuffer(raw,'<u2',m*6,32+8*n+8*k).reshape(-1,3,2)*.1+[i*1000,j*1000]
    return np.c_[pts,rows[:,5]*.05,rows[:,6],rows[:,7]],sh.polygons(xyz)
def solids(line,n):
    a,c,u,v=line.buffer(85).bounds
    items=[];side=[];prior=[];existing=[];canopy=[];hard=[];walks=[]
    def nearby(t,d=16):
        if len(t):return t.geometries[t.query(line,predicate='dwithin',distance=d)]
        return []
    for i in range(int(a//1000),int(u//1000)+1):
        for j in range(int(c//1000),int(v//1000)+1):
            key=f'{i}_{j}'
            if key not in geo.tile_keys:continue
            t=geo.current(key)[0]
            hard.extend(nearby(t))
            items.extend(sh.buffer(nearby(geo.objects(key)),.22))
            items.extend(nearby(b.approach(key)))
            hd,k=geo.terrain(key)
            ids=hd.query(line,predicate='dwithin',distance=16)
            k=np.array(k)
            items.extend(hd.geometries[ids[k[ids]==0]])
            side.extend(hd.geometries[ids[k[ids]==2]])
            st,chm=b.treePts(key)
            if st.size:canopy.extend(sh.buffer(sh.points(st),1.36))
            if chm.size:canopy.extend(sh.buffer(sh.points(chm[:,:2]),chm[:,2]))
            files=[base/digest['key']/(key+'.bin')]
            if key=='-5_-11':files.extend(base.glob('ipark-*.bin'))
            for f in files:
                if not f.exists():continue
                pts,xyz=packed(f)
                dist=sh.distance(sh.points(pts[:,:2]),line)
                prior.extend(pts[dist<19])
                walks.extend(nearby(sh.STRtree(xyz)))
    items.extend(nearby(playmask))
    items.extend(nearby(court))
    items.extend(nearby(drive))
    side.extend(nearby(walk))
    for kind,radius,q,name in geo.features(line.buffer(17).bounds):
        if q.distance(line)>16:continue
        if kind in ('entry','fixture','net','walk','walkPaver'):
            items.append(q.buffer(radius+.03))
        if kind in ('drive','artery'):
            items.append(q.buffer(radius))
    for m,k,x,z,u,v,h,w in frames:
        if m==n or m in (28,39,41) or line.distance(sh.Point(x,z))>16:continue
        items.append(sh.LineString([(x,z),(u,v)]).buffer(w+.03))
    hard=sh.union_all(hard)
    front=sh.union_all(items+[hard.buffer(.115,join_style='mitre')])
    other=sh.union_all(side+walks)
    for q in (front,other,hard):sh.prepare(q)
    can=sh.union_all(nearby(sh.STRtree(canopy)))
    return front,other,hard,can,prior
def candidates(line,front,rear,begin,end,n,step):
    p=sh.get_coordinates(line)
    v=np.diff(p,axis=0)
    L=np.linalg.norm(v,axis=1)
    norm=np.c_[-v[:,1],v[:,0]]/L[:,None]
    sides=np.vstack([norm[0],norm[:-1]+norm[1:],norm[-1]])
    sides[1:-1]/=1+np.sum(norm[:-1]*norm[1:],axis=1)[:,None]
    def shift(x):return imu(x)if n==122 else p+sides*x
    a=shift(front);c=shift(rear)
    s=0.
    for i,length in enumerate(L):
        lo=max(0,begin-s);hi=min(length,line.length-end-s)
        if hi-lo>.09:
            count=math.ceil((hi-lo)/step)
            def at(t,x):return x[i]+(x[i+1]-x[i])*t/length
            for j in range(count):
                l=lo+(hi-lo)*j/count;r=lo+(hi-lo)*(j+1)/count
                yield s+l,s+r,np.array([at(l,a),at(r,a),at(r,c),at(l,c)]).round(3)
        s+=length

def build(n,cells,hidden):
    line=axis(n)
    front,side,buildings,canopy,prior=solids(line,n)
    oldtrees=sh.union_all([sh.Point(x,z).buffer(r)for x,z,r,k,m in prior if k<5])
    left,right,start,end,pitch,h,cw=bands[n]
    kept=[];trees=[];stems=[];rail=[];candidatesSeen=0
    def owner(center):
        key=','.join(str(int(k//200)*200)for k in center)
        return cells[key]
    guard=sh.union_all([front,side])
    sh.prepare(guard)
    for u,v,quad in candidates(line,left,right,start,end,n,.76):
        candidatesSeen+=1
        shape=sh.Polygon(quad)
        if not shape.is_valid or shape.area<.09 or guard.intersects(shape):continue
        s=round(.5*(u+v),3)
        center=quad.mean(0)
        tree=[0,0]
        mid=quad[[0,1]].mean(0)
        p=sh.Point(center)
        span=min(cw*(1+.167*math.cos(s*.874)),(p.distance(buildings)-.2)*1.85)
        r=.5 if abs(right-left)>1.55 else .34
        lo=mid+(center-mid)*(.844 if n==146 else min(1.,1.34/abs(right-left)))
        if guard.intersects(sh.Point(lo).buffer(r)):continue
        plaque=n==142 and 26.1<s<34.5
        if not plaque and s-start>1.6 and (not trees or s-trees[-1]>pitch*(.92+.095*math.sin(s*.32))) and span>1.73:
            if all(t.is_empty or p.distance(t)>span*.39 for t in (canopy,oldtrees)) and p.distance(front)>.55:
                tree=[round(h*(1+.116*math.sin(.78*s)),2),round(span,2)]
                trees.append(s);stems.append(p)
        kept.append(shape)
        owner(center).append([n,s,*quad.ravel().tolist(),*tree])
    mask=sh.union_all(kept)
    if n in (26,122,146,149):
        f={26:-1.7,122:.362,146:3.53,149:-4.20}[n]
        for u,v,quad in candidates(line,f,f+.045,start,end,n,2.19):
            a,c=quad[0:2]
            shape=sh.LineString([a,c])
            if shape.distance(front)<.11 or shape.distance(canopy)<.07:continue
            if any(p.distance(shape)<.51 for p in stems):continue
            rail.append(shape)
            owner(.5*(a+c)).append([n,round(u,3),*a,*c])
    rows=[]
    for x,z,r,k,m in prior:
        p=sh.Point(x,z)
        if k>=5 and p.distance(mask)<r+.033:rows.append([round(float(x),1),round(float(z),1)])
    hidden.extend(rows)
    return dict(axis=round(line.length,3),profiles=len(kept),sourceSections=candidatesSeen,
                area=round(mask.area,2),newTrees=len(trees),replacedOldShrubs=len(rows),
                frontageM=round(sum(k.length for k in rail),3),
                stemsCross=sum(guard.intersects(p) for p in stems),
                areaCross=round(mask.intersection(guard).area,4),
                frontageCross=round(sh.union_all(rail).intersection(front).length,4))
def footways():
    # Three source payloads may contain a walk meeting either new approach.
    # Use the actual carriage and walk polygons. Leave Gate 8 to garden-crossings.
    files=[base/digest['key']/(k+'.bin')for k in ('-4_-12','-5_-11')]
    files+=list(base.glob('ipark-*.bin'))
    edits={};seen={};reported={}
    current={name:sh.union_all([polygon(k)for k in row['carr']+row['walk']])
        for name,row in roads.items()if name in ('120','122','26','145','146','147','149')}
    combined=sh.union_all(list(current.values())).buffer(.003,join_style='mitre')
    for f in files:
        _,tri=packed(f)
        touch=sh.intersects(tri,combined)
        removed=0.;after=0;pieces=[]
        for shape in tri[touch]:
            old=np.array(shape.exterior.coords[:3])
            token=','.join(str(round(x*10))for x in old.ravel())
            assert token not in seen
            seen[token]=1
            retained=shape.difference(combined)
            removed+=shape.area-retained.area
            owner=np.floor(old.mean(0)/200).astype(int)*200
            key=','.join(str(x)for x in owner)
            result=[]
            for part in sh.get_parts(sh.constrained_delaunay_triangles(retained)):
                v=np.array(part.exterior.coords[:3]).round(5)
                if sh.Polygon(v).area<.000001:continue
                if part.exterior.is_ccw!=shape.exterior.is_ccw:v=v[::-1]
                result.extend(v.ravel().tolist());after+=1;pieces.append(sh.Polygon(v))
            edits.setdefault(key,{})[token]=result
        before=sh.union_all(tri[touch])
        new=sh.union_all(pieces)
        assert abs(before.area-removed-new.area)<.009
        footprint={}
        for name,g in current.items():
            footprint[name]=round(g.intersection(before).area,4)
            assert g.intersection(new).area<.0001
        reported[f.name]=dict(cut=int(touch.sum()),after=after,removed=round(removed,4),contact=footprint)
    return edits,reported

def run():
    cells=defaultdict(list);hidden=[]
    report={}
    for n in bands:
        report[n]=build(n,cells,hidden)
        print(n,report[n],flush=True)
    for r0 in report.values():assert not r0['stemsCross'] and not r0['areaCross'] and not r0['frontageCross']
    edits,foot=footways()
    print('crossings',foot)
    out='// Local metres. Generated from source lines and verified envelopes by garden-verge.py.\n'
    out+='export const streetPlants:Record<string,number[][]>='+json.dumps(cells,separators=(',',':'))+';\n'
    out+='export const streetReplace:number[][]='+json.dumps(hidden)+';\n'
    out+='export const streetJoin:Record<string,Record<string,number[]>>='+json.dumps(edits,separators=(',',':'))+';\n'
    atomic_write_text(Path('src/character/world/seoul/estateGardenVergeData.ts'),out)
    atomic_write_text(r/'garden-verge.json',json.dumps(dict(inputs=geo.revision,sites=report,paths=foot),indent=2))
if __name__=='__main__':run()
