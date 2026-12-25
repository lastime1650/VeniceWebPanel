"""Reconnect orphaned register titles to address-bearing raw NGII survey data.
Reads local archives only. This full scan must use RENDER_LANE=batch.
"""
from pathlib import Path
from collections import Counter,defaultdict
import hashlib,math,json,struct,re,runpy,sys,os,unicodedata
import numpy as np,shapely as sh

sys.dont_write_bytecode=True
root=Path('refs/residence')
out=root/'city'
rapid=Path('data/seoul/rapid')
def read(path):return json.loads(path.read_bytes())
def dump(name,value):(out/('locator-'+name+'.json')).write_text(json.dumps(value,ensure_ascii=False,separators=(',',':'))+'\n','utf8')
def day(r):return str(r.get('ymd')or'').replace('-','')[:8]
def bounds(s):
 s=re.sub(r'[(),·.ㆍ_\- ]','',unicodedata.normalize('NFKC',str(s or '')).casefold())
 for a,b in [('아파트',''),('공동주택',''),('주상복합',''),('공사중',''),('apt',''),('에스케이','sk'),('아이파크','ipark'),('이편한세상','e편한세상'),('뷰','view'),('포레스트','forest'),('디엠씨','dmc'),('디지털미디어시티','dmc'),('더샵','thesharp'),('엘에이치','lh')]:s=s.replace(a,b)
 return s
def addr(r):
 a=re.search(r'\s([^\s]+(?:길|로|가))\s+(\d+)(?:-(\d+))?(?:$|\s|,|\()',str(r or '').strip())
 return [a[1],int(a[2]),int(a[3]or 0)]if a else []
def pnu(code,t):return code+('2'if t['platGbCd']=='1'else'1')+t['bun']+t['ji']if t['bun']!='0000'else None
def calc(r):
 c=np.asarray(r['r'][0]).reshape(-1,2);p=sh.Polygon(c)
 return [round(u,2)for u in p.centroid.coords[0]],round(p.area,2)
def normalized_block(s):
 m=re.fullmatch(r'(?:제)?0*([1-9]\d{0,3})(?:동)?',str(s or '').replace(' ',''))
 return str(int(m[1])) if m else None
def blocks(s):
 return list(dict.fromkeys(re.findall(r'(?<!\d)0*([1-9]\d{0,3})\s*동(?:$|[\s(,)·/\-])',str(s or ''))))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def stamps(files):
 return {str(p).replace('\\','/'):sha(p) for p in files}

