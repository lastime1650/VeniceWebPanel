"""Check the skyline at Imun-ro 35-gil and release the measured blocks of complex 1 and 2.
Run from project root using the same project environment as reconcile-estates.py.
"""
import json, math, sys, hashlib, re
from pathlib import Path
import numpy as np
import shapely as sh
from shapely import Polygon, Point, LineString
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review']
from bld_tiles import items, generated

base=Path('refs/residence')
site='이문아이파크자이'
key='-5_-11'
def read(path):return json.loads(Path(path).read_text('utf8'))
def rows(path):return (json.loads(l) for l in Path(path).open(encoding='utf8'))
def point(lat,lon):return np.array([(lon-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-lat)*110574])
def vec(p):return np.round(np.array(p).reshape(-1),2).tolist()
def geo(r):return Polygon(np.array(r['r'][0]).reshape(-1,2))
def digest(p):return hashlib.sha1(Path(p).read_bytes()).hexdigest()[:8]
inputs=['public/seoul-bld/-5_-11.bin','data/seoul/rapid/ngii/-5_-11.ndjson',
  'data/seoul/rapid/vw/-5_-11.ndjson','refs/rapid/register/1123011000.ndjson','data/seoul/region/osm-tiles/-2_-3.ndjson']
sources={'HDC':'https://www.i-park.com/project/view?seq=4376',
  'apartmentListing':'https://aptsonpoom.com/danji/A10020344',
  'NGIIStoreys':'https://apt.zaritalk.com/complex/이문동-이문아이파크자이-21836',
  'retail':'https://realty.chosun.com/site/data/html_dir/2026/07/09/2026070902898.html',
  'officetel':'2024-02-15 Dongdaemun-gu housing redevelopment office 1699 / IM594 25 floors, 594 units',
  'site':'https://www.openstreetmap.org/relation/15073106'}
# HDC gives the project location and 41-storey maximum. Both published rosters give the same
# 18 heights *in floors*. One roster explicitly cites NGII. They are not independent measurements.
storeys={i+101:v for i,v in enumerate([39,41,40,38,38,38,38,38])}
storeys.update({i+201:v for i,v in enumerate([35,35,35,34,29,29,29,33,36,34])})
assert max(storeys.values())==41
reports=[read(base/m) for m in ['reconcile-buildings.json','expansion-corrections.json']]
previous=reports[0]['tiles'][key]
indices=sorted(r['index']for r in reports[1]['buildings']if r['key']==key)
first=previous['before']+len(previous['add'])
assert indices==list(range(first,first+8))
before=first+len(indices)
assert digest(inputs[0])==previous['digest']=='7375760b' and before==4605
prior={(r['key'],r['index'])for rec in [*reports,read('refs/street-review/bld-estates.json'),read('refs/street-review/bld-retired.json')]for r in rec['removed']}
report=dict(site=site,before=before,key=key,digest=digest(inputs[0]),sources=sources,buildings=[],removed=[],retained=[],
  sha256={p:hashlib.sha256(Path(p).read_bytes()).hexdigest()for p in inputs},
  sourceNote='Published storeys, not metre heights. Approximate roof at 2.95 m/storey including the lower street side podium. No registered metre height was present locally. HDC lists 41 floors as the project maximum. The physically separate third complex is excluded.')
osmRows=list(rows(inputs[4]))
rel=next(r for r in osmRows if r.get('type')=='relation' and r['id']==15073106)
assert rel['tags']['name']==site
parts={m['ref']:LineString([point(**q)for q in m['geometry']])for m in rel['members']if m.get('geometry')}
assert set(parts)=={791587149,1126233947,1126233945}
shell,=sh.get_parts(sh.polygonize(list(parts.values())))
assert shell.is_valid and 128875<shell.area<128880
new={};roads=[]
for r in osmRows:
 if r.get('type')!='way' or not r.get('geometry'):continue
 t=r.get('tags',{})
 if t.get('highway') in ('residential','secondary','primary','unclassified','tertiary','service'):
  roads.append((r['id'],LineString([point(**m)for m in r['geometry']])))
 if t.get('building')!='apartments' or not re.fullmatch(r'[12]\d\d동',t.get('name')or''):continue
 p=Polygon([point(**m)for m in r['geometry']])
 if not p.within(shell):continue
 d=int(t['name'][:-1])
 assert d not in new and p.is_valid
 new[d]=(p,r['id'],t)
