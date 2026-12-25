"""Adjudicate Adelfore (Yeongdeungpo) and Royal Palace (Gwanak) from
local survey rings, OSM household counts, the building register and roads.
Never transfers a lower retail podium footprint into the residential tower.
"""
import runpy
helpers=runpy.run_path("scripts/seoul/residence/locator-geometry.py")
globals().update({k:v for k,v in helpers.items() if not k.startswith('_')})
scan=read(out/'locator-scan.json');titles=scan['records']
matches=read(out/'locator-match.json')
candidates=matches['candidates'];survey=matches['ngii']
ar=[t for t in titles if t['parcel']=='1156013300111270000']
rr=next(t for t in titles if t['parcel']=='1162010100116920017')
assert len(ar)==13 and set(int(t['number'])for t in ar)==set(range(101,114))
AIDs=candidates[ar[0]['pk']]['streetSurvey']
assert all(t['code']=='3118014' and t['street']==['신길로',29,0]and t['approved']=='20200728'and candidates[t['pk']]['streetSurvey']==AIDs for t in ar)
zoneID=617900995;site=ar[0]['site']
assert scan['osm']['w'+str(zoneID)]['source']=='-5_0'
ways=fromosm('-5_0',[zoneID,*range(1447932916,1447932929)])
zone=ways[zoneID][0]
assert bounds(ways[zoneID][1]['name'])==bounds(site) and ways[zoneID][1]['landuse']=='residential'
keys=['-19_0','-19_1'];neighbourhood=zone.buffer(7)
sbl={(v['key'],v['index']):(p,v)for k in keys for p,v in raw(k) if p.intersects(neighbourhood)}
def localRows(kind):
 return {x['id']:(geom(x['r'][0]),x) for k in keys for x in map(json.loads,(rapid/(kind+'/'+k+'.ndjson')).open('rb')) if x.get('r')and geom(x['r'][0]).intersects(neighbourhood)}
ngii=localRows('ngii');gis=localRows('vw')
register=list(map(json.loads,Path('refs/rapid/register/1156013300.ndjson').open('rb')))
byParcel=defaultdict(list)
for m in register:byParcel[pnu('1156013300',m)].append(m)
assert len(byParcel[ar[0]['parcel']])==23
assert len([t for t in byParcel[ar[0]['parcel']]if t['grndFlrCnt']>10])==13
assert len(AIDs)==14 and len(sbl)==30
published=read(Path('public/seoul-bld/index.json'))['tiles']
assert published['-19_0']==[2877,174696,'b8f27c1f'] and published['-19_1']==[2821,174616,'4d4b01f0']
def tagsAgree(t,tags):
 return (tags['building']=='apartments' and tags.get('start_date')==t['approved'][:4]
    and int(tags['building:flats'])==t['hh'] and int(tags['building:levels'])==t['floors']
    and abs(float(tags['height'])-t['height'])<=.51)
def quantize(ring):
 p=np.round(np.asarray(ring).reshape(-1,2)*20)/20
 if np.all(p[0]==p[-1]):p=p[:-1]
 assert len(set(map(tuple,p)))==len(p)
 if not sh.Polygon(p).exterior.is_ccw:p=p[::-1]
 return p
