"""Offline adjudication of two rebuilt estates. Run in project root. Use --write only to refresh the TypeScript table."""
import json,math,re,sys,hashlib
sys.dont_write_bytecode=True
sys.path.insert(0,'scripts/seoul/street-review')
from bld_tiles import items,generated
from pathlib import Path
import numpy as np
from shapely import Polygon,Point,LineString,unary_union
from collections import defaultdict
K=111320*math.cos(math.radians(37.5025))
def local(lat,lon):return ((lon-127.115)*K,(37.5025-lat)*110574)
def earth(x,z):return (round(37.5025-z/110574,7),round(127.115+x/K,7))
prior=json.loads(Path('refs/street-review/bld-estates.json').read_text('utf8'))
config={'래미안 라그란데':('-2_-3',[969454424],'1123011000'),'올림픽파크포레온':('0_-1',[628196160,1428384208,1428384209,1428384214,1428384215],'1174010600')}
out=Path('refs/residence')
out.mkdir(parents=True,exist_ok=True)
index=json.loads(Path('public/seoul-bld/index.json').read_text('utf8'))['tiles']
result=dict(tiles={},buildings=[],removed=[],attributes=[],sites={})
def tile(k):
 if k not in result['tiles']:
  sig=hashlib.sha1(Path('public/seoul-bld/'+k+'.bin').read_bytes()).hexdigest()[:8]
  assert sig==index[k][2]
  base=index[k][0]+len(prior['tiles'].get(k,{}).get('add',[]))
  result['tiles'][k]=dict(digest=sig,site=site,before=base,hide=[],add=[],aux=[],attrs=[])
 t=result['tiles'][k]
 assert t['site']==site
 return t
def quantized(p):
 pts=np.round(np.array(p.exterior.coords)[:-1]*20)/20
 q=Polygon(pts)
 assert q.is_valid and not p.interiors
 return q,pts
def strip(m,d):
 # NGII polyline indices of the multifloor ends, with their hidden wall projected to the side facade.
 c=np.asarray(m.exterior.coords)
 assert len(c)==11 and np.linalg.norm(c[0]-[2134.55,-2001.86])<.02
 def cross(i,j):
  a,b,u,v=c[0],c[1],c[i],c[j]
  s,_=np.linalg.solve(np.column_stack((b-a,u-v)),u-a)
  return a+(b-a)*s
 return Polygon([c[0],cross(8,7),c[8],c[9]] if d==320 else [c[4],c[5],cross(5,6),cross(4,3)])