if __name__=='__main__':
 # render-lock.mjs consumes RENDER_LANE and clears it before spawning Python.
 d=read(root/'reconcile-disposition.json')
 selected={r['pk']:r for r in d['rows']if r['category']=='noCoordinate'}
 city=read(root/'reconcile-city.json')
 T={r['pk']:r for r in city['records']if r['pk']in selected}
 assert len(T)==len(selected)==604 and all(t['status']=='noCoordinate' for t in T.values())
 requestedBJs={r['bj']for r in T.values()}
 sources=[root/'reconcile-city.json',root/'reconcile-disposition.json']
 titles={}
 allpk=defaultdict(set)
 # Only local title extracts. Use the register street, number and subnumber,
 # never a raw match between two strings that both happen to contain '101'.
 for code in sorted(requestedBJs):
  path=Path('refs/rapid/register')/(code+'.ndjson');sources.append(path)
  for line in path.open('rb'):
   if not '아파트'.encode() in line:continue
   t=json.loads(line);pk=str(t['mgmBldrgstPk'])
   if pk not in T:continue
   row=T[pk]
   assert code==row['bj'] and pnu(code,t)==row['parcel'] and t['useAprDay']==row['approved']
   row.update(gu=selected[pk]['gu'],address=(t.get('newPlatPlc')or'').strip(),parcelName=(t.get('platPlc')or'').strip(),street=addr(t.get('newPlatPlc')),hh=t.get('hhldCnt'),use=t.get('etcPurps'),permit=t.get('pmsDay'),start=t.get('stcnsDay'))
   row['block']=normalized_block(row['number'])
   titles[pk]=row
 assert set(titles)==set(T)
 streetKeys={(t['bj'][:5],t['street'][0])for t in T.values()if t['street']}
 numbers={(t['bj'],*t['street'][1:])for t in T.values()if t['street']}
 requestedParcels={r['parcel'] for r in T.values()if r['parcel']}
 siteNames={(t['bj'],bounds(t['site']))for t in T.values()if t['site']}
 districtCodes={k for k,_ in streetKeys}
 peers=defaultdict(set)
 aliases=defaultdict(set)
 # Crosswalk built from other parcels on the same road. Never infer a road
 # code solely from the parcel being evaluated or a title with the same name.
 for path in sorted(Path('refs/rapid/register').glob('*.ndjson')):
  code=path.stem
  if code[:5]not in districtCodes:continue
  for line in path.open('rb'):
   t=json.loads(line)
   if t['mainAtchGbCd']!='0':continue
   a=addr(t.get('newPlatPlc'))
   if not a or (code[:5],a[0])not in streetKeys:continue
   parcel=pnu(code,t)
   if not parcel or parcel in requestedParcels:continue
   aliases[parcel].add(tuple(a))
   if not t['useAprDay'] or not t['archArea'] or not t['grndFlrCnt']:continue
   peers[parcel].add((t['useAprDay'],t['grndFlrCnt'],round(t['archArea'],1)))
 print('titles',len(titles),'street',len(streetKeys),'controls',len(peers),flush=True)
 # GIS parcel shapes, and exact survey links for street-code controls.
 g=defaultdict(list);xref=defaultdict(set);gisfiles=set();controlPolygons=defaultdict(list)
 expr=re.compile(rb'"pnu"\s*:\s*"(\d{19})"')
 for path in sorted((rapid/'vw').glob('*.ndjson')):
  for line in path.open('rb'):
   m=expr.search(line)
   if not m:continue
   p=m[1].decode()
   if p not in requestedParcels and p not in peers:continue
   r=json.loads(line)
   if p in requestedParcels and r.get('r'):
    center,area=calc(r)
    g[p].append(dict(tile=path.stem,id=r['id'],uf=r.get('u'),date=day(r),nm=r.get('nm'),an=r.get('dong'),floors=r.get('fl'),height=r.get('h'),archArea=r.get('ba'),area=area,center=center))
    gisfiles.add(path)
   if p not in peers or not r.get('u') or len(aliases[p])!=1:continue
   if not any(f==r.get('fl') and d==day(r) and abs(a-(r.get('ba')or -1))<.2 for d,f,a in peers[p]):continue
   a=next(iter(aliases[p]))
   q=sh.Polygon(np.asarray(r['r'][0]).reshape(-1,2)) if r.get('r') else None
   if q is None or not q.is_valid or q.area<30:continue
   xref[r['u']].add((p,*a))
   controlPolygons[p[:10],a[1],a[2]].append((p,a[0],r['id'],r['fl'],q))
 print('GIS',len(g),'controls',len(xref),flush=True)
 raw=runpy.run_path(str(Path(__file__).with_name('locator-address.py')))
 A=raw['arr'];de=raw['de']
 # Only accept a road code where the survey object, register and GIS all
 # describe the same control premises, jurisdiction and full house number.
 controls=defaultdict(set)
 ngAddr={};controlAddrs={}
 for i in np.flatnonzero((A['RDNM']!=b' '*50)&(A['BONU']!=b'0         ')):
  row=A[i]
  bj=de(row,'BJCD')
  if bj[:5]not in districtCodes:continue
  code=de(row,'RDNM')
  if not code:continue
  no=int(de(row,'BONU')or 0);sub=int(de(row,'BUNU')or 0)
  uid=de(row,'UFID')
  if uid in xref and len(xref[uid])==1:
   parcel,road,m,s=next(iter(xref[uid]))
   if bj==parcel[:10]and (no,sub)==(m,s):controls[bj[:5],road,code].add((parcel,no,sub,uid))
  if (bj,no,sub)in controlPolygons:controlAddrs[uid]=[bj,no,sub,code]
  if bj in requestedBJs and ((bj,no,sub)in numbers or de(row,'KIND')=='BDK003'):
   ngAddr[uid]=[code,no,sub]
 # UFID from GIS and NGII are version-specific. Cross-grow the controls by
 # matched legal district, house number and a measured outline in both layers.
 for path in sorted((rapid/'ngii').glob('*.ndjson')):
  for line in path.open('rb'):
   m=re.search(rb'"id":\s*"([^"]+)"',line[-70:])
   if m is None:continue
   uid=m[1].decode()
   if uid not in controlAddrs:continue
   r=json.loads(line)
   bj,no,sub,code=controlAddrs[uid]
   if r['bj']!=bj:continue
   p=sh.Polygon(np.asarray(r['r'][0]).reshape(-1,2))
   if p.is_empty or not p.is_valid or p.area<30:continue
   votes=set()
   for parcel,road,gi,f,q in controlPolygons[bj,no,sub]:
    if r['fl']!=f or abs(p.area/q.area-1)>.12 or p.centroid.distance(q.centroid)>1.25:continue
    if p.intersection(q).area/max(p.area,q.area)<.9:continue
    votes.add((parcel,road))
   if len(votes)==1:
    parcel,road=next(iter(votes))
    controls[bj[:5],road,code].add((parcel,no,sub,uid))
 for t in T.values():
  if not t['street']:continue
  candidates=[]
  for (gu,name,code),st in controls.items():
   if (gu,name)!=(t['bj'][:5],t['street'][0]):continue
   cnt=len(set(e[1:3]for e in st));sample=sorted(st)
   candidates.append(dict(code=code,distinct=cnt,sample=sample[:4]))
  t['crosswalk']=sorted(candidates,key=lambda r:-r['distinct'])
  if len(candidates)==1 and candidates[0]['distinct']>=2:t['code']=candidates[0]['code']
 print('road code votes',len(controls),sum('code'in r for r in T.values()),'DBF',len(ngAddr),flush=True)
 # Exact aliases, house number candidates and block-number candidates.
 ng=[];ufids={x['uf']for rows in g.values()for x in rows}
 targetedNum={(t['bj'],t['block'])for t in T.values()if t['block']}
 indexedFiles=set()
 for path in sorted((rapid/'ngii').glob('*.ndjson')):
  for line in path.open('rb'):
   r=json.loads(line)
   bj=r.get('bj');uid=r['id']
   if bj not in requestedBJs and uid not in ufids:continue
   nr=block=normalized_block(r.get('an'))
   nums=[nr]if nr else blocks(r.get('an'))
   exact=ngAddr.get(uid)
   if not(uid in ufids or exact and (bj,*exact[1:])in numbers or
         any((bj,a)in targetedNum for a in nums) or (bj,bounds(r.get('nm')))in siteNames or
         r.get('k')=='BDK003' or (r.get('fl')or 0)>=8):continue
   if r.get('a',0)<35 and uid not in ufids:continue
   center,area=calc(r)
   ng.append(dict(uf=uid,tile=path.stem,bj=bj,name=r.get('nm'),an=r.get('an'),numbers=nums,address=exact,
     kind=r.get('k'),floor=r.get('fl'),center=center,area=area))
   indexedFiles.add(path)
 print('survey',len(ng),flush=True)
 # Register each OSM house and independently numbered way in local metres.
 # Raw tags supplement rapid/osm; the latter omits addr:* fields.
 streets={(t['street'][0],str(t['street'][1])+('-'+str(t['street'][2]) if t['street'][2]else ''))for t in T.values()if t['street']}
 tags={};footprints={};seen=set()
 meridian=111320*math.cos(math.radians(37.5025))
 for path in sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson')):
  for line in path.open('rb'):
   if not(b'"addr:street"'in line or b'"landuse":"residential"'in line or b'"building":"apartments"'in line):continue
   b=json.loads(line);t=b.get('tags',{});uid=b['type'][0]+str(b['id'])
   if uid in seen:continue
   key=(t.get('addr:street'),t.get('addr:housenumber'))
   byAddr=key in streets
   if not byAddr and not (t.get('landuse')=='residential' and t.get('name')):continue
   pts=b.get('geometry')
   if b['type']=='node':
    if not byAddr:continue
    p=sh.Point((b['lon']-127.115)*meridian,(37.5025-b['lat'])*110574)
   elif b['type']=='way' and pts and len(pts)>=4:
    p=sh.Polygon([((v['lon']-127.115)*meridian,(37.5025-v['lat'])*110574)for v in pts])
    if p.is_empty:continue
   else:continue
   tags[uid]=dict(source=path.stem,name=t.get('name'),addr=list(key),landuse=t.get('landuse'),byAddress=byAddr,
    building=t.get('building'),h=t.get('height'),levels=t.get('building:levels'),center=[round(j,2)for j in p.centroid.coords[0]],area=round(p.area,2))
   seen.add(uid)
 for path in sorted((rapid/'osm').glob('*.ndjson')):
  for line in path.open('rb'):
   if b'"apartments"'not in line and b'"name"'not in line:continue
   o=json.loads(line);t=o['t'];uid=o['id']
   if o.get('part')or not o.get('r'):continue
   if not(t.get('building')=='apartments' or normalized_block(t.get('name')) or uid in tags):continue
   center,area=calc(o)
   footprints[uid]=dict(tile=path.stem,center=center,area=area,name=t.get('name'),levels=t.get('building:levels'),height=t.get('height'),date=t.get('start_date'),building=t.get('building'))
 print('OSM references',len(tags),'OSM footprints',len(footprints),flush=True)
 dump('scan',dict(records=list(T.values()),gis=g,ngii=ng,osm=tags,footprints=footprints,
  sha256=stamps([*sources,raw['F'],*sorted(gisfiles),*sorted(indexedFiles)])))
