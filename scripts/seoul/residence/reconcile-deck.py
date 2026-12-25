"""Foreon street level under the apartment courtyards. Reproduce after reconcile-estates.py.
Read only unless --write is specified. No imagery or private feature data in runtime.
"""
from pathlib import Path
import json,hashlib,sys,math
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
import numpy as np,shapely as sh
from spatial import terrain,near_files,read
from bld_tiles import items

out=Path("refs/residence")
prior=read('refs/street-review/bld-estates.json')
resolved=read(out/'reconcile-buildings.json')
q=read(out/'reconcile-deck-dem.json')
captures=read('refs/roadview/residence/captures.json')
observations={}
for obj in captures.values():
 for n in obj['points']:
  if n not in (6,24,105,106,107,108):continue
  assert len(obj['shots'])>=8 and q['view'][str(n)]['id']==obj['id']
  observations[n]={k:obj[k] for k in ('id','title','photodate','lon','lat','altitude','camera_angle')}
assert len(observations)==6
result=dict(tiles={},buildings=[],updated=[],removed=[],solids=[],observations=observations)
tiles=result['tiles']
def ref(n):return q['grids'][str(n)]
def origin(n):
 w=ref(n)['w'];return np.array([w['x'],w['z']])
def xy(n,s,d):
 g=ref(n);return origin(n)+s*np.array(g['v'])+d*np.array(g['d'])
def sd(n,p):return (np.array(p)-origin(n))@np.array([ref(n)['v'],ref(n)['d']]).T
def strip(n,A,B,D,E):return [xy(n,s,d) for s,d in [(A,D),(A,E),(B,E),(B,D)]]
def quantize(pts):return np.round(np.rint(np.array(pts).reshape(-1,2)*20)/20,2)
def rows(k):return (json.loads(l)for l in Path(k).open(encoding='utf8'))
def vec(p):return [round(float(x),2) for x in np.array(p).reshape(-1)]
def shape(r):return sh.Polygon(np.array(r['pts']).reshape(-1,2))
def footprint(s):return sh.Polygon(np.array(s).reshape(-1,2))
def source(path):
 path=Path(path);result.setdefault('sha256',{})[path.as_posix()]=hashlib.sha256(path.read_bytes()).hexdigest()
 return path
ngii={}
current=[]
original={}
removed={(a['key'],a['index']) for raw in [prior,resolved,read('refs/street-review/bld-retired.json')] for a in raw['removed']}
for key,digest in [('1_-3','d739c4ae'),('2_-3','26e70862')]:
 p=resolved['tiles'][key]
 base=source('public/seoul-bld/'+key+'.bin')
 assert digest==hashlib.sha1(base.read_bytes()).hexdigest()[:8]==p['digest']
 tiles[key]=dict(before=p['before']+len(p['add']),digest=digest,hide=[],add=[],attrs=[])
 for row in items(key):
  if (key,row[1]) in removed:continue
  original[key,row[1]]=row
 for r in rows(source('data/seoul/rapid/ngii/'+key+'.ndjson')):
  ngii[r['id']]=r
for b in prior['buildings']+resolved['buildings']:
 if b['key'] in tiles:current.append((b['key'],b['index'],shape(b)))
for (k,i),r in original.items():
 if (k,i) not in [('1_-3',1197),('2_-3',294)]:current.append((k,i,r[7]))
