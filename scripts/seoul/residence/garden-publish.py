"""Validate derived material weights, paths and planting, then atomically publish.
Run --seal under the batch lane. Run --publish under the public lane.
"""
from importlib import import_module
import json,gzip,struct,hashlib,sys,time,re
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np
import cv2,shapely as sh
from scipy.spatial import cKDTree
b=import_module('garden-bake')
from spatial import read
from atomic_write import atomic_write_bytes,atomic_write_text
geo=b.geo
snap=read(geo.work/'snapshot.json')
source=snap['key']
assert source==b.ver and snap['inventory']['key']==geo.stamp,'Stale inputs'
courts=import_module('garden-courtways')
token=hashlib.sha256(Path(__file__).read_bytes()+Path(courts.__file__).read_bytes()+source.encode()).hexdigest()[:12]
out=geo.work/('sealed-'+token)
out.mkdir(exist_ok=True)
dest=Path('public/seoul-estate-garden')
summary=Counter()
models=np.zeros(8,dtype=int)
origins=np.zeros(5,dtype=int)
perGu={g:Counter() for g,_ in geo.districts}
tiles={}
rim={}
rawPoints=[]
additional={}
def cells(name):return tuple(map(int,name.split('_')))

def unpack(tile):
    data=gzip.decompress(additional[tile][0] if tile in additional else (b.folder/(tile+'.bin')).read_bytes())
    magic,i,j,e,p,m,pitch,pad=struct.unpack('<4siiIIIII',data[:32])
    assert (i,j)==cells(tile) and magic==b'SCG1' and pitch==250 and pad==0
    assert len(data)==32+(e+p)*8+m*12
    v=np.frombuffer(data,'u1',8*e,32).reshape(-1,8).copy()
    r=np.frombuffer(data,'u1',8*p,32+8*e).reshape(-1,8).copy()
    mesh=np.frombuffer(data,'<u2',6*m,32+8*(e+p)).reshape(-1,6)
    return v,r,mesh