added=[];polygons={}
for w in range(1447932916,1447932929):
 p,tags=ways[w]
 # OSM is often only one elevated part. Require a single, non-competing
 # address-bearing construction ring. Geometry always comes from NGII.
 association=[u for u in AIDs if p.intersection(ngii[u][0]).area>.05]
 assert len(association)==1 and zone.contains(p)
 u=association[0];q,v=ngii[u];g=survey[u]
 assert v['k']=='BDK007' and v['an']=='E편한세상보라매2차신축공사' and v['fl']==1
 assert zone.contains(q) and g['address']==['3118014',29,0] and g['bj']=='1156013300'
 assert len(v['r'])==1 and metric(p,q)[0]>.70
 choices=[t for t in ar if tagsAgree(t,tags)]
 assert len(choices) in (1,2)
 if len(choices)>1:assert {int(t['number'])for t in choices}=={103,104}
 picked=[t for t in choices if abs(q.area/t['area']-1)<.05]
 if not picked:
  # 105 has a mixed retail base. Do not build the unlocated extra area.
  assert len(choices)==1 and str(choices[0]['number'])=='105' and '근린생활시설'in choices[0]['use']
  assert metric(p,q)[0]>.95 and abs(q.area-702.43)<.05 and tags['building:flats']=='72'
  picked=choices
 assert len(picked)==1
 t=picked[0];num=int(t['number'])
 pts=quantize(v['r'][0]);shape=sh.Polygon(pts)
 assert shape.is_valid and min(metric(q,shape))>.995 and not hd(shape)
 k=g['tile'];assert k in keys
 assert np.all(np.floor(pts.mean(axis=0)/1000)==np.array(list(map(int,k.split('_')))))
 assert num not in polygons;polygons[num]=shape
 added.append(dict(pk=t['pk'],number=num,key=k,pts=pts.ravel().tolist(),survey=u,surveyArea=round(q.area,3),quantizedArea=round(shape.area,3),
  center=np.round(shape.centroid.coords[0],3).tolist(),address=g['address'],surveyName=v['an'],surveyFloors=v['fl'],
  height=t['height'],levels=t['floors'],households=t['hh'],titleArea=t['area'],osm='w'+str(w),osmCoverage=metric(p,q),
  osmTags=tags,osmCenter=np.round(p.centroid.coords[0],3).tolist(),osmArea=round(p.area,2),
  otherCandidates=[dict(pk=x['pk'],number=x['number'],area=x['area'],areaDelta=round(abs(q.area/x['area']-1),4))for x in choices if x!=t],hd={}))
assert len(polygons)==len(set(q['survey']for q in added))==13
minimum=min(p.distance(q)for n,p in polygons.items()for m,q in polygons.items()if n<m)
assert minimum>3
before={k:published[k][0]for k in keys};cursor=before.copy()
added.sort(key=lambda q:q['number'])
for row in added:
 k=row['key'];row['index']=cursor[k];cursor[k]+=1
assert cursor=={'-19_0':2889,'-19_1':2822}
# The old GIS also retains a live adjacent title for 919-2. Neither
# that lot nor the two neighbouring churches can be suppressed.
assert len(byParcel['1156013300109190002'])==2
assert sbl[('-19_0',1890)][1]['name']=='대한예수교장로회주님의교회'
retired=[];preserved=[]
for (k,i),(p,v) in sorted(sbl.items()):
 overlaps=[dict(dong=n,sqm=round(p.intersection(q).area,3))for n,q in polygons.items()if p.intersection(q).area>.01]
 old=[(y,b)for y,b in gis.values()if min(metric(p,y))>.99]
 inside=p.intersection(zone).area/p.area
 if len(old)!=1 or inside<.5 or v['name'] or v['year']>=2000:
  assert not overlaps,(i,overlaps)
  preserved.append(v);continue
 y,b=old[0];parcel=b['pnu'];mask=hd(p)
 if byParcel[parcel] or parcel[:10]!='1156013300':
  assert not overlaps
  preserved.append(v);continue
 current=[(g,t) for g,t in ngii.values()if p.intersection(g).area>.05]
 oldGuard=parcel[10:] in ('109120008','109120020','109120021','109120086','109130007','109170047','109180063','109220007','109230006','109290001')
 assert oldGuard and not any(min(metric(p,q))>.4 for q,w in current)
 # Keep an undated mark if present-day map features or imagery do not
 # sufficiently distinguish it from an entrance, vent or accessory building.
 direct=bool(overlaps)
 pavement=sum(mask.values())/p.area
 dated=(str(b.get('ymd')or'')[:4] in ('1968','1974','1988','1993'))
 entirelyInside=inside>.999 and p.distance(zone.boundary)>.9
 accepted=direct or (pavement>.20 and inside>.50) or (dated and entirelyInside and not current)
 if not accepted:
  preserved.append(v);continue
 reason='옛 지번 대장이 소멸하고 GIS 원도형과 양방향 99% 이상 일치한다. 현 수치지도에 동일 외곽이 없고 '
 reason+=('같은 주소의 현행 주동에 겹친다.' if direct else '정밀도로지도 차도·보도와 20% 이상 겹친다.' if pavement>.20 else '1968년 준공 외곽이 신축 단지 내부에 남아 있다.')
 retired.append(dict(source=v,oldPNU=parcel,oldGis=b['id'],date=b['ymd'],gisMatch=metric(p,y),zoneShare=round(inside,5),road=mask,currentOverlap=overlaps,
   currentSurvey=[w['id']for g,w in current],reason=reason))