assert new.keys()==storeys.keys()
ngii=[(r,geo(r))for r in rows(inputs[1])if r.get('bj')=='1123011000' and geo(r).distance(shell)<8]
cadastral=[(geo(g),g)for g in rows(inputs[2])if (g.get('pnu')or'').startswith('1123011000')]
tree=sh.STRtree([p for p,g in cadastral]);ngtree=sh.STRtree([p for g,p in ngii])
titles={}
for t in rows(inputs[3]):
 assert site not in (t.get('bldNm')or'').replace(' ','')
 titles.setdefault('11230110001'+t['bun']+t['ji'],[]).append(t)

# OSM separates 107 and 108 from their large podiums. 205 spans the incomplete
# north edge in the local source. At 207, OSM cuts into a retained religious building.
# Keep the NGII outline here, including the gap to that building.
selected={}
selection={107:'107 and officetel share a surveyed base. Use the distinct tower shape.',
  108:'OSM separates the tower from a larger layer=1 structure.',
  205:'Incomplete NGII northern section. Retain the matching outline of the full named OSM way.'}
for d,(p,way,t) in sorted(new.items()):
 overlap,r,q=max([(q.intersection(p).area/p.area,r,q)for r,q in ngii if r.get('an')==t['name']],key=lambda v:v[0])
 assert overlap>.43 and r['k']=='BDK007' and q.is_valid
 fl=storeys[d]
 if fl!=r['fl']:assert (d,r['fl']) in [(107,25),(205,20),(208,31)]
 source=p if d in selection else q
 pts=np.round(np.array(source.exterior.coords)[:-1]*20)/20
 geom=Polygon(pts)
 assert geom.within(shell) and geom.is_valid and geom.area>480 and not source.interiors
 assert abs(geom.area/source.area-1)<.005
 if d==207:
  kept=next(b for a,b in ngii if a['id']=='B0010000000RO0QO5')
  assert p.intersection(kept).area>46 and kept.distance(geom)>4
 spacing,wayNear=min((geom.distance(k),i)for i,k in roads)
 assert spacing>4.5
 selected[d]=geom
 report['buildings'].append(dict(site=site,key=key,dong=d,index=before+len(selected)-1,pts=vec(pts),height=round(2.95*fl,2),
   floors=fl,flags=1|64|256|8192,inferredHeight=True,registerHeight=None,footprintArea=round(geom.area,2),
   outline='OSM' if d in selection else 'NGII',inferredOutline=d in selection,reason=selection.get(d,'Surveyed NGII building outline'),
   sourceWay=way,osmName=t['name'],ngiiId=r['id'],ngiiAlias=r['an'],ngiiLevel=r['fl'],ngiiOverlap=round(overlap,4),
   nearestRoad=wayNear,roadAxisDistance=round(spacing,3),location=np.round(geom.centroid.coords[0],2).tolist()))
spacing,i,j=min((p.distance(q),i,j)for i,p in selected.items()for j,q in selected.items()if i<j)
assert spacing>6
report['minSeparation']=[round(spacing,3),i,j]
# The tower and the low facade must not create two copies of the same wall.
# Keep only the main contiguous, observed street return of each podium.
annexes=[
 (1455917351,'IM594',5,25,75.0,'Officetel. Named OSM footprint over the NGII mixed 25-floor block.'),
 (1455917373,'1단지 상가',4,3,12.45,'Commercial frontage outside 107. Published shops and clinics to floor 3.'),
 (1455917356,'커뮤니티센터',14,1,4.2,'Named amenity building around 106. Upper return and one exposed level inferred.'),
 (1455917350,'108동 기단',14,1,4.2,'Layer 1 annexe around 108. Height inferred.'),
 (1480713043,'2단지 근린생활시설',4,1,6.2,'An exposed single level observed in frames 121 (060/104) and 122 (000/329). Top inferred from camera rays and DEM. East end descends along the street.')]
