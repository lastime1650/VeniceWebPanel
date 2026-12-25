import runpy
helpers=runpy.run_path("scripts/seoul/residence/locator-geometry.py")
globals().update({k:v for k,v in helpers.items() if not k.startswith('_')})
scan=read(out/'locator-scan.json');grows=[r for r in scan['records']if r['site']=='개포 래미안 포레스트']
zoneMeta=scan['osm']['w392455561'];O=fromosm(zoneMeta['source'],[392455561,887930231,887930247,887930243,887930235])
zone=O[392455561][0];S={x['index']:(p,x) for p,x in raw('-6_2')if p.intersects(zone)}
G=[(geom(q['r'][0]),q)for q in map(json.loads,(rapid/'ngii/-6_2.ndjson').open('rb'))if q.get('r') and geom(q['r'][0]).intersects(zone)]
V=[(geom(q['r'][0]),q)for q in map(json.loads,(rapid/'vw/-6_2.ndjson').open('rb'))if q.get('r') and geom(q['r'][0]).intersects(zone)]
reg=list(map(json.loads,Path('refs/rapid/register/1168010300.ndjson').open('rb')))

key='-6_2';source=Path('public/seoul-bld/-6_2.bin')
before,_,digest=read(Path('public/seoul-bld/index.json'))['tiles'][key]
assert before==974 and digest==hashlib.sha1(source.read_bytes()).hexdigest()[:8]=='476ee59c'
old='1168010300106560000'
assert not any(pnu('1168010300',t)==old for t in reg)
today='1168010300112820000'
assert len(grows)==31 and all(r['parcel']==today and r['approved']=='20200928'for r in grows)
byNum={int(t['number']):t for t in grows}
O.update(fromosm(zoneMeta['source'],[887930259,887930236,887930256,887930254]))
assert zoneMeta['name']=='개포래미안포레스트아파트'
assert set(byNum)==set(range(101,132))
qByUF={r['uf']:r for r in scan['ngii']}
retire=[];keepers=[]
# Old 5-storey slab labels only. Do not suppress the current towers that
# inherited an unrelated name, contemporary annexes, or partial overlap.
for i,(p,v) in sorted(S.items()):
 if v['year']!=1984:continue
 if v['levels']!=5 or not re.fullmatch('개포시영아파트[0-9]+동',v['name']):
  keepers.append(i)
  continue
 oldShape=[(q,x)for q,x in V if x['pnu']==old and x.get('nm')==v['name']and (x.get('ymd')or'').startswith('1984-') and x['fl']==5 and min(metric(p,q))>.995]
 assert len(oldShape)==1 and zone.contains(p) and p.distance(zone.boundary)>4
 assert not any(p.intersection(q).area/max(p.area,q.area)>.15 for q,x in G)
 q,x=oldShape[0]
 hits=[dict(index=j,area=round(p.intersection(a).area,3)) for j,(a,b)in S.items() if j!=i and p.intersection(a).area>.1]
 linked=[dict(ufid=b['id'],classCode=b['k'],area=round(p.intersection(a).area,3))for a,b in G if p.intersection(a).area>1]
 retire.append(dict(source=v,oldPNU=old,oldGis=x['id'],date=x['ymd'],gisMatch=metric(p,q),
   currentOverlap=hits,currentSurvey=linked,inside=round(p.distance(zone.boundary),2),
   reason='원 대장 필지 개포동 656 소멸. 1984년 GIS 5층 주동과 양방향 99.5% 이상 일치하고 정비 후 지형도에 동등한 외곽이 없다. 현행 단지 내부의 옛 판상형 주동이다.'))
assert len(retire)==16
# Identify the present daycare site independently of the old GIS name
# inherited by apartment 118. No changes to the current daycare geometry.
facility=next(t for t in reg if t['bldNm']=='구립다솔어린이집'and pnu('1168010300',t)==today)
cp,cs=S[742]
cq,ctx=next((q,x)for q,x in G if x['an']=='다솔어린이집')
assert facility['useAprDay']=='20200928' and facility['grndFlrCnt']==ctx['fl']==cs['levels']==2
assert min(metric(cp,cq))>.99 and abs(cq.area/facility['archArea']-1)<.1
assert cq.distance(S[491][0])>145
care=dict(index=742,ngii=ctx['id'],register=str(facility['mgmBldrgstPk']),registerArea=facility['archArea'],registerHeight=facility['heit'],
  ngiiArea=round(cq.area,2),title=facility['bldNm'],floors=ctx['fl'],center=cs['center'],separation=round(cq.distance(S[491][0]),2))
updated=[]
targets={101:(795,887930231),102:(795,887930247),115:(515,887930254),118:(491,887930243),122:(498,887930235),127:(496,887930256)}
# Fit the two 2020 OSM rings jointly as one rigid pair to the combined NGII
# survey. Do not shrink, rotate, or alter individual vertices. Before fitting,
# 101 enters the measured HD pavement. Require 10 cm clearance after quantisation.
combined=S[795][0]
surveyPieces=[O[targets[n][1]][0]for n in (101,102)]
obstacles=[]
for k in near_files(*combined.centroid.coords[0],110):
 tr,cl=terrain(k)
 obstacles += [tr.geometries[i].intersection(combined.buffer(12))for i in tr.query(combined.buffer(12))if cl[i]in (0,1,2)]
