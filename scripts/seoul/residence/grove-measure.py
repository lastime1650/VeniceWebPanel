"""Project actual plant meshes and compare their occupied envelopes and clearances.
Runs on archived and new local module samples. No 3D viewer or GPU required.
"""
from pathlib import Path
import json, math, gzip
import numpy as np
from PIL import Image
from shapely import Polygon, Point, STRtree, unary_union, points, buffer, intersects, distance

refs=Path('refs/residence')
out=refs/'city'
def read(file):return json.loads(file.read_text(encoding='utf8'))
def readsample(name):return read(out/f'grove-{name}.json')
def save(fn,data):
    temp=fn.with_suffix('.json.tmp')
    temp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
    temp.replace(fn)
def precision(f):return round(float(f),5)
def mean(arr):return precision(np.mean(arr))
def cv(arr):return precision(np.std(arr)/np.mean(arr))

# Each nominal plant is D=H=1. The area integral estimates alpha-tested leaf
# coverage along six horizontal directions. This is a geometric measurement,
# not a prediction of scene lighting, antialiasing, wind or true leaf counts.
N=96
broad=np.asarray(Image.open('public/textures/plants/leaf-atlas-broad.webp').getchannel('A'))
mask=np.asarray(Image.open('public/plant-models/shrub_04/textures/shrub_04_diff_1k.png').getchannel('A'))
def coverage(geo,angle,texture,threshold,occupied):
    pos=np.array(geo['position']).reshape(-1,3)
    uv=np.array(geo['uv']).reshape(-1,2)
    x,y,z=pos.T
    screen=np.column_stack((x*math.cos(angle)+z*math.sin(angle)+.5,y))*N
    th,tw=texture.shape
    for a,b,c in np.array(geo['faces']).reshape(-1,3):
        p,q,r=screen[a],screen[b],screen[c]
        u,v=q-p,r-p
        det=u[0]*v[1]-v[0]*u[1]
        if abs(det)<1e-6:continue
        i0=max(0,int(min(p[0],q[0],r[0])))
        i1=min(N,int(max(p[0],q[0],r[0]))+1)
        j0=max(0,int(min(p[1],q[1],r[1])))
        j1=min(N,int(max(p[1],q[1],r[1]))+1)
        if i0>=i1 or j0>=j1:continue
        x=np.arange(i0,i1)+.5-p[0]
        y=np.arange(j0,j1)[:,None]+.5-p[1]
        lr=(x*v[1]-y*v[0])/det
        ud=(y*u[0]-x*u[1])/det
        j,i=np.nonzero((lr>=0)&(ud>=0)&(lr+ud<=1))
        if not len(i):continue
        tex=uv[a]+lr[j,i,None]*(uv[b]-uv[a])+ud[j,i,None]*(uv[c]-uv[a])
        tu=(tex[:,0]*(tw-1)).round().astype(int).clip(0,tw-1)
        tv=((1-tex[:,1])*(th-1)).round().astype(int).clip(0,th-1)
        occupied[j+j0,i+i0]|=texture[tv,tu]>threshold*255