plates={}
towerUnion=sh.union_all([sh.set_precision(p,.05) for p in selected.values()])
for way,label,kind,levels,H,role in annexes:
 row=next(r for r in osmRows if r.get('type')=='way' and r['id']==way)
 p=Polygon([point(**q)for q in row['geometry']])
 assert p.intersection(shell).area/p.area>.95 and p.is_valid
 diff=sh.difference(sh.set_precision(p,.05),towerUnion)
 q=max(sh.get_parts(diff),key=lambda r:r.area).simplify(.081,preserve_topology=True)
 # At two joins the closest 5 cm vertex lands on the inside of the tower.
 # Move only the facing podium corner one grid step away. Tower vertices are fixed.
 pts=np.round(np.array(q.exterior.coords)[:-1],2)
 for x,z,delta in [(-4663.,-10476.60,-.05),(-4645.55,-10512.40,.05)]:
  pts[(pts[:,0]==x)&(pts[:,1]==z),1]+=delta
 q=Polygon(pts)
 assert not q.interiors and q.is_valid and q.area>650 and q.minimum_clearance>.19
 assert all(q.intersection(r).area<.0001 for r in [*selected.values(),*plates.values()])
 linked=[(r['id'],r['fl'],round(g.intersection(p).area,2))for r,g in ngii if g.area>100 and g.intersects(p)]
 assert linked
 if label=='IM594':assert any(f==25 and a>2350 for _,f,a in linked)
 plates[way]=q
 report['buildings'].append(dict(site=site+' '+label,key=key,dong=0,index=before+len(report['buildings']),
   pts=vec(np.array(q.exterior.coords)[:-1]),height=H,floors=levels,kind=kind,flags=1|64|256|8192,
   inferredHeight=True,registerHeight=None,footprintArea=round(q.area,2),outline='OSM separate annexe',inferredOutline=True,
   reason=role,sourceWay=way,osmName=row['tags'].get('name'),osmArea=round(p.area,3),sourceOverlap=linked,
   nearestRoad=min(roads,key=lambda a:a[1].distance(q))[0],roadAxisDistance=round(min(z.distance(q)for i,z in roads),3),
   location=np.round(q.centroid.coords[0],2).tolist()))

