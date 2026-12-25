"""Local Maplexi correction from NGII vector footprints and MOLIT building titles. Run from project root."""
import hashlib
import numpy as np,json,math,struct
from pathlib import Path
from shapely import Polygon,Point
x0=(127.0128312-127.115)*111320*math.cos(math.radians(37.5025))
z0=-(37.5102372-37.5025)*110574
origin=Point(x0,z0)
tiles=['-10_-1','-9_-1','-9_-2','-10_-2']
from bld_tiles import items,generated
new={}
for key in tiles:
 for a in map(json.loads,Path('data/seoul/rapid/ngii/'+key+'.ndjson').read_text('utf8').splitlines()):
  if a['k']!='BDK007' or a['bj']!='1165010600' or not a.get('an') or len(a['an'])!=4 or not a['an'][:3].isdigit():continue
  d=int(a['an'][:3])
  p=Polygon(np.asarray(a['r'][0]).reshape(-1,2))
  if p.distance(origin)>440 or (d<101 or d>215):continue
  if d==101 and a['fl']==30:d=113
  new[d]=(key,a,p)
assert len(new)==29
root=Path('refs/street-review')
root.mkdir(exist_ok=True,parents=True)
index=json.loads(Path('public/seoul-bld/index.json').read_text('utf8'))['tiles']
survey={}
for a in map(json.loads,Path('refs/rapid/register/1165010600.ndjson').read_text('utf8').splitlines()):
 if a['bldNm']=='메이플자이' and a['dongNm'].endswith('동') and a['dongNm'][:-1].isdigit():
  assert a['useAprDay']=='20250627' and a['heit']>0
  survey[int(a['dongNm'][:-1])]=a
assert survey.keys()==new.keys()
fix={'source':'NGII BDK007 / MOLIT 1165010600 20250627 / yIxf-oWXsN6rhRu1FDFjUw 20260701',
 'camera':[x0,z0], 'tiles':{}, 'buildings':[], 'removed':[]}
# Only the demolished apartment parcels evidenced by the newer survey. One 1983 apartment across
# the road and the school are outside this replacement, as are 2101/2102 on a different estate.
for key in tiles:
 blob=Path('public/seoul-bld/'+key+'.bin').read_bytes()
 digest=hashlib.sha1(blob).hexdigest()[:8]
 assert digest==index[key][2]
 fix['tiles'][key]=dict(digest=digest,hide=[],add=[])
for d,(key,a,p) in sorted(new.items()):
 r=survey[d]
 assert a['fl']==r['grndFlrCnt'] and len(a['r'])==1 and p.is_valid
 # Reassign by arithmetic mean after quantization, the same owner rule as the live stream.
 points=np.round(np.asarray(a['r'][0]).reshape(-1,2)*20).astype('int32')
 x,z=points.mean(axis=0)/20
 target=f'{math.floor(x/1000)}_{math.floor(z/1000)}'
 ts=fix['tiles'][target]
 pts=(points/20).reshape(-1).tolist()
 row=dict(key=target,index=index[target][0]+len(ts['add']),dong=d,floors=a['fl'],height=r['heit'],
    pts=pts,ngiiId=a['id'],ngiiAlias=a['an'],ngiiTile=key,registerId=str(r['mgmBldrgstPk']),
    footprintArea=round(p.area,2),registerArea=r['archArea'],inferredDong=d==113)
 fix['buildings'].append(row)
 ts['add'].append([d,a['fl'],r['heit'],pts])
osm=[]
for key in tiles:
 for feature in map(json.loads,Path('data/seoul/rapid/osm/'+key+'.ndjson').read_text('utf8').splitlines()):
  if feature['t'].get('building')!='apartments':continue
  polygon=Polygon(np.asarray(feature['r'][0]).reshape(-1,2))
  if polygon.distance(origin)<530:osm.append((polygon,feature))
for row in fix['buildings']:
 p=Polygon(np.asarray(row['pts']).reshape(-1,2))
 checks=[(round(w.intersection(p).area/p.area,4),item['id'],item['t'].get('name')) for w,item in osm if w.intersection(p).area>10]
 row['osmChecks']=sorted(checks,reverse=True)
 row['areaDelta']=round(row['footprintArea']/row['registerArea']-1,4)
 assert row['osmChecks'] and row['osmChecks'][0][2]==str(row['dong'])
vw={}
for key in tiles:
 for a in map(json.loads,Path('data/seoul/rapid/vw/'+key+'.ndjson').read_text('utf8').splitlines()):
  if a['pnu'][10:] not in ('100580022','100580024','100580016','100600003','100600006','100600007'):continue
  p=Polygon(np.asarray(a['r'][0]).reshape(-1,2))
  if p.area>1:vw[a['id']]=(a,p)
# Fail closed when a new tile changes the old row shape or property record.
skip={'-10_-1':[319,320,323],'-9_-1':[1392,1394,1395,1398,1399],'-9_-2':[1481,1482,1485,1486],
      '-10_-2':[226,227,228,229,230,238,239]}
for key in tiles:
 for _,j,name,k,fl,h,y,p,seq in items(key):
  if p.distance(origin)>600:continue
  overlap={d:round(w.intersection(p).area,3) for d,(_,_,w) in new.items() if w.intersects(p)}
  if j not in skip[key]:
   assert sum(overlap.values())<.001,(key,j,overlap)
   continue
  a,w=min(vw.values(),key=lambda row:row[1].centroid.distance(p.centroid))
  assert p.centroid.distance(w.centroid)<2 and w.intersection(p).area>.75*p.area,(key,j,a['pnu'])
  near=min(w.distance(p) for _,_,w in new.values())
  assert overlap or (name in ('신반포아파트','녹원한신아파트') and y<2000) or near<.05
  fix['removed'].append(dict(key=key,index=j,name=name,dong=a['dong'],pnu=a['pnu'],pts=seq.reshape(-1).round(2).tolist(),
                            overlap=overlap,distance=round(near,3),gisId=str(a['id']),year=int(y)))
  fix['tiles'][key]['hide'].append(j)
for key in skip: assert skip[key]==fix['tiles'][key]['hide']
fix['minClearance']=round(min(a.distance(b)for i,(_,_,a) in new.items() for j,(_,_,b) in new.items()if i>j),3)
assert fix['minClearance']>0
(root/'bld-corrections.json').write_text(json.dumps(fix,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by scripts/seoul/street-review/bld-maple.py. NGII building footprints + MOLIT GIS/titles.
// 메이플자이 사용승인 2025-06-27. 지형도 별칭 101동 중복 1건은 층수 대조로 113동 추정, 표기 제외.
type Revision = { digest: string; hide: number[]; add: [dong: number, floors: number, height: number, pts: number[]][] };
export const naruteoData: Record<string, Revision> = """
code+=json.dumps(fix['tiles'],separators=(',',':')).replace('],[','],\n[')+';\n'
generated('naruteoBuildingsData.ts',code)
print('Corrected',len(new),'removed',len(fix['removed']),'min separation',fix['minClearance'])