def silhouette(s):
    source=s['prior']
    atlas=s['atlas']
    data=[]
    for form in range(3):
        bunch=atlas[f'estate-shrub-branches-{form}']
        leaves=atlas[f'estate-shrub-leaves-{form}']
        measure=[]
        for deg in (0,30,60,90,120,150):
            A=np.zeros((N,N),dtype=bool)
            coverage(bunch,math.radians(deg),broad,.36 if source else .327,A)
            a=A.mean()
            coverage(leaves,math.radians(deg),mask,.43 if source else .399,A)
            measure.append([a,A.mean(),A[:29].mean(),A[29:67].mean(),A[67:].mean()])
        data.append(dict(zip(('far','near','lower','mid','top'),map(mean,zip(*measure)))) |
          dict(farTriangles=len(bunch['faces'])//3,closeTriangles=len(leaves['faces'])//3))
    return data

# Reference outlines sampled every 8 cm from measured court sections. The
# footprint includes the entire radius D/2, even when the actual crown is narrower.
rings=read(refs/'court-soil.json')['rings']
surfaces=read(refs/'court-surfaces.json')
approach=read(refs/'approach-rings.json')
shapes=[Polygon(d['outline']).buffer(0) for d in rings]
roots=[Point(t[:2]) for r in rings for t in r['roots']]
treeIndex=STRtree(roots)
boundIndex=STRtree(shapes)
def ringflat(t):return np.asarray(t).reshape(-1,2)
roads=STRtree([Polygon(ringflat(p[0]),[ringflat(r)for r in p[1:]]).buffer(0)
               for v in approach.values()for p in v['carr'] if p])
buildings=STRtree([Polygon(a[0],a[1:]).buffer(0)for k,i,l,a in surfaces['blocks'] if a])
def nearest(t,p):return t.geometries.take(t.nearest(p))
def support_errors(s):
    # Elevation residual against float32 output, using independent XZ
    # barycentric coordinates at each root. Reject triangles on other faces.
    verts=np.vstack([np.asarray(v['vertices']) for t in s['details'].values()
        for k,v in t['covers'].items() if k.endswith(('lawn','mulch'))])[:,:3].reshape(-1,3,3)
    lo=verts.min(axis=1);hi=verts.max(axis=1)
    output={}
    for label,plants,dy in [('trees',s['trees'],.09),('shrubs',s['beds'],0)]:
        residual=[]
        for p in plants:
            x=p['x'];y=p['y']+dy;z=p['z']
            hits=(lo[:,0]<=x+.0006)&(lo[:,2]<=z+.0006)&(hi[:,0]>=x-.0006)&(hi[:,2]>=z-.0006)
            best=1e3
            for a,b,c in verts[hits]:
                u,v=b-a,c-a;det=u[0]*v[2]-u[2]*v[0]
                if abs(det)<1e-9:continue
                r=((x-a[0])*v[2]-(z-a[2])*v[0])/det
                w=((z-a[2])*u[0]-(x-a[0])*u[2])/det
                if min(r,w,1-r-w)>-.003:
                    off=y-(a[1]+u[1]*r+v[1]*w)
                    if abs(off)<abs(best):best=off
            assert best<1000,(label,x,z)
            residual.append(best)
        output[label]=dict(min=precision(min(residual)),max=precision(max(residual)),
            absolute95=precision(np.percentile(np.abs(residual),95)))
    return output
def probes(s):
    beds=s['beds']
    details=s['details']
    xz=np.array([(t['x'],t['z'])for t in beds])
    rad=np.array([t['d']*.5 for t in beds])
    pts=points(xz)
    # Duplicate centres and centre-to-centre nearest spacing.
    neighbours=STRtree(pts)
    indices,d=neighbours.query_nearest(pts,exclusive=True,all_matches=False,return_distance=True)
    distances=np.zeros(len(pts));distances[indices[0]]=d
    owner=boundIndex.nearest(pts)
    edges=np.array([a.boundary for a in shapes],dtype=object)[owner]
    gap=distance(edges,pts)-rad
    crop=distance(pts,nearest(treeIndex,pts))-rad
    roadGap=distance(pts,nearest(roads,pts))-rad
    buildingGap=distance(pts,nearest(buildings,pts))-rad
    centerOutside=np.count_nonzero(~intersects(pts,np.array(shapes,dtype=object)[owner]))
    cells={}
    for i,(spec,domain) in enumerate(zip(rings,shapes)):
        selected=owner==i
        if not np.any(selected):
            cells[spec['id']]={'count':0};continue
        green=unary_union(buffer(pts[selected],rad[selected],quad_segs=8)).intersection(domain)
        cells[spec['id']]={'count':int(sum(selected)),'nearestCV':cv(distances[selected]),'edge':precision(gap[selected].min()),
            'fraction':precision(green.area/domain.area),'area':precision(domain.area),'coverArea':precision(green.area)}
    # Compare all duplicate coloured terrain samples, including 200 m seams.
    common={};used=set();errors=0;colours={};sedgeCount=0;outsideSedge=0
    for k,t in details.items():
        for layer,r in t['covers'].items():
            if layer.endswith('sedge'):
                positions=points(np.array(r['vertices'])[:,[0,2]])
                outsideSedge+=int(sum(~intersects(positions,nearest(boundIndex,positions))))
                sedgeCount+=len(positions)
            if not layer.endswith(('mulch','lawn')):continue
            for x,y,z,R,G,B in r['vertices']:
                key=(layer,x,z)
                shade=(R,G,B) if r['active'] else (1.,1.,1.)
                colours.setdefault(layer,set()).add(shade)
                if key in common and common[key][0]!=k:
                    used.add(key)
                    if max(abs(a-b)for a,b in zip(common[key][1],(y,*shade)))>.002:errors+=1
                else:common[key]=(k,(y,*shade))
    result={'rows':len(pts),'trees':len(s['trees']),'bounds':len(cells),
      'tufts':sum(t.get('tufts',0)for t in details.values()),'rejected':sum(t.get('rejected',0)for t in details.values()),
      'sedgeVertices':sedgeCount,'sedgeOutside':outsideSedge,'sharedTerrain':len(used),'unequalTerrain':errors,
      'soilColors':{k:len(v)for k,v in colours.items()},'centreOutside':int(centerOutside),
      'duplicates':len(pts)-len(set(map(tuple,xz))),'nearestCV':cv(distances),'distanceMean':mean(distances),
      'minEdge':precision(min(gap)),'outside':int(sum(gap<-.001)),'coping':int(sum(gap<.087-.001)),
      'treeGap':precision(min(crop)),'withinTrunk':int(sum(crop<.23)),
      'roadGap':precision(min(roadGap)),'throughRoad':int(sum(roadGap<-.001)),
      'buildingGap':precision(min(buildingGap)),'throughBuilding':int(sum(buildingGap<-.001)),
      'meanDiameter':mean(rad*2),'meanHeight':mean([t['h']for t in beds]),
      'totalArea':precision(sum(s.area for s in shapes)),'green':precision(sum(t.get('coverArea',0)for t in cells.values()))}
    return {'summary':result,'perBed':cells,'contact':support_errors(s)}

results={}
previous=None
for title in ('prior','updated','guarded'):
    sample=readsample(title)
    q=probes(sample)
    if title!='guarded':q['silhouette']=silhouette(sample)
    anchors=sorted((t['x'],t['z'],t['cw'],t['h'])for t in sample['trees'])
    if previous is None:previous=anchors
    else:assert previous==anchors
    results[title]=q
    print(title,q['summary'],q.get('silhouette'))
save(out/'grove-measure.json',results)
pine=out/'grove-pine.json.gz'
if pine.is_file():
    texture=np.asarray(Image.open('public/plant-models/pine/textures/leaves_2.png').getchannel('A'))
    pines={}
    for lod,geo in json.loads(gzip.decompress(pine.read_bytes())).items():
        pines[lod]={}
        for k in ['previous','current']:
            geo['position']=geo[k]
            values=[]
            for deg in (0,30,60,90,120,150):
                occupied=np.zeros((N,N),dtype=bool)
                coverage(geo,math.radians(deg),texture,.27,occupied)
                values.append(precision(occupied.mean()))
            pines[lod][k]={'directions':values,'average':mean(values)}
    save(out/'grove-pine.json',pines)
    print('pine',pines)
for title in ('updated','guarded'):
    status=results[title]['summary']
    for name in ('duplicates','unequalTerrain','outside','coping','sedgeOutside',
                 'centreOutside','withinTrunk','throughRoad','throughBuilding'):
        assert status[name]==0, (title,name,status[name])