# Additional edges are individually matched against current views, not clipped to a wider parcel.
# Row: GIS parcel suffix, street or park ways, (point,pan) pairs, observed land use.
edgeReview={
 3534:('01630019',[],[(147,'239'),(148,'284')],'Parking and trees beside the open lane. This house would fill the view between the 147 camera and the new edge garden.'),
 3535:('01630053',[],[(147,'239'),(148,'284')],'The open parking strip runs west towards an unobstructed turn. The higher brick row across the street is retained.'),
 3541:('01630059',[],[(147,'284'),(146,'194')],'The southern view reaches the bend between the fence and the surviving houses. No second row in front of the connecting lane.'),
 3542:('01630060',[],[(147,'284'),(146,'194')],'The lane turns at the southern end. The west side is an open apartment garden with low fencing.'),
 3543:('01630061',[],[(146,'194'),(147,'284')],'No two-storey house across the unobstructed road axis and planted western edge. Actual eastern brick homes remain.'),
 3544:('01630062',[],[(146,'194')],'New sidewalk at the hedge runs alongside the lane. The east brick home #2633 is a separate, retained row.'),
 3545:('01630063',[],[(146,'194')],'This building would obscure the garden and road directly south of the camera and most of the view along the street.'),
 3546:('01630064',[],[(146,'194'),(146,'329')],'The camera lies inside the old house. Both directions look out along a continuous open route.'),
 # Three former road-lot houses lie entirely outside the residential relation.
 3555:('01630074',[],[(145,'149'),(145,'194'),(146,'329')],'No 1992 three-storey house between the old elevated red-roof row and new apartment fence. The HD lane traverses 29 square metres of its former outline.'),
 3556:('01630075',[],[(145,'149'),(145,'194'),(146,'329')],'Between the curved wall and pedestrian paving the former two-storey house would span the open lane. The surviving red-roofed houses are farther east.'),
 3632:('01630193',[],[(145,'149'),(145,'194'),(146,'329')],'The same lane continues behind 3556 and reaches 3555, clear of a former two-storey house in both directions. No change to the elevated houses east of the wall.'),
 3557:('01630076',[379777300],[(145,'149'),(145,'194')],'Current crescent lane, footway and guard wall. The red homes remain on the elevated side behind the retaining wall.'),
 3619:('01630164',[],[(146,'329'),(145,'149')],'The curved lane and apartment sidewalk are visible between the high walled house and the new buildings in both directions.'),
 3620:('01630165',[],[(146,'329')],'At the north bend the sidewalk, fence and road are visible up to the remaining red houses. No independent house on the path.'),
 3646:('01630233',[],[(147,'104'),(148,'284')],'Open gravel carriageway at the camera, independent HD overlap. The brick homes and boundary wall on the north side remain.'),
 3650:('01630239',[],[(148,'239'),(147,'104')],'Graded lane with cars and curb under the old one-floor shape. Temporary machine and material piles excluded.'),
 3651:('01630240',[],[(148,'239'),(147,'104')],'The crossing of the HD road outline is visible as an open stretch of gravel, not a detached house.'),
 4297:('02920015',[1582801227],[(149,'000'),(149,'060')],'Current paved two-way access toward the KCC building and planting. The former one-storey row nearly contains the camera.'),
 4328:('02920065',[1455917354,1455917355,1582801227],[(149,'194'),(149,'149')],'The camera is on the road at the footpath intersection. No former house remains on the pedestrian crossing.'),
 4329:('02920066',[1582801227],[(149,'194')],'The visible hedge, stairs and sidewalk toward the shopping frontage contradict a three-storey house.'),
 4330:('02920067',[1582801227],[(149,'060')],'The uphill passage and narrow planted edge beside the new tower are exposed through the old outline.'),
 4119:('02580024',[1455917364,1480713056],[(120,'000'),(120,'060'),(121,'329'),(1,'104')],'The three-storey block has given way to a fenced lot and crossing. Northern church beyond the fence is a distinct, retained building.'),
 4120:('02580025',[1473489435,1480713056,1480713057],[(120,'000'),(120,'060'),(120,'104'),(121,'284')],'The present crossing and eastbound lanes traverse the former shop. Both sides of the street and the middle of the junction are clear.'),

 4290:('02920003',[1582801213,1582801242],[(140,'060')],'The west transport frontage is open across the intersecting walks, looking past the sign pole to the high retained property.'),
 4301:('02920022',[1582801213],[(140,'104'),(140,'149'),(141,'329')],'Paved walkway in front of the new shops, no free-standing small building.'),
 4302:('02920025',[414845719,1582801213,1582801224],[(140,'060'),(140,'104'),(140,'149'),(141,'329')],'The former three-storey shop would block the camera and the intersection between the new retail wing and the existing west side.'),
 4370:('02920170',[414845719],[(140,'149'),(141,'329')],'Directly on the newly visible through lanes and approaching vehicles.'),
 4371:('02920170',[414845719],[(140,'104'),(140,'149'),(141,'329')],'On the turning lanes and pedestrian edge. The open street leads straight past the shops.'),
 4372:('02920170',[414845718,414845719],[(140,'149'),(141,'329')],'The current junction is open with crossing vehicle paths, no standing annex.'),
 4373:('02920170',[414845719,1582801224],[(140,'149'),(141,'329')],'Near the camera, looking along open pavement and a clear line to the curb. No structure at the west end of this cluster.'),
 4382:('02920188',[414845719],[(140,'149'),(141,'000')],'The old single-floor commercial shape is under the line of the present street. The roadside storefronts are separate.'),
 4383:('02920190',[414845719],[(140,'149'),(141,'000')],'No detached outbuilding in the continuous through lanes.'),
 4384:('02920190',[379777343,414845719],[(140,'149'),(141,'000')],'This row formerly blocked the present main and side approach. The photo looks past it to the southern crossing.'),
 4399:('02930017',[414845719],[(140,'149'),(141,'000')],'Open lane and line of sight southeast down the street conflict with the old four-floor building.'),
 4400:('02930023',[379777370,414845719,1582801213],[(140,'149'),(141,'060')],'The present road and service corner run through the registered outline over 25 m. No four-storey block across the carriageway.'),
 4397:('02930004',[1582801213,1582801226],[(141,'104'),(140,'149')],'The former health facility is a distinct public-use record. Two paths cross the old polygon. The 141 photo shows trees, footway and open road at the predicted 3-storey position. The taller retail wing and current clinic premises across the road remain.'),
 4398:('02930006',[414845719,1582801213],[(141,'104'),(140,'149')],'Crossing and landscaped walkway are clear in front of the shops. The first-storey block is missing.'),
 4401:('02940002',[1582801213],[(141,'104')],'Continuous open route from the corner to the eastern shop wing without a detached three-storey dwelling.'),
 4501:('03630018',[1582801213],[(141,'104')],'The line of the walk is visible between the present edge of the site and the roadway.'),
 4502:('03630018',[1455917360],[(141,'104')],'No two-floor block across the access at the same old parcel as 4501. The current service link runs through it.'),
 4305:('02920036',[1455917364],[(120,'060'),(121,'000'),(121,'329')],'At the north branch, part of the parking lot, the embankment and ascent are exposed below the high church wall. No foreground house at the former shape.'),
 4130:('02580045',[1480713044],[(120,'000'),(121,'329')],'A white ribbed high-rise and the open cleared work lot are visible from two perpendicular streets at the old 3-floor house position.'),
 4128:('02580037',[],[(120,'000'),(121,'000')],'Between the existing church flank and the ribbed apartment wall the work lot is visible with no old row house. Both the adjoining building and the apartment remain.'),
 4308:('02920042',[],[(121,'104'),(122,'329')],'The former small ancillary shape lies between the two carriageways. The 2026-09 poles and open fenced verge are visible from both directions, with no standing shed.'),
 4312:('02920046',[1582801227],[(120,'104'),(121,'239')],'Paving between the new residential podium and car lanes occupies the line of the two-storey building. Current OSM footpath crosses this position.'),
}
cameraMap={i:r for r in read('refs/roadview/residence/captures.json').values() for i in r['points']}
ways={}
for r in osmRows:
 if r.get('type')!='way' or not r.get('geometry') or r['id'] not in {w for v in edgeReview.values() for w in v[1]}:continue
 pts=[point(**a) for a in r['geometry']]
 ways[r['id']]=Polygon(pts) if np.array_equal(pts[0],pts[-1]) else LineString(pts)
