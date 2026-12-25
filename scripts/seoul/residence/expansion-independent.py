"""Find potential post-2020 estates even without a BDK007 shape. No write to map inputs."""
import sys,math,json,re,struct
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np,shapely as sh
sys.path[:0]=['scripts/seoul/infrastructure']
from spatial import local,seoul
from shapely import Polygon,Point,STRtree
def read(p):return json.loads(Path(p).read_text('utf8'))
def norm(s):
 s=re.sub('아파트|공사중|[ ]|예정|[()·.-]','',str(s or '').lower())
 return s.replace('view','뷰').replace('에스케이','sk').replace('이편한세상','e편한세상')
def num(s):
 m=re.fullmatch(r'(?:제)?(\d{1,4})동?',str(s or '').strip())
 return int(m[1])if m else None
shells=[];seen=set()
def estate_bounds():
 paths=sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson'))
 for f in paths:
  with f.open(encoding='utf8')as src:
   for line in src:
    if '"landuse":"residential"' not in line:continue
    b=json.loads(line)
    if b.get('type')!='way' or len(b.get('geometry',[]))<4:continue
    p=Polygon([local(t['lon'],t['lat']) for t in b['geometry']])
    if not p.is_valid or p.area<1000:continue
    yield p,b,f.stem

for p,b,k in estate_bounds():
 if b['id']in seen or not b['tags'].get('name'):continue
 shells.append((p,b['id'],k,b['tags']['name']))
 seen.add(b['id'])
sIndex=STRtree([o[0]for o in shells])
title=defaultdict(list)
for f in sorted(Path('refs/rapid/register').glob('*.ndjson')):
 with f.open(encoding='utf8')as file:
  for line in file:
   if '아파트' not in line or '공동주택' not in line:continue
   q=json.loads(line)
   if q['mainPurpsCdNm']!='공동주택' or (q['useAprDay']or'')<'20210101' or not q['bldNm']or not q['bldNm'].strip()or not num(q['dongNm'])or q['grndFlrCnt']<2:continue
   title[norm(q['bldNm'])].append(dict(site=q['bldNm'].strip(),bj=f.stem,dong=num(q['dongNm']),height=q['heit'],floors=q['grndFlrCnt'],title=str(q['mgmBldrgstPk']),date=q['useAprDay'],area=q['archArea']))
print('titles',sum(map(len,title.values())),'estates',len(shells),flush=True)
raw=[];source=Path('public/seoul-bld')
for key in read(source/'index.json')['tiles']:
 blob=(source/(key+'.bin')).read_bytes()
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 r=np.frombuffer(blob,'<u4',n+1,32);v=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 pts=np.frombuffer(blob,'<i2',2*nv,40+(n+nr)*4).reshape(-1,2)*.05+[x,z]
 b=40+(n+nr+nv)*4;extra=(n*2+3)&~3
 y=np.frombuffer(blob,'<u2',n,b+3*extra)
 h=np.frombuffer(blob,'<u2',n,b)
 small=np.frombuffer(blob,'u1',n*8,b+4*extra).reshape(n,8)
 for j in np.where((small[:,0]==1)|(small[:,2]>=8)|(h>=255))[0]:
  p=Polygon(pts[v[r[j]]:v[r[j]+1]])
  if p.area<50:continue
  raw.append((p if p.is_valid else p.buffer(0),key,int(j),int(small[j,2]),int(y[j]),round(h[j]*.1,1)))
rIndex=STRtree([o[0]for o in raw])
print('raw',len(raw),flush=True)
scan=read('refs/residence/expansion-scan.json')['records']
constructed={s['id']for a in scan for s in a['osm']if s['reverse']>.25}
audit=[];cnt=Counter();city=seoul();sh.prepare(city)
for path in sorted(Path('data/seoul/rapid/osm').glob('*.ndjson')):
 with path.open(encoding='utf8')as src:
  for line in src:
   if 'apartments' not in line:continue
   q=json.loads(line)
   if q['t'].get('building')!='apartments' or q['part']:continue
   p=Polygon(np.array(q['r'][0]).reshape(-1,2))
   if not p.is_valid or p.area<100:continue
   c=p.centroid
   if not city.contains(c):continue
   cnt['osm']+=1
   places=[shells[i] for i in sIndex.query(c) if shells[i][0].contains(c)]
   label=min(places,key=lambda o:o[0].area) if places else None
   d=num(q['t'].get('name')); year=str(q['t'].get('start_date',''))[:4]
   name=label[3] if label else ''
   options=title.get(norm(name),[])
   matches=[w for w in options if w['dong']==d]
   if q['id']not in constructed and not matches and not (year.isdigit() and int(year)>=2021):continue
   ov=[]
   for i in rIndex.query(p):
    w,k,j,f,y,h=raw[i];v=w.intersection(p).area
    if v/min(p.area,w.area)<.25:continue
    ov.append([round(v/p.area,4),k,j,f,y,h])
   ov.sort(reverse=True)
   credible=any(b[0]>.25 and (not b[4]or b[4]>=2017) and b[3]>=3 for b in ov)
   cnt['recent']+=1
   if credible:cnt['likelyPresent']+=1
   else:cnt['candidate']+=1
   if not credible and q['id'] not in constructed:cnt['notBDK007']+=1
   audit.append(dict(site=name,way=label[1]if label else None,shellTile=label[2]if label else None,osm=q['id'],tile=path.stem,center=[round(t,2)for t in c.coords[0]],levels=q['t'].get('building:levels'),
                     dong=d,label=q['t'].get('name'),osmYear=year,likelyPresent=credible,old=ov[:3],hasConstructionOutline=q['id']in constructed,matches=matches))
out=Path('refs/residence/expansion-independent.json')
out.write_text(json.dumps(dict(counts=cnt,records=audit),ensure_ascii=False,separators=(',',':')),'utf8')
print(cnt,flush=True)
print(Counter(a['site']for a in audit if not a['likelyPresent'] and not a['hasConstructionOutline']).most_common(35))
