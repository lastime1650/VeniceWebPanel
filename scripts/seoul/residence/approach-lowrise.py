"""Small post-occupancy area audit. Read local records only; no provider imagery is exported."""
import runpy
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("approach-boundaries.py")))
globals().update({k:v for k,v in m.items()if not k.startswith('_')})
from collections import Counter,defaultdict
from shapely.geometry import mapping
from functools import lru_cache
ref=Path("refs/residence")
sites=[26,39,41,95,97,98]
def shp(row):return Polygon(np.array(row['pts']).reshape(-1,2)).buffer(0)
cam={n:Point(pnt(n))for n in sites}
site={n:min(EC['buildings'],key=lambda b:shp(b).distance(cam[n]))['site']for n in sites}
details={n:EC['sites'][site[n]]for n in sites}
@lru_cache(maxsize=10)
def regfile(bj):
 return [l for l in map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines())]
def nowreg(n):
 bj=details[n]['legalDong']
 for d in regfile(bj):
  name=(d.get('bldNm')or'').replace(' ','')
  if n==97 and '노량진동 336번지' in d['platPlc']or n==98 and '신사동 19-100번지'in d['platPlc']or n==95 and ('마곡엠밸리17'in name or d.get('useAprDay')=='20260731')or n==26 and '중화동 462번지'in d['platPlc']or n==39 and '휘경자이'in name or n==41 and ('관악센트'in name or '센트씨엘'in name):yield d
def outline(k,wid):
 for line in Path('data/seoul/region/osm-tiles/'+k+'.ndjson').open(encoding='utf8'):
  if str(wid)not in line:continue
  a=json.loads(line)
  if a.get('id')==wid:return Polygon([local(q['lon'],q['lat'])for q in a['geometry']]).buffer(0)
 raise AssertionError(wid)
def source(region,folder):
 minx,minz,maxx,maxz=region.bounds
 for k in near_files(*region.centroid.coords[0],max(maxx-minx,maxz-minz)/2+155):
  f=Path(f'data/seoul/rapid/{folder}/{k}.ndjson')
  if not f.exists():continue
  for row in map(json.loads,f.open(encoding='utf8')):
   x,z=row['r'][0][0:2]
   if not(minx-220<=x<=maxx+220 and minz-220<=z<=maxz+220):continue
   p=Polygon(np.array(row['r'][0]).reshape(-1,2)).buffer(0)
   if region.intersects(p)and not p.is_empty:yield p,{k:v for k,v in row.items()if k!='r'}
def ring(p):
 return np.array(max(sh.get_parts(p),key=lambda g:g.area).exterior.coords).round(3).flatten().tolist()
def data(n):
 d=details[n];cx,cz=d['center']
 key=f'{math.floor(cx/4000)}_{math.floor(cz/4000)}'
 P=outline(key,d['way'])
 outer=P.buffer(38 if n==26 else 18)
 edge=None
 if n==26:
  for line in Path('data/seoul/region/osm-tiles/-1_-3.ndjson').open(encoding='utf8'):
   if '1456459309'not in line:continue
   r=json.loads(line)
   if r.get('id')==1456459309:
    edge=LineString([local(t['lon'],t['lat'])for t in r['geometry']]);break
  assert edge and edge.length>300
 data=dict(site=site[n],way=d['way'],key=key,legalDong=d['legalDong'],center=[cx,cz],pts=ring(P),area=round(P.area,1),
  cameras=[dict(n=j,id=C[j]['id'],date=C[j]['photodate'],x=pnt(j)[0],z=pnt(j)[1],shots=[t['file']for t in C[j]['shots']])for j in ([95,96]if n==95 else [n])],
  stock=[],titles=[v for v in nowreg(n)],changes=[q for q in EC['buildings']if q['site']==site[n]],priorRetired=sum(q['site']==site[n]for q in EC['removed']))
 db={}
 for folder in ['ngii','osm','vw']:
  rows=list(source(outer,folder));db[folder]=(rows,sh.STRtree([g for g,r in rows]))
  if folder=='vw':continue
  data[folder]=[dict(v,pts=ring(g),area=round(g.area,2),cover=round(g.intersection(P).area/g.area,3))for g,v in rows if g.intersection(P).area>.1]
 excluded={(q['key'],q['index'])for q in EC['removed']+ER['removed']+RET['removed']}
 def hit(p,folder):
  rows,tree=db[folder];u=[(p.intersection(rows[i][0]).area,i) for i in tree.query(p)]
  if not u or max(u)[0]<.00001:return 0,{}
  a,i=max(u);return a/p.area,rows[i][1]
 def matching(pnu):
  if not pnu:return []
  return [r for r in regfile(pnu[:10])if str(r.get('bun')or'').zfill(4)==pnu[11:15]and str(r.get('ji')or'').zfill(4)==pnu[15:19]]
 for k in near_files(cx,cz,450):
  for key,j,title,kind,fl,h,y,p,pts in items(k):
   if j in RB.get(k,{}).get('hide',[])or (k,j)in excluded:continue
   if not outer.intersects(p):continue
   p=p.buffer(0)
   if p.area<.1:continue
   area=p.intersection(P).area/p.area
   if area<.001 and all(p.distance(Point(a['x'],a['z']))>55 for a in data['cameras'])and (edge is None or p.distance(edge)>1):continue
   vw,vwr=hit(p,'vw');ng,ngr=hit(p,'ngii');osmo,osmr=hit(p,'osm')
   if area<.01 and ng>.25 and(edge is None or p.distance(edge)>1):continue
   records=matching(vwr.get('pnu'))
   a,b=p.centroid.coords[0]
   data['stock'].append(dict(k=k,j=j,name=title,kind=int(kind),floors=int(fl),height=round(h,2),year=int(y),center=[round(a,2),round(b,2)],pts=pts.round(3).ravel().tolist(),
      inside=round(area,4),area=round(p.area,2),gis=round(vw,4),ng=round(ng,4),osm=round(osmo,4),ngRow=ngr,gisRow=vwr,osmRow=osmr,
      titles=[{k:r[k]for k in ['bldNm','dongNm','mgmBldrgstPk','useAprDay','mainPurpsCdNm','archArea','grndFlrCnt','heit','platPlc']}for r in records]))
 print(n,site[n],len(data['stock']),len(data['titles']),len(data['ngii']),len(data['osm']),flush=True)
 if edge is not None:data['footway1456459309']=np.asarray(edge.coords).round(4).tolist()
 return data
if __name__=='__main__':write(ref/'approach-lowrise.json',{n:data(n)for n in sites})