import runpy
sightline=runpy.run_path(str(Path(__file__).with_name('reconcile-imun-edges.py')))['sightline']
def checkEdge(j,p,g,h,y,kind,fl,sim,regs,matches,cover):
 suffix,streets,shots,reason=edgeReview[j]
 if j==4397:assert y==2005 and fl==3 and not matches and cover>.999 and len(streets)==2
 assert g['pnu']=='11230110001'+suffix and not regs and sim>.98 and y<=2007 and fl<=4
 assert kind in (0,2,3,4)
 assert all(k in ('BDK005','BDK008') and fraction<.47 for fraction,k,_ in matches)
 hits={}
 for way in streets:
  cross=p.intersection(ways[way])
  assert not cross.is_empty
  hits[way]=dict(length=round(cross.length,3),area=round(cross.area,3))
 hdCheck=None
 if j in (3555,3556,3632):assert cover==0 and y in (1991,1992) and fl in (2,3) and not matches and sim>.997
 if j in (3546,3555,3556,3557,3619,3620,3632,3646,3650,3651):
  from spatial import terrain,near_files
  areas=[]
  for tile in near_files(*p.centroid.coords[0],100):
   tr,cl=terrain(tile)
   areas.extend([p.intersection(tr.geometries[x]) for x in tr.query(p)if cl[x]==0])
  hdCheck=round(sh.union_all(areas).area,4)
  assert hdCheck>{3546:.14,3555:29.4,3556:35.4,3632:25.3,3557:42.,3619:2.9,3620:0.,3646:19.,3650:10.,3651:10.9}[j]
 assert hits or cover>.6 or (hdCheck and len(shots)>=2)
 views=[sightline(p,h,n,pan)for n,pan in shots]
 assert all(a and a["date"]>="2025-10-01" for a in views),(j,views)
 assert len(views)>=1 and max(a['rangeX'][1]-a['rangeX'][0] for a in views)>6
 if j==3546:assert all(a['insideOldShape']for a in views)
 return dict(ways=hits,hdIntersection=hdCheck,views=views,note=reason)