register=list(rows(source('refs/rapid/register/1174010600.ndjson')))
def building(key,site,fromPoint,pts,height,why,*,ng='',label='',row=None,visible=False,road=0):
 if ng:
  entity=ngii['B0010000000'+ng]
  assert entity['bj']=='1174010600'
  surveyed=quantize(entity['r'][0])
  if pts is None:pts=surveyed
 else:entity=None
 if row is not None:
  raw=original[key,row]
  pts=raw[8].reshape(-1,2)
  assert np.array_equal(quantize(pts),surveyed)
 if label:
  titles=[a for a in register if a['dongNm']==label and a['bun']==('0642' if label=='강동중앙도서관' else '0633')]
  assert len(titles)==1
  title=titles[0]
  if height is None:height=title['heit']
  floors=title['grndFlrCnt']
 else:floors=1;title=None
 pts=quantize(pts)
 geo=sh.Polygon(pts)
 assert geo.area>10 and geo.is_valid
 if title:
  match=geo.area/title['archArea']
  assert .90<match<(1.34 if label=='강동중앙도서관' else 1.075)
 assert key=='_'.join(str(int(math.floor(j/1000)))for j in np.mean(pts,axis=0))
 t=tiles[key]
 if row==None:
  index=t['before']+len(t['add'])
  t['add'].append([0,floors,height,vec(pts)])
 else:index=row
 assert all(abs(qt)<1500 for qt in np.array(pts).reshape(-1,2)[0]-np.array([1500,-2500]))
 t['attrs'].append([index,site,floors,height,int(visible)])
 result['updated' if row!=None else 'buildings'].append(dict(key=key,index=index,site=site,dong=0,floors=floors,height=height,
    pts=vec(pts),area=round(geo.area,2),registerKey=str(title['mgmBldrgstPk']) if title else None,
    ngii=entity and entity['id'],sourceFootprint=entity and entity['a'],register=title and title['dongNm'],
    registerArea=title and title['archArea'],registerHeight=title and title['heit'],front=road,
    sourceDescription=why,shapeInferred=not ng,exposedHeightInferred=visible,views=fromPoint))
 current.append((key,index,geo))
 return pts

W='1_-3';E='2_-3';site='올림픽파크포레온 '
building(W,'강동중앙도서관',[6,105],None,None,
 'Existing SBLD outline includes low service shoulder and entrance retaining wall. OSM w1428384220 main footprint only. Sign visible in #105 284°, #6 284°.',
 ng='SKLHI8',label='강동중앙도서관',row=1197,road=2)
gym=building(E,site+'종합체육시설-2',[6,105,106],None,None,
 'Existing NGII and OSM w1428384204, SPORTS COMPLEX at south corner. Two registered ground floors plus two underground.',
 ng='SK8HV8',label='종합체육시설-2',row=294,road=4)
lounge=building(W,site+'경로당-2',[6,106],None,8.94,
 'Ground level under GOLDEN LOUNGE is the common podium. #106 104° x392…747. Raised exposure is added to the register height above the terrace.',
 ng='RHEXID',label='경로당-2',visible=True,road=2)
club=building(E,site+'명일로 북측 부속동',[24,107],None,8.87,
 'NGII BDK007. Reflective ribbon in white surround above exposed lower floor at #107 060°. Sports annex title plausible but not certain, so no name sign.',
 ng='RHEYC8',visible=True,road=2)
w=building(W,site+'양재대로84길 기단',[6,105,106],strip(6,-87,49.1,17.9,20.21),4.98,
 'Street skin only. Top and frontage inferred from alignment below 202,203 and lounge to south side of sports centre. Behind rail is terrace, not an extra residential unit.',
 visible=True,road=3)
lib=next(b for b in resolved['buildings'] if b.get('unit')=='작은도서관-5')
contour=np.array(lib['pts']).reshape(-1,2)
assert lib['key']==E and lib['index']==535
south=strip(24,-78,-6.225,15.85,18.55)
north=strip(24,8.255,59.305,15.85,18.55)
# Keep the street plane behind the library glazing. Outer jambs match its side returns to within one SBLD unit.
south[2]=xy(24,-6.17,18.55)
north[1]=xy(24,8.256,18.55)
for name,poly,views in [('남측',south,[24,108]),('북측',north,[24,107])]:
 building(E,site+'명일로 '+name+' 기단',views,poly,5.24,
  'Continuous street terrace. Extents and back surfaces inferred between NGII boundaries. Foreground covered passage under southern end; north side faces a long bench.',
  visible=True,road=3)