obstacle=sh.union_all(obstacles)
def joint(x,z):
 pieces=[sh.Polygon(np.round((np.asarray(v.exterior.coords)[:-1]+[x,z])*20)/20)for v in surveyPieces]
 clearance=min(v.distance(obstacle)for v in pieces)
 if clearance<.10:return None
 coverage=[v.intersection(combined).area/v.area for v in pieces]
 if min(coverage)<.98:return None
 return sum(coverage),min(coverage),clearance,x,z
fit=max(f for i in range(-40,41)for j in range(-40,41) if i*i+j*j<=1600 and (f:=joint(i/10,j/10)))
_,_,clearance,dx,dz=fit
alignment=dict(inferred=True,method='0.1 m rigid grid, radius 4 m. Maximise summed NGII coverage with HD clearance >= 0.10 m, no rotation or rescaling.',
 translation=[dx,dz],clearance=round(clearance,3),beforeHD=[hd(q)for q in surveyPieces],oldHD=hd(combined))
pair=[]
for n,(i,k) in targets.items():
 t=byNum[n]
 p,v=S[i];osm,tag=O[k]
 assert zone.contains(p)and zone.contains(osm)
 assert tag['name']==str(n) and tag['start_date']=='2020'and tag['addr:subdistrict']=='개포동'
 assert int(tag['building:levels'])==t['floors']and int(tag['building:flats'])==t['hh']
 assert abs(float(tag['height'])-t['height'])<=.6 and tag['building']=='apartments'
 matches=[(q,x)for q,x in G if x['k']=='BDK003'and min(metric(p,q))>.99]
 assert len(matches)==1
 q,nr=matches[0];a=qByUF[nr['id']]
 assert a['address']==['3122001',264,0] and a['name']=='개포레미안포레스트아파트'
 assert nr['an']==('101동'if n==102 else str(n)+'동')
 assert v['levels']==nr['fl'] and v['minH']==0 and v['rings']==1
 assert abs(osm.area/t['area']-1)<.09 and metric(osm,q)[0]>.77
 if n in (101,102):
  assert abs(osm.area/t['area']-1)<.03
  pts=np.round((np.asarray(osm.exterior.coords)[:-1]+[dx,dz])*20)/20
  if not sh.Polygon(pts).exterior.is_ccw:pts=pts[::-1]
  shape=sh.Polygon(pts)
  assert shape.is_valid and zone.contains(shape)
  assert not any(shape.intersection(u).area>.01 for j,(u,f)in S.items()if i!=j)
  assert abs(shape.area/osm.area-1)<.005
  mask=hd(shape);assert not mask,mask
  pair.append(dict(number=n,pts=pts.ravel().tolist(),area=round(shape.area,2),center=np.round(shape.centroid.coords[0],3).tolist(),fit=metric(shape,p),hd=mask))
 elif n!=122:
  assert abs(q.area/t['area']-1)<.025
 else:
  assert round(osm.area/t['area'],2)==1 and metric(osm,q)[0]>.95
 updated.append(dict(pk=t['pk'],site=t['site'],source=v,index=(before if n==102 else i),number=n,levels=t['floors'],height=t['height'],area=t['area'],
    households=t['hh'],survey=nr['id'],surveyArea=round(q.area,2),surveyRaw=metric(q,p),osm='w'+str(k),osmToSurvey=metric(osm,q),
    osmArea=round(osm.area,2),osmHeight=tag['height'],osmFlats=tag['building:flats']))
gap=geom(pair[0]['pts']).distance(geom(pair[1]['pts']))
assert gap>4.8
sources=[Path('data/seoul/region/osm-tiles/-2_0.ndjson'),Path('refs/rapid/register/1168010300.ndjson'),
  source,Path("public/seoul-hdroads/-6_2.bin"),Path("public/seoul-hdroads/index.json"),rapid/'ngii/-6_2.ndjson',rapid/'vw/-6_2.ndjson',Path('refs/rapid/review/강남구/-6_2.jpg')]
result=dict(key=key,digest=digest,before=before,site=zoneMeta['name'],zone='w392455561',updated=updated,removed=retire,care=care,other1984Indices=keepers,
  alignment=alignment,pair=pair,gap=round(gap,3),sha256=stamps(sources),
  caveat='101·102동은 OSM의 독립 실외곽을 사용했다. 한 지형도에 함께 들어 있던 가려진 기단이나 후면 통로는 확인되지 않아 추가하지 않았다. 122동은 기단 포함 가능성이 있어 현행 지형도 외곽을 보존하고 높이와 승인연도만 대조했다. 131동은 OSM의 동번호·세대수 충돌로 보류했다.')
dump('gaepo',result)
print('Gaepo',len(updated),'retired',len(retire),'gap',round(gap,3),'care',care)