report['updated']=[]
for _,j,n,kind,fl,h,y,p,pts in items(key):
 if j in (1263,1269):
  nm='천장산로6길 적벽돌 공동주택' if j==1263 else '천장산로6길 석재 주택'
  rec=next(r for r in rows(inputs[1])if geo(r).intersection(p).area/p.area>.98)
  assert (j,rec['k'],rec['id']) in [(1263,'BDK001','B0010000000RMMS03'),(1269,'BDK002','B0010000000RMMMKH')]
  report['updated'].append(dict(site=nm,key=key,dong=0,index=j,pts=vec(pts),year=int(y),kind=int(kind),
    floors=int(fl),height=h,ngiiId=rec['id'],ngiiLevel=rec['fl'],facadesOnly=True))
 shopConflict=plates[1455917373].intersection(p).area
 if not p.intersects(shell) and shopConflict<.01 and j not in (3555,3556,3632):continue
 assert (key,j)not in prior
 sim,g=max([(p.intersection(cadastral[i][0]).area/p.area,cadastral[i][1])for i in tree.query(p)],key=lambda a:a[0],default=(0,{}))
 matches=sorted([(p.intersection(ngii[i][1]).area/p.area,ngii[i][0]['k'],ngii[i][0]['id'])for i in ngtree.query(p)if ngii[i][1].intersects(p)],reverse=True)
 overlaps={str(d):round(q.intersection(p).area,3)for d,q in selected.items()if q.intersects(p)}
 regs=titles.get(g.get('pnu'),[])
 cover=p.intersection(shell).area/p.area
 current=any(a>.05 and b not in ('BDK007','BDK005','BDK008') or a>.46 and b in ('BDK005','BDK008') for a,b,_ in matches)
 eligible=(kind in (0,2,3,4) and fl<=5 and y<=2005 and sim>.988 and not regs and not current and j!=4397)
 if overlaps and cover<.999:
  assert j in (3639,3642,4129) and cover>.78 and kind==3 and y<=1993 and sim>.995
 if shopConflict>.01:
  if not eligible or cover<.999:assert j in (4294,4295,4303,4334) and not regs and not current and y<=1990 and sim>.98 and fl<=3,(j,sim,fl,shopConflict)
  overlaps['1단지 상가']=round(shopConflict,3)
  eligible=True
 evidence=checkEdge(j,p,g,h,y,kind,fl,sim,regs,matches,cover) if j in edgeReview else None
 if not evidence and (not eligible or cover<.999 and not overlaps):
  assert not overlaps,(j,n,overlaps)
  report['retained'].append(dict(key=key,index=j,kind=int(kind),name=n,hasTitle=bool(regs),currentNGII=current,
    sourceCover=round(cover,4),gisOverlap=round(sim,4),year=int(y),pts=vec(pts)))
  continue
 report['removed'].append(dict(site=site,key=key,index=j,name=n,pnu=g['pnu'],gisId=g['id'],landUse=g.get('use'),levels=int(fl),
   year=int(y),kind=int(kind),pts=vec(pts),fractionInside=round(cover,5),edge=round(shell.boundary.distance(p),3),
   gisOverlap=round(sim,5),overlap=overlaps,ngii=[[round(v,4),typ,rid]for v,typ,rid in matches],
   reason='Old GIS parcel with no active register or current primary building. '+('Intersects verified shopping frontage.' if shopConflict>.01 else 'Intersects verified tower.' if overlaps else 'Inside rebuilt OSM relation 15073106.')))
 if evidence:report['removed'][-1].update(edgeViews=evidence,reason=evidence['note'])
