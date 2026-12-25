"""Separate a reused address from a still valid outline in Gaepo, Gangnam-gu.
The current 12 NGII footprints already exist in the SBLD. Do not synthesize any outline.
"""
from pathlib import Path
import sys,math,json,hashlib,struct,re
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review','scripts/seoul/infrastructure']
from bld_tiles import items,generated
from spatial import near_files,terrain
import numpy as np,shapely as sh
from collections import Counter
base=Path('refs/residence')
def read(p):return json.loads(Path(p).read_bytes())
def point(lat,lon):return [(lon-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-lat)*110574]
def shape(v):
 q=sh.Polygon(np.asarray(v).reshape(-1,2))
 return q if q.is_valid else q.buffer(0)
def over(p,q):
 a=p.intersection(q).area
 return [round(a/p.area,5),round(a/q.area,5)]
def xy(p):return np.round(p.centroid.coords[0],3).tolist()
key='-4_1';site='서울개포상록스타힐스'
paths=['data/seoul/region/osm-tiles/-1_0.ndjson','data/seoul/rapid/ngii/-4_1.ndjson','data/seoul/rapid/vw/-4_1.ndjson','refs/rapid/register/1168011400.ndjson','public/seoul-bld/-4_1.bin']
def rows(i):
 for line in Path(paths[i]).open('rb'):yield json.loads(line)
def lot(r):return r['bun']=='0688'and r['ji']=='0000'and r['platGbCd']=='0'
regs=[r for r in rows(3)if lot(r)]
assert all(r['useAprDay']=='20221031'and r['bldNm'].strip()=='상록 스타힐스' for r in regs)
titles={int(r['dongNm'].strip()[:-1]):r for r in regs if r['mainAtchGbCd']=='0'and '아파트' in r['etcPurps']and r['mainPurpsCdNm']=='공동주택'}
ways={}
for r in rows(0):
 if r['type']!='way'or r['id']!=379533783 and not 1171068243<=r['id']<=1171068254:continue
 ways[r['id']]=(r['tags'],shape([point(**v)for v in r['geometry']]))
tags,e=ways[379533783]
assert tags['name']=='서울개포상록스타힐스아파트' and tags['addr:street']=='영동대로4길' and tags['addr:housenumber']=='20'
osm={int(tags['name'][:-1]):(way,tags,q)for way,(tags,q)in ways.items() if tags.get('building')=='apartments'and e.contains(q.centroid)}
m=[(r,shape(r['r'][0]))for r in rows(1)]
ngii={int(r['an'][:-1]):(r,q)for r,q in m if r['nm']==site and r['k']=='BDK003'and e.contains(q)}
assert set(titles)==set(osm)==set(ngii)==set(range(901,913))
vw=[(r,shape(r['r'][0]))for r in rows(2)if r['pnu']=='1168011400106880000']
old={int(a[1]):(r,p)for r,p in vw if r.get('ymd')=='1983-11-10'and (a:=re.fullmatch('개포공무원아파트 (9[0-9]{2})동',r.get('nm')or''))}
target=read('public/seoul-bld/index.json')['tiles'][key]
P={i:(n,int(k),int(f),float(h),int(y),p,np.round(a,2).reshape(-1).tolist()) for _,i,n,k,f,h,y,p,a in items(key)if p.intersects(e)}
blob=Path(paths[4]).read_bytes()
ox,oz,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
pad=(n*2+3)&~3
b=40+(n+nr+nv)*4
flags=np.frombuffer(blob,'<u2',n,b+pad*2)
assert n==target[0]==381 and target[2]==hashlib.sha1(blob).hexdigest()[:8]=='b502dad0'
def header(i):
 name,k,fl,h,y,p,pts=P[i]
 return dict(key=key,index=i,site=site,location=xy(p),pts=pts,oldName=name,oldKind=k,oldLevels=fl,oldHeight=round(h,1),oldYear=y,oldFlags=int(flags[i]))
def hd(p):
 pieces=[]
 for k in near_files(*p.centroid.coords[0],110):
  tr,cl=terrain(k)
  for j in tr.query(p):
   if cl[j]!=0:continue
   parts=p.intersection(tr.geometries[j])
   if parts.area>.001:pieces.append(parts)
 return round(sh.union_all(pieces).area,4)