for site,(key,ids,bj) in config.items():
 osm=[]
 for r in map(json.loads,Path('data/seoul/region/osm-tiles/'+key+'.ndjson').read_text('utf8').splitlines()):
  if r.get('type')!='way' or not r.get('geometry'):continue
  pts=[local(w['lat'],w['lon']) for w in r['geometry']]
  p=Polygon(pts) if len(pts)>2 and pts[0]==pts[-1] else LineString(pts)
  osm.append((p,r))
 estates=[(p,r) for p,r in osm if r['id']in ids]
 shell=unary_union([p for p,r in estates])
 holdings={t['dong']:t for t in prior['sites'][site]['held']}
 buildings=[(p,r)for p,r in osm if r.get('tags',{}).get('building') and isinstance(p,Polygon) and shell.contains(p.centroid)]
 apts={int(m[1]):(p,r)for p,r in buildings if r['tags']['building']=='apartments' and (m:=re.search(r'([1234]\d\d)',r['tags'].get('name','')))}
 ng=[];vg=[];docs=[]
 x0,z0,x1,z1=shell.buffer(105).bounds
 keys=[f'{x}_{z}'for x in range(math.floor(x0/1000),math.floor(x1/1000)+1)for z in range(math.floor(z0/1000),math.floor(z1/1000)+1)]
 for k in keys:
  for folder,groups in [('ngii',ng),('vw',vg)]:
   for a in map(json.loads,Path('data/seoul/rapid/'+folder+'/'+k+'.ndjson').read_text('utf8').splitlines()):
    p=Polygon(np.asarray(a['r'][0]).reshape(-1,2))
    a['tile']=k
    if p.distance(shell)<35:groups.append((p,a))
 for doc in map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()):
  if (doc.get('bldNm')or'').strip()==site:docs.append(doc)
 towers={int(m[1]):q for q in docs if (m:=re.fullmatch(r'(\d{3})동',q.get('dongNm')or''))}
 others=[q for q in docs if q not in towers.values()]
 added={r['dong']:r for r in prior['buildings']if r['site']==site}
 def xy(p):return tuple(round(v,1) for v in p.centroid.coords[0])
 import shapely as sh
 slots=['estates','retired']
 hidden={(r['key'],r['index'])for typ in slots for r in json.loads(Path(f'refs/street-review/bld-{typ}.json').read_text('utf8'))['removed']}
 per=json.loads(Path('refs/street-review/bld-perimeters.json').read_text('utf8'))[site]['retained']
 rec={(j['key'],j['index']):j for j in per}
 raw=[r for k in keys for r in items(k)if r[7].distance(shell)<25 and (k,r[1]) not in hidden]
 titleDB=defaultdict(list)
 for a in map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()):
  titleDB[bj+'1'+a['bun']+a['ji']].append(a)
 tree=sh.STRtree([p for p,r in vg])
 def gis(p):
  hits=sorted([(vg[l][0].intersection(p).area/p.area,l)for l in tree.query(p)],reverse=True)
  return (hits[0][0],vg[hits[0][1]][1]) if hits else (0,{})
 selected={}
 for dn in sorted(holdings):
  p,r=apts[dn];b=towers[dn]
  ngs=sorted([(w.intersection(p).area/p.area,a['id'],w,a)for w,a in ng if a['k']=='BDK007' and w.intersects(p)],reverse=True)
  assert p.is_valid and shell.contains(p.centroid)
  assert b['grndFlrCnt']>0 and b['heit']>0 and str(b['mgmBldrgstPk'])==holdings[dn]['title']
  if site=='래미안 라그란데':
   w=p;choice='OSM separated housing and shop'
   assert ngs[0][0]>.73 and ngs[0][3]['fl']==b['grndFlrCnt']
  elif dn==210:
   w=p;choice='OSM surveyed block number, outline approximate'
   assert not ngs and b['bun']=='0633'
  elif dn in [320,321]:
   w=strip(ngs[0][2],dn);choice='NGII visible ends. Inferred continuation at linked base'
   assert ngs[0][3]['an']=='320동,321동' and ngs[0][0]>.59
  else:
   w=ngs[0][2];choice='NGII matched by OSM number and title'
   assert ngs[0][0]>.6
   assert ngs[0][3]['an'] in [None,'',str(dn)+'동']
  w,points=quantized(w)
  assert abs(w.area/b['archArea']-1)<.18 and shell.contains(w)
  owner='_'.join(map(str,np.floor(points.mean(axis=0)/1000).astype(int)))
  t=tile(owner)
  match=ngs[0][3] if ngs else {}
  result['buildings'].append(dict(site=site,key=owner,index=t['before']+len(t['add']),dong=dn,
    height=b['heit'],floors=b['grndFlrCnt'],approval=b['useAprDay'],registerId=str(b['mgmBldrgstPk']),parcel=b['platPlc'],
    pts=points.reshape(-1).tolist(),outline=choice,inferred=dn in [210,320,321],inferredFacade=True,registerArea=b['archArea'],
    footprintArea=round(w.area,3),sourceWay=r['id'],osmName=r['tags']['name'],osmArea=round(p.area,3),
    ngiiId=match.get('id'),ngiiAlias=match.get('an'),ngiiLevel=match.get('fl'),ngiiOverlap=round(ngs[0][0],4) if ngs else 0))
  t['add'].append([dn,b['grndFlrCnt'],b['heit'],points.reshape(-1).tolist()])
  selected[dn]=w
 newer=unary_union([*selected.values(),*[Polygon(np.array(t['pts']).reshape(-1,2))for t in added.values()]])
 rows=[]
 for k,j,n,kind,fl,h,y,p,seq in raw:
  if (k,j)not in rec:continue
  r=rec[k,j];sim,g=gis(p);act=titleDB.get(g.get('pnu'),[])
  nmatch=[(round(w.intersection(p).area/p.area,2),q['k'],q['fl'],q.get('nm')or q.get('an')or'-')for w,q in ng if w.intersects(p)]
  omatch=[(round(w.intersection(p).area/p.area,2),q['tags'].get('building'),q['tags'].get('name') or '-')for w,q in buildings if w.intersects(p)]
  nmatch.sort(reverse=True);omatch.sort(reverse=True)
  rows.append((k,j,n,int(kind),int(fl),int(y),p,sim,g,act,r,nmatch,omatch))
 current={**selected,**{dn:Polygon(np.array(r['pts']).reshape(-1,2))for dn,r in added.items()}}
 assert current.keys()==towers.keys()
 spacing=min((w.distance(p),i,j)for i,w in current.items()for j,p in current.items()if i>j)
 assert spacing[0]>0
 # Same cadastral and measured plan. Never extrude the commercial podium to tower height.
 shops=[]
 def annex(label,geom,source,classification,art=False):
  b=next(r for r in others if r['dongNm']==label)
  assert b['heit']>0 and b['grndFlrCnt']>0 and b['useAprDay'] in ('20250103','20251216')
  if label=='스테이션9':
   # Between the two numbered slabs is the central selling floor. Southern elbow shares the same front plane.
   c=np.array(geom.exterior.coords)
   top=np.array(selected[320].exterior.coords)
   bottom=np.array(selected[321].exterior.coords)
   parts=[Polygon((top[1],bottom[2],c[6],c[7])),Polygon((bottom[3],c[1],c[2],c[3]))]
  else:
   shellPart=geom.difference(newer)
   parts=[p for p in getattr(shellPart,'geoms',[shellPart]) if p.area>1]
  for idx,v in enumerate(parts):
   clean=sh.set_precision(v,.05)
   assert clean.geom_type=='Polygon' and not clean.interiors and clean.is_valid
   # Only adjust at snap-grid joins. Shared edges keep identical vertices wherever possible.
   pts=np.array(clean.exterior.coords[:-1])
   for i,z in enumerate(pts):
    if not newer.contains(Point(z)):continue
    options=[]
    for dx in [-.05,0,.05]:
     for dz in [-.05,0,.05]:
      v=(z+[dx,dz]).round(2)
      if newer.contains(Point(v)):continue
      trial=pts.copy();trial[i]=v
      f=Polygon(trial)
      if f.is_valid:options.append((f.intersection(newer).area,Point(v).distance(newer),np.linalg.norm(z-v),dx,dz))
    if options:
     _,_,_,dx,dz=min(options)
     pts[i]=(z+[dx,dz]).round(2)
   clean=Polygon(pts)
   w,points=quantized(clean)
   owner='_'.join(map(str,np.floor(points.mean(axis=0)/1000).astype(int)))
   t=tile(owner);labelName=site+' '+label
   record=dict(site=site,key=owner,index=t['before']+len(t['add']),dong=0,unit=label,
    height=b['heit'],floors=b['grndFlrCnt'],approval=b['useAprDay'],registerId=str(b['mgmBldrgstPk']),parcel=b['platPlc'],
    pts=points.reshape(-1).tolist(),outline=source,inferred=art,inferredFacade=True,registerArea=b['archArea'],
    footprintArea=round(w.area,3),segment=idx,kind=classification)
   if label=='작은도서관-5':
    # 명일로에서 지하 1층이 드러난다. 한 층·지하 한 층의 대장 구분은 그대로 둔다.
    assert b['grndFlrCnt']==1 and b['ugrndFlrCnt']==1 and b['heit']==7.2 and abs(w.area/b['archArea']-1)<.03
    record.update(height=10.9,registeredHeight=b['heit'],sublevelExposure=3.7,underground=1,
      evidence='24 CbmQwqCafCEezPfBMTwsuA 104, 093-t30. Ground to lower curtain wall estimated 3.7m. MAIN LIBRARY frontage.')
   result['buildings'].append(record)
   t['aux'].append([len(t['add']),labelName,classification])
   t['add'].append([0,b['grndFlrCnt'],record['height'],record['pts']])
   shops.append((w,label))
 if site=='래미안 라그란데':
  ways={r['id']:p for p,r in buildings}
  for letter,wid in [('G',1473489450),('F',1473489452)]:
   annex('근린생활시설-'+letter+'(2단지)',ways[wid],'OSM w'+str(wid)+' with tower cutout',6,True)
  # D/E already use the current NGII plan. Reassign the outdated residential attributes.
  for letter,rowid,wid in [('E',2500,1473489442),('D',2695,1456053186)]:
   k='-5_-11'
   b=next(q for q in others if q['dongNm']=='근린생활시설-'+letter+'(2단지)')
   p=next(p for key1,j,n,ki,fl,y,p,*_ in rows if key1==k and j==rowid)
   assert p.intersection(ways[wid]).area>p.area*.45 and abs(p.area/b['archArea']-1)<.13
   tile(k)['attrs'].append([rowid,site+' '+b['dongNm'],6,b['grndFlrCnt'],b['heit']])
   result['attributes'].append(dict(key=k,index=rowid,unit=b['dongNm'],site=site,registerId=str(b['mgmBldrgstPk']),
    height=b['heit'],floors=b['grndFlrCnt'],sourceWay=wid,area=round(p.area,3),registerArea=b['archArea']))
 else:
  for label,ngid in [('스테이션5','B0010000000SKLHA0'),('센터','B0010000000RHD7DH'),('플라자','B0010000000SKLJNF'),('스테이션9','B0010000000SKLIA1')]:
   p=next(w for w,a in ng if a['id']==ngid)
   annex(label,p,ngid,6,label in ('플라자','스테이션9'))
  ngid='B0010000000RHEYB7'
  p=next(w for w,a in ng if a['id']==ngid)
  annex('작은도서관-5',p,ngid,14,True)
 preserved=[]
 for k,j,n,ki,fl,y,p,sim,g,act,r,nm,om in rows:
  # Retain current title parcels, primary buildings, local offices, schools and every ambiguous boundary case.
  clashes={d:round(w.intersection(p).area,4) for d,w in selected.items()if p.intersects(w)}
  for z,label in shops:
   if p.intersection(z).area>.05:clashes[label]=round(p.intersection(z).area,4)
  primary=any(frac>.6 and code in ('BDK001','BDK002','BDK003','BDK004') for frac,code,*_ in nm)
  # Two obsolete 5-storey parcels were missed by the first low-rise pass. Pin the exact
  # GIS ids as well as source digest, geometry and address so this cannot generalize to live flats.
  residual=({'2002205136134551382600000000':'1123011000102640076',
             '1997205208034552478900000000':'1123011000102570065'}.get(g.get('id'),'-')==g.get('pnu')
            and k=='-5_-11' and j in (3766,4216) and ki==2 and fl==5 and y in (1997,2002)
            and g.get('use')=='공동주택' and sim>.99 and shell.contains(p) and p.distance(shell.boundary)>2.
            and all(tt[0]<.21 for tt in om) and all(tt[0]<.11 for tt in nm))
  old=sim>.95 and not act and (fl<=4 or residual) and y<2010 and g.get('pnu','').startswith(bj+'1')
  cover=p.intersection(shell).area/p.area
  # Perimeter dwellings must not be preserved by age alone when they are inside the rebuilt lot.
  inside=cover>=.74 and not any(tt[1] not in ('apartments','roof') and tt[0]>.50 for tt in om)
  if shell.contains(p) and not om:inside=True
  if residual and j==4216:
   clashes['근린생활시설-E(2단지)']=round(p.intersection(next(w for w,a in ng if a['id']=='B0010000000SK7140')).area,4)
   assert clashes['근린생활시설-E(2단지)']>13
  # Only the old two-storey corner house where the newer road and path cross.
  # Unlike other NGII primary buildings, two September views independently confirm demolition.
  streetRemoval=None
  if k=='-5_-11' and j==2586:
   road,path=[next(w for w,q in osm if q['id']==num)for num in (1455917361,1582801229)]
   assert (g['pnu']=='1123011000102570685' and not act and ki==3 and fl==2 and primary
       and g['id']=='0000205378974552218300000000' and .85<sim<.86 and g['use']=='단독주택'
       and any(q['id']=='B0010000000RLMR9A' and w.intersection(p).area>48 for w,q in ng)
       and .90<cover<.91 and 2.60<road.distance(p)<2.61 and .49<path.intersection(p).length<.51)
   streetRemoval=dict(road=1455917361,footway=1582801229,ngiiId='B0010000000RLMR9A',
      pathCrossingM=round(path.intersection(p).length,3),roadAxisM=round(road.distance(p),3),
      date='2026-09-22',projectedBounds=[[1,104,773,392,874,453],[1,149,319,384,451,458],[2,104,792,413,839,440]])
  if not streetRemoval and (not old or primary or ki not in (0,2,3,4) or not (inside or clashes)):
   assert not clashes,(site,k,j,clashes)
   preserved.append(dict(key=k,index=j,activeTitle=bool(act),primary=primary,interior=inside,kind=ki,year=y,center=xy(p)))
   continue
  tile(k)['hide'].append(j)
  result['removed'].append(dict(site=site,key=k,index=j,pnu=g['pnu'],gisId=g['id'],year=y,kind=ki,levels=fl,
    pts=np.round(np.array(p.exterior.coords)[:-1].reshape(-1),2).tolist(),name=n,landUse=g.get('use'),overlap=clashes,
    **({'street':streetRemoval} if streetRemoval else {}),
    reason='corner house disproved by new road, path and 2026-09-22 street views' if streetRemoval else 'former five-storey residential parcel within replacement block, no active register or current shape' if residual else 'superseded by new construction' if clashes else 'former GIS lot in rebuilt block, no current parcel title or main building',
    ngii=nm,osm=om,fractionInside=round(cover,4),edge=round(p.distance(shell.boundary),3),gisOverlap=round(sim,3)))
 live=[(k,j,p)for k,j,n,kind,fl,h,y,p,seq in raw if j not in result['tiles'].get(k,{}).get('hide',[])]
 overlaps=[(k,j,round(p.intersection(newer).area,3)) for k,j,p in live if p.intersects(newer)]
 assert not overlaps,overlaps
 print('annex checks')
 for p,label in shops:
  errs=[(k,j,round(p.intersection(w).area,3))for k,j,w in live if p.intersection(w).area>.001]
  print(label,round(p.area,2),round(newer.intersection(p).area,4),errs,round(p.distance(shell.boundary),1))
 result['sites'][site]=dict(sourceBoundary=ids,towers=len(current),prior=len(added),new=len(selected),minSeparation=spacing,
  removed=len(rows)-len(preserved),retained=preserved)
 print(site, len(current),len(selected),len(rows)-len(preserved),len(preserved),spacing)