def decode_vertex(v):return v[:,:4].copy().view('<u4').reshape(-1)
def decode_position(r):return r[:,:4].copy().view('<u2').astype('i4')
def collect():
    start=0
    for tile,st in snap['tiles'].items():
        if tile in additional:st=additional[tile][1]
        i,j=cells(tile)
        v,r,mesh=unpack(tile)
        for name in ('estatesM2','measuredGreenM2','freshAvailableM2','newGreenM2','driveM2','walkM2','paverM2',
                     'candidateCount','rejectedVector','municipalM2'):
            summary[name]+=st.get(name,0)
        summary['rejectedLocal']+=st.get('candidateCount',0)-st.get('rejectedVector',0)-len(r)
        assert (len(v),len(r),len(mesh))==(st['vertices'],st['trees']+st['shrubs'],st['triangles'])
        ids=decode_vertex(v)
        assert np.all(ids<401*401) and np.all(ids[1:]>ids[:-1])
        assert np.all(v[:,4:6]<=240) and np.all(v[:,6]>0)
        x=ids%401;z=ids//401
        edge=np.flatnonzero((x==0)|(x==400)|(z==0)|(z==400))
        for n in edge:
            key=(400*i+int(x[n]),400*j+int(z[n]))
            rim.setdefault(key,[]).append((tile,n))
        assert np.all(r[:,6]<8) and np.all((r[:,7]>0)&(r[:,7]<=4)) and np.all(r[:,5]>=7)
        xy=decode_position(r)
        assert np.all(xy<10000) and np.all((xy%10)==5)
        if len(mesh):
            pts=mesh.reshape(-1,3,2).astype('i4')
            d=pts[:,1]-pts[:,0];e=pts[:,2]-pts[:,0]
            assert np.all(d[:,0]*e[:,1]-d[:,1]*e[:,0]<0)
            assert np.all(pts<=10000)
            lo=pts.min(axis=1);hi=pts.max(axis=1)
            assert np.all(lo//2000==(hi-1)//2000)
        sl=slice(start,start+len(r))
        tiles[tile]=(v,r,mesh,sl)
        start+=len(r)
        rawPoints.append(np.column_stack((xy*.1+[1000*i,1000*j],r[:,4:])))
    # A km rim is represented by exactly the same bytes in every owner's tile.
    # Conflicting masks come from rounded polygon rasterisation, and on that
    # single shared vertex the unchanged ground wins.
    summary['rimVertices']=len(rim)
    for (x,z),rows in rim.items():
        expected=4 if x%400==0 and z%400==0 else 2
        values=[tiles[tile][0][n,4:7].tolist() for tile,n in rows]
        if len(rows)!=expected or any(v!=values[0] for v in values):
            summary['rimRestored']+=1
            for k,n in rows:tiles[k][0][n,6]=0
    return np.vstack(rawPoints)

def validate(points):
    pts=points[:,:2]
    crown=points[:,3]*.05
    tree=points[:,4]<5
    footprint=np.where(tree,crown,np.minimum(crown,.6))
    keep=np.ones(len(pts),bool)
    # Physical barriers and root competition are checked again after dm quantisation.
    print('postfilter',len(pts),flush=True)
    previouslyVerified=set()
    # Avoid repeating the very same exact vector tests on byte-identical inputs.
    # Only possible if the old full pass removed no plants for these five tests.
    lineage=b.folder/'lineage.json'
    if lineage.exists():
        origin=read(lineage)
        parent=geo.work/origin['parent']
        for proof in geo.work.glob('sealed-*/audit.json'):
            old=read(proof)
            if old['source']!=origin['parent']:continue
            labels=['rejectedBuilding','rejectedHD','rejectedObject','rejectedDoor','rejectedInfrastructure']
            if any(old['processed'].get(k,1) for k in labels):continue
            for k in labels:summary[k]=0
            previous=read(parent/'signatures.json')
            hashes=read(b.folder/'signatures.json')
            for name,sig in hashes.items():
                f=name+'.bin'
                same=previous.get(name)==sig or (origin.get('siteChange') and name not in origin['changed'])
                if name not in additional and same and (parent/f).exists() and (parent/f).read_bytes()==(b.folder/f).read_bytes():
                    previouslyVerified.add(name)
            summary['verifiedIdenticalVectors']=len(previouslyVerified)
            break
    geom=sh.points(pts)
    district=np.full(len(pts),-1,dtype='i4')
    for j,(_,polygon) in enumerate(geo.districts):
        sh.prepare(polygon)
        x,z,X,Z=polygon.bounds
        a=np.flatnonzero((pts[:,0]>=x)&(pts[:,0]<=X)&(pts[:,1]>=z)&(pts[:,1]<=Z))
        district[a[sh.contains_xy(polygon,*pts[a].T)]]=j
    missing=district<0
    if missing.any():district[missing]=geo.district_tree.nearest(geom[missing])
    for q,(tile,(_,rows,mesh,sl)) in enumerate(tiles.items()):
        if not len(rows):continue
        geo.src.memory()
        i,j=cells(tile);xy=pts[sl];t=tree[sl]
        rad=crown[sl]; local=geom[sl]
        if tile=='-10_-1':
            # The two-tone Maple border extends beyond the service-road edge.
            # Protect all of it, including the outer canopy of the low shrubs.
            loop=next(g for _,_,g,fid in geo.features((-9055,-958,-9035,-928)) if fid=='w1580978071')
            turn=sh.LineString(sh.get_coordinates(loop)[1:8])
            conflict=sh.distance(local,turn)<rad+3.63
            summary['rejectedMapleBorder']=int(conflict.sum())
            keep[sl][conflict]=False
        margin=24
        box=sh.box(i*1000-margin,j*1000-margin,i*1000+1000+margin,j*1000+1000+margin)
        obs=[[],[],[],[]]
        trunks=[];canopy=[]
        for a in range(i-1,i+2):
            for c in range(j-1,j+2):
                key=f'{a}_{c}'
                if tile not in previouslyVerified:
                    for k,index in enumerate((geo.current(key)[0],geo.terrain(key)[0],geo.objects(key),b.approach(key))):
                        obs[k].extend(index.geometries[index.query(box)])
                st,ch=b.treePts(key)
                def near(v):
                    return v[(v[:,0]>i*1000-12)&(v[:,0]<i*1000+1012)&(v[:,1]>j*1000-12)&(v[:,1]<j*1000+1012)]
                trunks.extend(near(st));canopy.extend(near(ch))
        for k,index in enumerate([*map(sh.STRtree,obs),b.fixed]):
            if not len(index):continue
            d=rad+[.70,.05,.72,.55,.55][k]
            a,c=index.query(local,predicate='dwithin',distance=d)
            bad=np.unique(a)
            summary[['rejectedBuilding','rejectedHD','rejectedObject','rejectedDoor','rejectedInfrastructure'][k]]+=len(bad)
            if len(bad):keep[sl][bad]=False
        if len(trunks):
            d=cKDTree(np.asarray(trunks)).query(xy)[0]
            bad=d<np.where(t,np.maximum(4.5,rad+3.65),2.15)
            summary['rejectedSurveyedTree']+=int(bad.sum())
            keep[sl][bad]=False
        if len(canopy):
            ch=np.asarray(canopy)
            near=cKDTree(xy).sparse_distance_matrix(cKDTree(ch[:,:2]),8.82,output_type='ndarray')
            l=near['i'];r=near['j']
            tooClose=near['v']<np.where(t[l],rad[l]+ch[r,2]+.05,rad[l]+1.06)
            bad=np.unique(l[tooClose])
            summary['rejectedCHM']+=len(bad)
            keep[sl][bad]=False
        if q%60==0:print(q,round(time.time()-start,1),flush=True)
    # Compare across all data boundaries. Neighbouring foliage can touch, but
    # overlapping crowns/roots are removed without relocating a specimen.
    pairs=cKDTree(pts).query_pairs(6.4,output_type='ndarray')
    a,c=pairs.T
    dist=np.linalg.norm(pts[a]-pts[c],axis=1)
    conflict=dist<np.where(tree[a]&tree[c],crown[a]+crown[c],np.maximum(2.1,footprint[a]+footprint[c]))
    for u,v in pairs[conflict]:
        if keep[u] and keep[v]:
            # Prioritise mapped rows, taller trees and established green.
            loser=v if (tree[u],-points[u,5],points[u,2])>=(tree[v],-points[v,5],points[v,2]) else u
            keep[loser]=False
            summary['rejectedPair']+=1
    assert not (keep[a[conflict]] & keep[c[conflict]]).any()
    nearest=cKDTree(pts[keep]).query(pts[keep],k=2)[0][:,1].min()
    summary['minimumSeparationM']=round(float(nearest),3)
    summary['crownIntersectionsAfter']=0
    for k,(name,g) in enumerate(geo.districts):
        ids=(district==k)&keep
        perGu[name].update(dict(trees=int((ids&tree).sum()),shrubs=int((ids&~tree).sum()),inferredOnFormerConstruction=int((ids&(points[:,5]==4)).sum())))
    return keep

def shadow(i,j,points,index,vertices):
    # Reproject the accepted tree shadows with adjacent points included. Both km
    # owners run the same 1m raster and the same 2.5m sampling kernel.
    start=np.array([1000*i,1000*j])
    ids=index.query_ball_point(start+500,514,p=np.inf)
    if not ids or not len(vertices):return
    pad=16; canvas=np.zeros((1000+2*pad,1000+2*pad),'u1')
    for k in (False,True):
        for x,z,h,d,t,s in points[ids]:
            if (t<5)!=k:continue
            u=int(x-start[0]-.5)+pad; v=int(z-start[1]-.5)+pad
            cv2.circle(canvas,(u,v),max(1,int(d)//20),124 if k else 57,-1)
    shade=cv2.GaussianBlur(canvas,(7,7),1.25)
    grid=np.meshgrid(*(2*[np.arange(401,dtype='f')*2.5+pad-.5]))
    smooth=cv2.remap(cv2.GaussianBlur(shade.astype('f'),(7,7),.87),*grid,cv2.INTER_LINEAR)
    vertices[:,7]=np.rint(smooth.ravel()[decode_vertex(vertices)])

def merge_walk_seams():
    # Paving may have a long triangle on one side of a tile cut and two
    # shorter ones on the other. Split both sides at the union of their
    # actual dm coordinates, without moving a single surveyed boundary.
    breaks=defaultdict(set)
    touched=defaultdict(set)
    for name,(_,_,mesh,_) in tiles.items():
        origin=np.array(cells(name))*10000
        pts=mesh.astype('i4').reshape(-1,3,2)+origin
        for dim in (0,1):
            for k in range(3):
                a=pts[:,k];z=pts[:,(k+1)%3]
                for n in np.flatnonzero((a[:,dim]%2000==0)&(a[:,dim]==z[:,dim])):
                    key=dim,int(a[n,dim])
                    breaks[key].update([int(a[n,1-dim]),int(z[n,1-dim])])
                    touched[name].add(n)
    cap=defaultdict(list)
    edges=defaultdict(list)
    for name,ids in touched.items():
        v,r,mesh,sl=tiles[name]
        origin=np.array(cells(name))*10000
        points=mesh.astype('i4').reshape(-1,3,2)+origin
        split=[];todo=[points[n] for n in sorted(ids)]
        while todo:
            p=todo.pop()
            done=[];changed=False
            for k in range(3):
                a,b,c=p[k],p[(k+1)%3],p[(k+2)%3]
                for dim in (0,1):
                    if a[dim]!=b[dim] or a[dim]%2000:continue
                    key=dim,int(a[dim]);s,t=int(a[1-dim]),int(b[1-dim])
                    u,w=min(s,t),max(s,t)
                    knots=sorted(j for j in breaks[key] if u<j<w)
                    if knots:
                        knot=a.copy();knot[1-dim]=knots[0]
                        todo.extend([np.array([a,knot,c]),np.array([knot,b,c])])
                        changed=True
                        break
                    owner=(p.sum(0)-origin*3)//6000
                    done.append(((*key,u,w),(name,int(owner[0]+5*owner[1]),a-origin,b-origin,int(np.sign(c[dim]-a[dim])))))
                if changed:break
            if not changed:
                split.append(p-origin)
                for key,value in done:edges[key].append(value)
        summary['splitWalkTriangles']+=len(split)-len(ids)
        result=np.concatenate([np.delete(mesh,sorted(ids),axis=0),np.asarray(split,'<u2').reshape(-1,6)])
        tiles[name]=(v,r,result,sl)
    for key,uses in edges.items():
        if len(uses)==2:
            assert uses[0][-1]==-uses[1][-1],('duplicate walk edge',key,uses)
            summary['sharedWalkEdges']+=1
        else:
            assert len(uses)==1
            # This portion ends exactly on a clip line and has no neighbouring
            # paving. Emit the short vertical face only on its owning side.
            name,owner,a,b,_=uses[0]
            cap[name].append([owner,*a,*b])
            summary['walkTerminals']+=1
    return cap

def seal():
    global models,origins,additional
    additional,private=courts.rebuild()
    print('private sidewalks',private['ways'],private['lengthM'],private['tiles'],flush=True)
    points=collect()
    caps=merge_walk_seams()
    keep=validate(points)
    chosen=points[keep]
    spatial=cKDTree(chosen[:,:2])
    files={}
    ownership={}
    for name,(v,r,m,sl) in tiles.items():
        i,j=cells(name)
        v=v[v[:,6]>0]
        r=r[keep[sl]]
        if not(len(v) or len(r) or len(m)):continue
        shadow(i,j,chosen,spatial,v)
        ids=decode_vertex(v)
        x=ids%401;z=ids//401
        shared=(x==0)|(x==400)|(z==0)|(z==400)
        for n in np.flatnonzero(shared):
            key=(int(x[n])+400*i,int(z[n])+400*j)
            ownership.setdefault(key,[]).append(bytes(v[n,4:]))
        summary['vertices']+=len(v)
        summary['walkTriangles']+=len(m)
        models+=np.bincount(r[:,6],minlength=8)
        origins+=np.bincount(r[:,7],minlength=5)
        if len(r):
            xy=decode_position(r)//2000
            cells25=np.bincount(xy[:,0]+5*xy[:,1],minlength=25)
            summary['maxPlantsPer200m']=max(summary['maxPlantsPer200m'],int(cells25.max()))
        summary['tiles']+=1
        ends=np.array(caps[name],'<u2').reshape(-1,5)
        hdr=struct.pack('<4siiIIIII',b'SCG1',i,j,len(v),len(r),len(m),250,len(ends))
        raw=hdr+v.tobytes()+r.tobytes()+m.tobytes()+ends.tobytes()
        binary=gzip.compress(raw,compresslevel=5,mtime=0)
        atomic_write_bytes(out/(name+'.bin'),binary)
        summary['bytes']+=len(binary)
        files[name]=hashlib.sha256(binary).hexdigest()
    mismatches=sum(1 for (x,z),v in ownership.items() if len(set(v))>1 or len(v)!=(4 if x%400==0 and z%400==0 else 2))
    assert mismatches==0
    summary['rimConflictsAfter']=mismatches
    summary['trees']=int(models[:5].sum())
    summary['shrubs']=int(models[5:].sum())
    summary['municipalM2']=round(summary['municipalM2'],1)
    summary['paverM2']=round(summary['paverM2'],1)
    summary['rejectedTotal']=summary['candidateCount']-len(chosen)
    report=dict(key=token,source=source,snapshot=snap['inventory'],tilesWithSites=len(tiles),entries=len(b.profiles),
                processed=summary,models=models.tolist(),origins=origins.tolist(),perDistrict=perGu,privateWalks=private,
                note='Model shapes and placement are inferred. Origins 1 OSM tree row, 2 OSM green, 3 L3 green/forest, 4 former construction soil.')
    atomic_write_text(out/'audit.json',json.dumps(report,indent=2,ensure_ascii=False))
    atomic_write_text(out/'checksums.json',json.dumps(files,sort_keys=True))
    print(token,dict(summary),round(time.time()-start,1),flush=True)

def publish():
    # render-lock.mjs consumes RENDER_LANE and clears it in its subprocess.
    # Call this stage only via the public lane, as documented in garden-review.md.
    report=read(out/'audit.json')
    checksums=read(out/'checksums.json')
    assert report['key']==token and report['source']==source
    assert re.fullmatch(r'[a-f0-9]{12}',token)
    target=dest/token
    target.mkdir(parents=True,exist_ok=True)
    for tile,sha in checksums.items():
        n=tile+'.bin'
        data=(out/n).read_bytes()
        assert hashlib.sha256(data).hexdigest()==sha
        atomic_write_bytes(target/n,data)
        assert hashlib.sha256((target/n).read_bytes()).hexdigest()==sha
    manifest=dict(key=token,version=1,tile=1000,tiles=sorted(checksums),format='SCG1/gzip',
        attribution=['© OpenStreetMap contributors, ODbL 1.0 https://www.openstreetmap.org/copyright',
        '서울열린데이터광장 OA-21208, 도보 네트워크 및 서울시 가로수',
        '국토지리정보원 연속수치지형도 1:5000 및 정밀도로지도',
        '환경부 세분류 토지피복지도, 기존 수관과의 중복 제외에 WRI & Meta CHM (CC BY 4.0, Maxar) 사용'],
        notes='Derived apartment landscaping. Planting sites, sizes, crown models, paving and former construction yard finishes are inferred.')
    atomic_write_text(dest/'index.json',json.dumps(manifest,ensure_ascii=False,separators=(',',':')))
    atomic_write_text(geo.root/'garden-validation.json',json.dumps(report,ensure_ascii=False,indent=2))
    print('published',len(checksums),token,flush=True)

if __name__=='__main__':
    start=time.time()
    if '--seal' in sys.argv:seal()
    elif '--publish' in sys.argv:publish()
    else:raise SystemExit('Use --seal or --publish')
