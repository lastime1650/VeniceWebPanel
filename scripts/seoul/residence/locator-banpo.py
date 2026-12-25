from pathlib import Path
from collections import Counter,defaultdict
import runpy
rw=runpy.run_path("scripts/seoul/residence/locator-scan.py")
globals().update({k:v for k,v in rw.items() if not k.startswith('_')})
def geom(x):return sh.Polygon(np.array(x).reshape(-1,2)).buffer(0)
def raw(key):
 blob=Path('public/seoul-bld/'+key+'.bin').read_bytes()
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 rings=np.frombuffer(blob,'<u4',n+1,32)
 vi=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 xy=np.frombuffer(blob,'<i2',nv*2,40+(n+nr)*4).reshape(-1,2)
 coords=xy*.05+[x,z]
 b=40+(n+nr+nv)*4;pad=(n*2+3)&~3
 h,hmin,flags,year=[np.frombuffer(blob,'<u2',n,b+i*pad)for i in range(4)]
 small=np.frombuffer(blob,'u1',n*8,b+4*pad).reshape(n,8)
 nm=np.frombuffer(blob,'<i4',n,b+4*pad+n*8)
 names=json.loads(blob[b+4*pad+n*12:b+4*pad+n*12+size])
 for i in range(n):
  l=vi[rings[i]];r1=vi[rings[i]+1]
  sig=2166136261
  for j in xy[l:r1].ravel():sig=((sig^(int(j)&65535))*16777619)&4294967295
  p=geom(coords[l:r1])
  yield p,dict(key=key,index=i,name=names[nm[i]]if nm[i]>=0 else'',kind=int(small[i,0]),style=int(small[i,1]),levels=int(small[i,2]),flags=int(flags[i]),height=int(h[i]),year=int(year[i]),minH=int(hmin[i]),rings=int(rings[i+1]-rings[i]),ringHash=sig,area=round(p.area,2),center=[round(x1,2)for x1 in p.centroid.coords[0]],pts=np.round(coords[l:r1],2).ravel().tolist())
def shapeOSM(row):
 q=sh.Polygon([((p['lon']-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-p['lat'])*110574)for p in row['geometry']])
 return q if q.is_valid else q.buffer(0)
keys=['-10_-1','-11_-1']
def fromosm(f,numbers):
 a={}
 for line in Path('data/seoul/region/osm-tiles/'+f+'.ndjson').open('rb'):
  if not b'"way"'in line:continue
  v=json.loads(line)
  if v['type']=='way'and v['id']in numbers:a[v['id']]=(shapeOSM(v),v['tags'])
 return a

os=fromosm('-3_-1',[413354842,*range(839649708,839649715)])
zone,desc=os[413354842]
sld={(k,row['index']):(p,row)for k in keys for p,row in raw(k) if p.intersects(zone)}
vg=[(geom(g['r'][0]),g)for k in keys for g in map(json.loads,Path('data/seoul/rapid/vw/'+k+'.ndjson').open('rb'))if g['r'] and geom(g['r'][0]).intersects(zone)]
survey=[(geom(g['r'][0]),g)for k in keys for g in map(json.loads,Path('data/seoul/rapid/ngii/'+k+'.ndjson').open('rb'))if g['r'] and geom(g['r'][0]).intersects(zone)]