# Closed-loop adjudication of individual road-conflict rows. Only use pinned original SBLD rows.
# The post-process must keep hidden indices stable, including residents and canopy references.
street=json.loads((out/'reconcile-street.json').read_text('utf8'))
site='래미안 라그란데'
db={k:{r[1]:r for r in items(k)}for k in street['hashes']}
for r in street['removed']:
 k=r['key'];j=r['index'];settings=tile(k)
 assert settings['digest']==street['hashes'][k] and j not in settings['hide'] and (k,j)not in hidden
 src=db[k][j]
 assert src[2]==r['name'] and (not src[2] or (k,j,r['gisId'])==('-6_-11',1003,'2001205026874552786900000000'))
 assert src[3]==r['kind'] and src[4]==r['levels'] and int(src[6])==r['year']
 assert np.max(np.abs(src[8].reshape(-1)-np.array(r['pts'])))<.001
 settings['hide'].append(j)
 result['removed'].append(r)
 m=result['sites'][site]
 m['retained']=[x for x in m['retained'] if (x['key'],x['index'])!=(k,j)]
 m['removed']+=1
print('street correction',len(street['removed']),'retained',len(result['sites'][site]['retained']))
(out/'reconcile-buildings.json').write_text(json.dumps(result,indent=1,ensure_ascii=False),'utf8')
code="""// Generated by scripts/seoul/residence/reconcile-estates.py. NGII and OpenStreetMap with building register heights.
import type { Correction } from './naruteoBuildingFix';
export const resolvedData:Record<string,Correction & {site:string;before:number;aux:[number,string,number][];attrs:[number,string,number,number,number][]}> = """
code+=json.dumps(result['tiles'],ensure_ascii=False,separators=(',',':')).replace('],[','],\n[')+';\n'
generated('resolvedEstatesData.ts',code)