updated=[];removed=[];held=[];guards=[];setters=[];skip=[]
for d in sorted(titles):
 reg=titles[d];r,q=ngii[d];wid,tag,a=osm[d]
 # Surveyed identity is anchored by the present named NGII outline and the OSM number.
 # Never snap to the previously approved VW geometry on the same lot.
 assert q.is_valid and a.is_valid and e.contains(q)
 assert reg['grndFlrCnt']==int(tag['building:levels'])
 assert reg['heit']>2.35*reg['grndFlrCnt']
 assert q.centroid.distance(a.centroid)<12 and min(over(a,q))>.45
 hits=[(j,p[5])for j,p in P.items()if p[5].intersects(q)and min(over(q,p[5]))>.995]
 assert len(hits)==1
 j,p=hits[0]
 assert e.contains(p) and not hd(p) and p.is_valid
 assert all(a.intersection(qa).area<a.intersection(q).area*.16 for dd,(_,qa)in ngii.items()if dd!=d)
 formerly=old[d][1]
 updated.append(dict(**header(j),dong=d,kind=1,floors=reg['grndFlrCnt'],height=reg['heit'],registerId=str(reg['mgmBldrgstPk']),
  registerArea=reg['archArea'],date=reg['useAprDay'],parcel='1168011400106880000',ngiiId=r['id'],ngiiFloors=r['fl'],ngiiArea=round(q.area,2),
  osmId=wid,osmFloors=int(tag['building:levels']),osmArea=round(a.area,2),ngiiSBLD=over(q,p),osmNGII=over(a,q),
  centroidGap=round(a.centroid.distance(q.centroid),2),supersededArea=round(formerly.area,2),supersededCenter=xy(formerly),
  shifted=round(q.centroid.distance(formerly.centroid),2),hdArea=hd(p)))
 setters.append([j,d,reg['grndFlrCnt'],reg['heit']])
active={r['index']for r in updated}
assert len(active)==12
targets={342,343,344,347,348,349,351,352,355}
for j in sorted(P.keys()-active):
 name,k,fl,h,y,p,pts=P[j]
 g=max(((r,q)for r,q in vw if p.intersects(q)),default=({},None),key=lambda g:p.intersection(g[1]).area)
 if j not in targets:
  held.append(dict(**header(j),gisName=g[0].get('nm'),gisDate=g[0].get('ymd'),reason='Not an unambiguously obsolete residential tower. Separate amenity, utility or public use retained.'))
  continue
 r,q=g
 assert r['pnu']=='1168011400106880000'and r['ymd']=='1983-11-10'and r['nm']==name and k==2 and y==2022
 assert re.fullmatch('개포공무원아파트 9[0-9]{2}동',name)
 assert e.contains(p)and min(over(q,p))>.995
 current=[(r['id'],r['k'],round(z.intersection(p).area,2))for r,z in m if z.intersection(p).area>.01]
 assert all(a<.20*p.area for _,_,a in current)
 towerHit={str(d):round(z.intersection(p).area,3)for d,(_,z)in ngii.items()if z.intersection(p).area>.01}
 removed.append(dict(**header(j),gisId=r['id'],gisName=r['nm'],gisDate=r['ymd'],gisOverlap=over(q,p),pnu=r['pnu'],ngii=current,towers=towerHit,area=round(p.area,2),
  reason='Only the prior 1983 GIS tower matches this polygon. The parcel has a complete set of current NGII and OSM towers matching 2022 register numbers. The SBLD year was inherited from the new permit on that same PNU.'))
 skip.append(j)
for j in sorted(active|targets):
 name,k,fl,h,y,p,pts=P[j]
 guards.append([j,k,fl,round(h*10),y,int(flags[j]),round((pts[0]-ox)*20),round((pts[1]-oz)*20)])
prior=read(base/'expansion-corrections.json')
assert not any(r['key']==key and r['index']in(active|targets)for r in prior['removed']+prior['updated']+prior['buildings'])
assert not any(P[a][5].intersection(P[b][5]).area>.001 for a in active for b in active if a<b)
assert not any(P[a][5].intersection(P[b][5]).area>.001 for a in active for b in P.keys()-active-targets)
assert len(updated)==12 and len(removed)==9
report=dict(sha256={f:hashlib.sha256(Path(f).read_bytes()).hexdigest()for f in paths},key=key,digest=target[2],site=site,osmEstateWay=379533783,updated=updated,removed=removed,held=held)
(base/'reconcile-gaepo.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by reconcile-gaepo.py. Only existing rows are changed.
export const gaepoData = """
code+=json.dumps(dict(key=key,digest=target[2],before=n,guards=guards,setters=setters,hide=skip),separators=(',',':')).replace('],[','],\n[')+' as const;\n'
generated('resolvedEstatesGaepoData.ts',code)
print('Gaepo',len(active),'retired',len(removed),'overlap',round(sum(sum(r['towers'].values())for r in removed),2),'held',len(held))