assert {2854,2872}.issubset(q['source']['index']for q in retired)
assert {1890,1941,2864}.issubset(q['index']for q in preserved)
minimumOld=min(geom(v['pts']).distance(q)for v in preserved for q in polygons.values())
assert minimumOld>0 and len(preserved)+len(retired)==30
# Royal Palace: a single registered mixed-use property, not a new shape.
uid='B0010000000RFNXUW'
assert candidates[rr['pk']]['streetSurvey']==[uid] and survey[uid]['address']==['2000003',1987,0]
assert rr['street']==['남부순환로',1987,0]and rr['code']=='2000003'and rr['approved']=='20200220'
p,v=next((p,x)for p,x in raw('-13_2')if x['index']==1411)
q,b=next((geom(s['r'][0]),s)for s in map(json.loads,(rapid/'ngii/-13_2.ndjson').open('rb'))if s['id']==uid)
osm,tags=fromosm('-4_0',[1445993265])[1445993265]
assert tagsAgree(rr,tags)and tags['building:flats']=='14' and b['fl']==v['levels']==9 and v['name']=='로얄아파트'
assert min(metric(p,q))>.995 and metric(osm,q)[0]>.985 and osm.centroid.distance(q.centroid)<2 and not hd(p)
assert not matches['metrics'][uid]['gis'] and not matches['metrics'][uid]['ngii']
assert len(matches['metrics'][uid]['raw'])==len(matches['metrics'][uid]['osm'])==1
royal=dict(pk=rr['pk'],source=v,survey=uid,surveyArea=round(q.area,2),surveyRaw=metric(p,q),address=survey[uid]['address'],
 osm='w1445993265',osmArea=round(osm.area,2),osmTags=tags,osmCoverage=metric(osm,q),centroidGap=round(osm.centroid.distance(q.centroid),3),
 titleArea=rr['area'],height=rr['height'],levels=rr['floors'],hd={})
sources=[Path('refs/rapid/register/'+code+'.ndjson')for code in ('1156013300','1162010100')]
sources.extend(Path('data/seoul/region/osm-tiles/'+f+'.ndjson')for f in ('-5_0','-4_0'))
for k in keys+['-13_2']:
 scene=Path('refs/rapid/review')/('동작구'if k=='-13_2'else'영등포구')/(k+'.jpg')
 sources.extend([scene,Path('public/seoul-bld/'+k+'.bin'),Path('public/seoul-hdroads/'+k+'.bin'),rapid/('ngii/'+k+'.ndjson'),rapid/('vw/'+k+'.ndjson')])
dump('adel',dict(added=added,royal=royal,removed=retired,preserved=preserved,site=site,zone='w617900995',before=before,after=cursor,
 minSeparation=round(minimum,3),minRetained=round(minimumOld,3),sha256=stamps(sources),
 limits='항공 검토 영상은 현행 대장과 촬영 시점이 다르다. 105동은 지형도 개별 주동만 추가하며 저층 근린시설 기단 윤곽은 보류한다. 로얄팰리스는 기존 혼합 외곽과 용도를 보존한다.'))
print('Adelfore',len(added),before,cursor,'retired',[q['source']['index']for q in retired],'gaps',round(minimum,3),round(minimumOld,3),'Royal',royal['source']['index'])