from itertools import combinations
scan=read(out/'locator-scan.json')
match=read(out/'locator-match.json')
byNum={int(r['block']):r for r in scan['records']if r['site']=='반포센트럴자이'}
assert set(byNum)==set(range(101,108))
assert desc['addr:street']=='반포대로'and desc['addr:housenumber']=='310-6'and desc['addr:subdistrict']=='잠원동'
assert desc['name']=='신반포센트럴자이아파트'
years=read(Path('public/seoul-bld/index.json'))['tiles']
mapped={int(re.match(r'\d+',v['name'])[0]):(uid,p,v)for uid,(p,v) in os.items()if uid!=413354842}
assert set(mapped)==set(byNum)
active=[];occupied=set();code='2121003'
surveyIds={r['uf']:r for r in scan['ngii']}
for number in sorted(byNum):
 t=byNum[number];uid,footprint,osm=mapped[number]
 assert zone.covers(footprint)
 assert t['parcel']=='1165010600101620000'and t['approved']=='20200428'and t['street']==['반포대로',310,6]
 assert t['code']==code and int(osm['building:levels'])==t['floors'] and osm['building']=='apartments'
 assert t['use']=='공동주택(아파트)'and t['height']>70
 candidates=[]
 for p,q in survey:
  if q['k']!='BDK003' or q.get('nm')!='신반포센트럴자이아파트신축공사중'or q['fl']!=1:continue
  if p.intersection(footprint).area/footprint.area<.5 or p.intersection(footprint).area/p.area<.64:continue
  if abs(p.area/t['area']-1)>.05:continue
  if p.centroid.distance(footprint.centroid)>7:continue
  assert surveyIds[q['id']]['address']==[code,310,6]
  candidates.append((p,q))
 assert len(candidates)==1,(number,len(candidates))
 p,q=candidates[0]
 chosen=[(pair,a,b) for pair,(a,b) in sld.items() if a.intersection(p).area/max(a.area,p.area)>.99 and a.centroid.distance(p.centroid)<.3]
 assert len(chosen)==1 and chosen[0][0] not in occupied
 pair,a,b=chosen[0];occupied.add(pair)
 assert b['name']==q['nm'] and b['levels']==1 and b['year']==0 and b['kind']==1
 assert b['minH']==0 and b['rings']==1 and b['flags']&16 and not b['flags']&8
 raw=next(x for x in match['metrics']['w'+str(uid)]['raw'] if (x['key'],x['index'])==pair)
 assert all(raw[k]==v for k,v in b.items()if k in raw)
 active.append(dict(pk=t['pk'],dong=number,osm='w'+str(uid),surveyId=q['id'],source=b,
   gisNumber=t['parcel'],registerArea=t['area'],ngiiArea=round(p.area,2),osmArea=round(footprint.area,2),
   distance=round(p.centroid.distance(footprint.centroid),3),coverage=[round(p.intersection(footprint).area/w.area,5)for w in (p,footprint)],
   rawCoverage=[round(p.intersection(a).area/w.area,5)for w in (p,a)],levels=t['floors'],height=t['height']))
# The only historic GIS apartment fully inside the observed seven-block site
# that still intersects the new residential outlines in the effective model.
retire=[]
for pair,(p,b) in sld.items():
 if pair in occupied:continue
 touches=[dict(key=k,index=i,area=round(p.intersection(sld[k,i][0]).area,3))for k,i in sorted(occupied)if p.intersection(sld[k,i][0]).area>1]
 if not touches:continue
 assert pair==('-10_-1',366)and b['levels']==12 and b['year']==1980 and b['name']=='신반포아파트'
 assert len(touches)==2 and sum(v['area']for v in touches)>270 and zone.covers(p)
 prior=[(a,r)for a,r in vg if p.intersection(a).area/max(a.area,p.area)>.99]
 assert len(prior)==1
 a,h=prior[0]
 assert h['ymd']=='1980-05-01'and h['dong']=='216동' and h['pnu']=='1165010600100740002'
 assert not any(pnu('1165010600',x)==h['pnu'] for x in map(json.loads,Path('refs/rapid/register/1165010600.ndjson').open('rb')))
 assert not any(p.intersection(a).area/max(p.area,a.area)>.85 for a,_ in survey)
 retire.append(dict(source=b,oldGis=h['id'],parcel=h['pnu'],oldNumber=h['dong'],overlap=touches,
  gisMatch=round(p.intersection(a).area/max(a.area,p.area),5),reason='1980년 신반포 216동. 현행 대장 대응 없음. 같은 필지 전면 정비 후 실측 101·102동과 중첩하며 구형 일자형 동은 양쪽 항공판에서 보이지 않음.'))
assert len(retire)==1 and len(occupied)==7
coords=[sld[pair][0] for pair in sorted(occupied)]
limit=round(min(a.distance(b)for a,b in combinations(coords,2)),3)
assert limit>5
sources=[Path('data/seoul/region/osm-tiles/-3_-1.ndjson'),Path('refs/rapid/register/1165010600.ndjson')]
for k in keys:
 sources.extend([Path('public/seoul-bld/'+k+'.bin'),rapid/'ngii'/(k+'.ndjson'),rapid/'vw'/(k+'.ndjson'),Path('refs/rapid/review/서초구/'+k+'.jpg')])
assert all(hashlib.sha1(Path('public/seoul-bld/'+k+'.bin').read_bytes()).hexdigest()[:8]==years[k][2] for k in keys)
result=dict(site=desc['name'],road=desc['addr:street'],address=desc['addr:housenumber'],zone='w413354842',updated=active,removed=retire,nearestGap=limit,
 preserved=[b for pair,(p,b)in sorted(sld.items())if pair not in occupied and pair!=('-10_-1',366)],sha256=stamps(sources))
dump('banpo',result)
print('Banpo',len(active),'retired',len(retire),'gap',limit)