assert {r['index'] for r in report['removed']if r.get('edgeViews')}==edgeReview.keys()
assert next(r for r in report['removed']if r['index']==4397)['name']=='동대문구민건강증진센터'
assert {1872,1888,3337,3680}.issubset({r['index'] for r in report['retained']})
print('Imun',len(selected),'towers, hidden',len(report['removed']),'retained',len(report['retained']),'gap',report['minSeparation'])
assert len(report['updated'])==2
# The 2026 religious building west of the apartment site is not the 1972 building on Imun-ro.
# Its zero-lot register has dimensions but no surveyed outline. Fit the NW/NE bearings observed
# at 142/143/144; constrain the hidden return by the register area and side observations.
church=next(r for r in rows(inputs[3])if str(r['mgmBldrgstPk'])=='1000000000000007374741')
assert church['bldNm']=='이문동교회' and church['useAprDay']=='20260520'
assert (church['heit'],church['grndFlrCnt'],church['archArea'],church['mainPurpsCdNm'])==(28.4,7,454.79,'종교시설')
assert (church['platGbCd'],church['bun'],church['ji'])==('2','0000','0000')
obs={0:[(142,'239',788),(143,'194',1027),(144,'149',1070),(109,'104',737)],
     1:[(142,'239',564),(143,'194',604),(144,'149',568)]}
uv=[[0,0],[14.65,0],[14.65,13.4],[17.9,13.4],[17.9,27.85],[0,27.85]]
xy=np.round((np.array(uv)@np.array([[.98,.2],[-.2,.98]])+[-4941.15,-10771.15])*20)/20
outline=Polygon(xy)
assert outline.is_valid and abs(outline.area-church['archArea'])<.4 and outline.exterior.is_ccw
assert not any(outline.intersects(p) for p in [*selected.values(),*plates.values()])
sampleHits=[]
for j,frame in obs.items():
 for n,pan,observed in frame:
  cam=cameraMap[n]
  img=next(r for r in cam['shots']if r['file']=='pan-'+pan+'.jpg')
  assert cam['photodate']>='2026-05-20' and img['tilt']==0
  q=xy[j]-point(cam['lat'],cam['lon'])
  az=math.radians(img['pan'])
  u=q@[math.cos(az),math.sin(az)]
  v=q@[math.sin(az),-math.cos(az)]
  x=700+430*u/(v*math.tan(math.radians(img['fov'])*.5))
  assert v>8 and abs(x-observed)<34,(n,x,observed)
  sampleHits.append(dict(vertex=j,point=n,pan=pan,pano=cam['id'],date=cam['photodate'],sourceX=observed,projectedX=round(x,2),residual=round(x-observed,2)))
assert before+len(report['buildings'])==4628
report['buildings'].append(dict(site=church['bldNm'],key=key,dong=0,index=4628,pts=vec(xy),year=2026,kind=8,flags=1|8|256|8192,
  height=church['heit'],floors=church['grndFlrCnt'],registerHeight=church['heit'],inferredHeight=False,registerPk=str(church['mgmBldrgstPk']),
  checkedDate=church['useAprDay'],permitDate=church['pmsDay'],footprintArea=round(outline.area,2),registerArea=church['archArea'],
  outline='Fitted street references and registered area',inferredOutline=True,cornerChecks=sampleHits,
  reason='Same church name observed at 25, 110, 143 and 144. Corner bearings constrain north facade. Return at east stair and rear limits are inferred. Public register metre height is assigned to the body. Projecting stair housing, canopy and external stairs inferred from 109,110,142,143.',
  location=np.round(outline.centroid.coords[0],2).tolist()))

(base/'reconcile-imun.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
attrs=[[r['index'],r['site'],r['kind'],r['flags']]for r in report['buildings']if not r['dong']]
data={key:dict(digest=report['digest'],before=before,attrs=attrs,walls=[[r['index'],r['site']]for r in report['updated']],add=[[r['dong'],r['floors'],r['height'],r['pts']]for r in report['buildings']],hide=[r['index']for r in report['removed']])}
code="""// Generated by reconcile-imun.py. NGII and OSM buildings plus a church fitted to street imagery. Per-building height flags.
import type { Correction } from './naruteoBuildingFix';
export const imunData: Record<string,Correction & {before:number;attrs:[number,string,number,number][];walls:[number,string][]}> = """
code+=json.dumps(data,separators=(',',':')).replace('],[','],\n[')+';\n'
generated('resolvedEstatesImunData.ts',code)