def solid(n,title,s0,s1,d0,d1,*,overhead=False):
 result['solids'].append(dict(name=title,frame=n,s=[s0,s1],d=[d0,d1],pts=vec(strip(n,s0,s1,d0,d1)),overhead=overhead,inferred=True))
solid(6,'보행교',41.93,46.59,-24.8,17.9,overhead=True)
solid(6,'서측 교각',43.64,44.88,-12.09,-10.85)
solid(6,'동측 교각',43.64,44.88,16.32,17.56)
solid(6,'강동중앙도서관 경사 기단',3.96,31.93,-15.66,-11.8)
solid(24,'보행교',-24.88,-20.76,-25.22,15.85,overhead=True)
def skew(a,b,d,e):
 return vec([xy(24,s+.274*(z-12.53),z)for s,z in [(a,d),(a,e),(b,e),(b,d)]])
result['solids'][-1]['pts']=skew(-24.97,-20.69,-25.22,15.85)
result['solids'][-1]['s']=[-35.39,-19.76]
result['solids'][-1]['measured']={'24/239+108/284':[-30.78,-15.96],'24/194+108/239':[-30.63,-16.07]}
solid(24,'동측 양방향 계단',-36.42,-9.22,7.59,9.84)
solid(24,'동측 교각',-23.51,-22.13,11.84,13.22)
solid(24,'서측 계단',-46.12,-30.2,-16.32,-14.08)
solid(24,'서측 승강기',-42.35,-38.73,-25.56,-22.44)
solid(24,'서측 교각',-31.51,-29.89,-16.84,-15.22)
solid(24,'긴 벤치',21.85,41.4,11.9,13.04)
solid(6,'서측 교대',41.30,47.22,-26.75,-21.71)
solid(24,'서측 상부 보행교 끝 기둥',-33.59,-32.19,-24.85,-23.45)
solid(24,'승강기 통로',-38.99,-34.72,-25.44,-22.56,overhead=True)
solid(24,'서측 계단 중간 지지대',-40.5,-39.68,-15.61,-14.79)
issues=[]
for r in result['updated']+result['buildings']+result['solids']:
 p=shape(r);r['driveOverlap']=0.;r['pavementOverlap']=0.
 for k,i,geo in current:
  if (k,i)==(r.get('key'),r.get('index')):continue
  if geo.intersects(p) and p.intersection(geo).area>.001:issues.append((r.get('site',r.get('name')),k,i,p.intersection(geo).area))
 for tile in near_files(*p.centroid.coords[0],200):
  tr,cl=terrain(tile)
  for j in tr.query(p):
   q=tr.geometries[j].intersection(p)
   if q.area>0:r['pavementOverlap' if cl[j]==2 else 'driveOverlap']+=round(q.area,3)
 if r['driveOverlap']>0 and not r.get('overhead'):issues.append((r,'road'))
 print(r.get('site',r.get('name')),r.get('index'),r['driveOverlap'],r['pavementOverlap'])
assert not issues,issues
out.joinpath('reconcile-deck.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by scripts/seoul/residence/reconcile-deck.py. Do not edit the row order.
import type {Correction} from './naruteoBuildingFix';
export const deckData:Record<string,Correction & {before:number;attrs:[number,string,number,number,number][]}> = """
code+=json.dumps(tiles,ensure_ascii=False,separators=(',',':')).replace('],[','],\n[')+';\n'
code+="export const deckSolids:number[][] = "+json.dumps([s['pts']for s in result['solids']],separators=(',',':')).replace('],[','],\n[')+';\n'
code+="export const deckOverhead:number[] = "+json.dumps([i for i,r in enumerate(result['solids']) if r['overhead']])+';\n'
target=Path('src/character/world/seoul/resolvedEstatesDeckData.ts')
if '--write' in sys.argv:target.write_text(code,'utf8')
else:assert target.read_text('utf8')==code,'Run with --write for intentional changes.'
