"""Strict title correction for modern NGII apartment footprints already present in SBLD."""
import runpy
globals().update({k:v for k,v in runpy.run_path('scripts/seoul/residence/expansion-extra.py').items()if not k.startswith('_')})
X=read(base/'expansion-extra.json')
def selected(r):
 if r['site']in ['래미안 원베일리','서울은평뉴타운 디에트르 더 퍼스트','힐스테이트 장승배기역','은평자이더스타','마곡엠밸리17단지']:return 'separate'
 if r['height']<r['floors']*2.35 or not r['area']:return 'height'
 if not r['ng']or not r['bld']:return 'missing'
 g=r['ng'][0];b=r['bld'][0]
 if g['num']!=str(r['dong'])+'동'or g['bj']!=r['bj']or g['k']!='BDK003':return 'dong'
 if not g['name']:return 'name'
 if not b['ng'][0]or b['ng'][1]!=g['id']or min(b['ng'][0])<.98:return 'shape'
 if abs(g['scale']-1)>.21 or min(g['ratio'])<.18 or max(g['ratio'])<.39:return 'area'
 if g['fl']!=r['floors']and r['levels']!=str(r['floors']):return 'floors'
 if b['year']==int(r['date'][:4]) and abs(b['h']-r['height'])<.1 and b['fl']==r['floors']:return 'ok'
 return 'eligible'

count=Counter(a['title'] for a in X)
decisions=[]
for r in X:
 result=selected(r)
 if result=='eligible'and count[r['title']]>1:result='compound'
 decisions.append(dict(site=r['site'],dong=r['dong'],osm=r['osm'],title=r['title'],result=result))
cases=[r for r,d in zip(X,decisions)if d['result']=='eligible']
project={q['osm']:q for q in ind}
@lru_cache(18)
def boundary(k,w):
 for line in Path('data/seoul/region/osm-tiles/'+k+'.ndjson').read_text('utf8').splitlines():
  if '"landuse":"residential"'not in line:continue
  a=json.loads(line)
  if a['id']==w:return Polygon([local(q['lon'],q['lat'])for q in a['geometry']])
 raise ValueError(w)
before={}
for f in ['refs/residence/reconcile-buildings.json',*['refs/street-review/bld-'+p+'.json'for p in ('corrections','estates','retired','taebong')]]:
 a=read(f)
 for b in a.get('removed',[])+a.get('attributes',[]):before[b['key'],b['index']]=True
def xyz(row):return [row[0],row[1]]
def pts(p):return np.asarray(p.exterior.coords[:-1]).reshape(-1).round(2).tolist()
extract=[];omit=Counter()
for r in sorted(cases,key=lambda d:d['bld'][0]['key']):
 b,g=r['bld'][0],r['ng'][0]
 key,i=b['key'],b['index']
 raw=next(o for o in load('bld',key)[1] if o[1]==i)
 p=raw[7]
 actor=project[r['osm']]
 shell=boundary(actor['shellTile'],r['way'])
 if (key,i)in before or not p.is_valid or not shell.contains(p.centroid):omit['site']+=1;continue
 if len([c for c in r['ng']if c['num']==g['num']and c['k']=='BDK003'])!=1:omit['multipart']+=1;continue
 if r['year'].isdigit()and abs(int(r['year'])-int(r['date'][:4]))>3:omit['date']+=1;continue
 if b['year']>int(r['date'][:4]):omit['newer']+=1;continue
 if g['fl']!=r['floors']and abs(g['fl']-r['floors'])>2 and g['fl']!=1:omit['floorMismatch']+=1;continue
 hit=[];remove=[]
 for z,q,o in overlaps(p,'bld',.001):
  if o[0]==key and o[1]==i or tuple(xyz(o))in before:continue
  if q.intersection(p).area<=.001:continue
  old=dict(key=o[0],index=o[1],name=o[2],year=int(o[6]),floors=int(o[4]),area=round(q.area,3),ratio=z)
  vw=overlaps(q,'vw')
  if vw:
   vol,vwShape,v=vw[0]
   pnu=v['pnu']
   old.update(pnu=pnu,gisId=v['id'],gisOverlap=vol[0],boundaryShare=round(q.intersection(shell).area/q.area,4))
   if vol[0]>.94 and o[6]<2017 and pnu.startswith(r['bj'])and pnu not in docs(r['bj'])[1] and old['boundaryShare']>.99 and not any(vol[0]>.4 and x['k']!='BDK007'for vol,shape,x in overlaps(q,'ngii')):
    old.update(reason='대장상 소멸 지번, 현행 동 경계 내부 구형 GIS 건물 중첩, 현행 개별 NGII 대응 없음',site=r['site'],pts=pts(q))
    remove.append(old)
    continue
  hit.append(old)
 item=dict(site=r['site'],dong=r['dong'],way=r['way'],legalDong=r['bj'],osmId=r['osm'],osmOverlap=g['ratio'],osmLevels=r['levels'],osmYear=r['year'],ngiiId=g['id'],ngiiAlias=g['num'],ngiiName=g['name'],ngiiFloors=g['fl'],surveyScale=g['scale'],shapeAgreement=b['ng'][0],registerId=r['title'],registerArea=r['area'],parcel=r['parcel'],date=r['date'],height=r['height'],floors=r['floors'],key=key,index=i,oldKind=b['kind'],oldSite=b['name'],oldHeight=b['h'],year=b['year'],oldFloors=b['fl'],pts=pts(p))
 extract.append(dict(item=item,intersections=hit,retire=remove))
print('cases',len(cases),'remaining',len(extract),'blocked',sum(bool(t['intersections']) for t in extract),'old',sum(len(t['retire'])for t in extract),omit)
(base/'expansion-eligible.json').write_text(json.dumps(dict(cases=extract,decisions=decisions,omissions=omit),ensure_ascii=False,separators=(',',':')),'utf8')
