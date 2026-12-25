"""Enumerate measured locations, without editing them. Run in batch lane."""
from pathlib import Path
from collections import Counter,defaultdict
import runpy
rw=runpy.run_path('scripts/seoul/residence/locator-scan.py')
globals().update({k:v for k,v in rw.items()if not k.startswith('_')})
scan=read(out/'locator-scan.json')
r=scan['records'];ng=scan['ngii'];o=scan['osm'];foot=scan['footprints']
def block(t):
 if t['block']:return t['block']
 nums=blocks(t['building'])or blocks(t['site'])
 return nums[0]if len(nums)==1 else None
def pt(r):return sh.Point(*r['center'])
def numberKey(t):
 if not t['street']:return('','')
 a,b,c=t['street']
 return a,str(b)+('-'+str(c)if c else'')
def getShape(q):
 p=sh.Polygon(np.asarray(q['r'][0]).reshape(-1,2))
 return p if p.is_valid else p.buffer(0)
def overlap(p,q):
 a=p.intersection(q).area
 return [round(a/p.area,5),round(a/q.area,5)] if p.area>0 and q.area>0 else [0,0]
def nearTiles(x,z,d=85):
 return {f'{int(a//1000)}_{int(b//1000)}' for a in [x-d,x+d]for b in [z-d,z+d]}
def osmNum(text):
 a=blocks(text)
 return a[0]if len(a)==1 else normalized_block(text)
T={t['pk']:t for t in r}
# Alternative names below are search seeds only, not proof of a title match.
aliases={
 '개포 래미안 포레스트':['개포레미안포레스트'],
 'DMC SK VIEW IPARK Foret':['DMCSKVIEW아이파크포레'],
 '마포그랑자이':['신촌그랑자이1단지','신촌그랑자이2단지','신촌그랑자이'],
 '마포자이 더 센트리지':['마포자이3차'],
 '마포프레스티지자이':['마포프레스티지자이'+str(j)+'단지'for j in [1,2,3]],
 '송파 레이크파크 호반써밋Ⅰ':['호반써밋송파레이크파크I','호반써밋송파I'],
 '송파 레이크파크 호반써밋Ⅱ':['호반써밋송파레이크파크II','호반써밋송파II'],
 '백련산해모로':['백련사해모로'],
 '북한산 두산위브':['북한산두산위브1차','북한산두산위브2차'],
 '힐스테이트 서대문포레스트':['힐스테이트홍은포레스트'],
 '독산역 롯데캐슬':['독산동롯데캐슬'],
 '노원센트럴 푸르지오':['상계역센트럴푸르지오'],
 '센트레빌 레우스 1단지':['개봉역센트레빌레우스'],
 '반포센트럴자이':['신반포센트럴자이'],
 'e편한세상 서대문':['이편한세상홍제가든플라츠'],
 '센트럴파크':['용산센트럴파크해링턴스퀘어'],
 '신내역 금강펜테리움 센트럴파크':['신내역금강펜테리옴센트럴파크'],
 '신마곡벽산블루밍':['신마곡벽산블루밍메트로'],
 '우남퍼스트빌더센트럴':['항동우남퍼스트빌더센트럴'],
 '문래 롯데캐슬':['롯데캐슬','문래동롯데캐슬'],
 '서울숲아이파크리버포레':['서울숲아이파크리버포레2차'],
 'LH서울양원1단지':['LH양원1단지'],
 '중랑숲 시티프라디움':['양원엘스타시온'],
 '양원 금호어울림 포레스트':['양원역금호어울림포레스트'],
 '보문리슈빌하우트':['보문지슈빌하우트'],
 '항동 제일풍경채 포레스트':['서울항동지구7단지제일풍경채'],
 '등촌제이스카이':['제이스카이'],
 '우장산 동문디이스트':['우장산역동문디이스트'],
 '포레나 영등포 센트럴':['포레나영등포'],
 '광진 파크 프라이빗':['파크프라이빗'],
 '북한산청호아파트':['북한산씨에이치'],
 '라르파크':['라크파크'],
 '비스타동원':['신풍역비스타동원'],
 '푸르내':['강일푸르내'],
 '힐데스하임 올림픽파크아파트':['힐데스하임'],
 '장학 파르크 한남':['파르크한남'],
 '엘림퍼스트 중곡동':['엘림퍼스트'],
 '신영지웰 에스테이트 개봉역':['신영지웰데스테이트'],
 '엘루크 방배 서리풀':['엘루크방배'],
 '송파역 마에스트로':['마에스트로'],
 '송파센텀레이크':['송파센텀레이크한양립스'],
 '조양휴캐슬':['휴캐슬'],
 'e편한세상 영등포 아델포레':['이편한세상영등포아델포레'],
}
def allNames(t):
 return {s for s in [bounds(t['site']),*(bounds(a)for a in aliases.get(t['site'],[]))]if s}
ngByID={b['uf']:b for b in ng}
byAddr=defaultdict(list);estCandidates=defaultdict(list);byBJ=defaultdict(list)
for b in ng:byBJ[b['bj']].append(b)
for uid,row in o.items():
 if row['byAddress']:byAddr[tuple(row['addr'])].append(uid)
 if row.get('name'):estCandidates[bounds(row['name'])].append(uid)
# Local OSM geometry is kept in the original archive. Only IDs and metrics
# are emitted in this review, including misses and contradictory labels.
def shapeOSM(row):
 pts=row.get('geometry')
 if not pts or len(pts)<4:return None
 q=sh.Polygon([((p['lon']-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-p['lat'])*110574)for p in pts])
 return q if q.is_valid else q.buffer(0)
estate=[]
for path in sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson')):
 for line in path.open('rb'):
  if b'"landuse":"residential"'not in line:continue
  b=json.loads(line);uid=b['type'][0]+str(b['id'])
  if uid not in o or o[uid]['source']!=path.stem:continue
  p=shapeOSM(b)
  if p is not None and p.area>650:estate.append((p,uid))
tree=sh.STRtree([x for x,k in estate])
def zones(point):
 return [estate[k][1]for k in tree.query(point,predicate='within')]
for b in ng:b['zones']=zones(pt(b))
for k,v in foot.items():v['zones']=zones(pt(v));v['num']=osmNum(v['name'])
byOSM=defaultdict(list)
for k,v in foot.items():
 if v['num']:byOSM[v['num']].append(k)
contexts={};shortlist=set();osmset=set()
for t in r:
 names=allNames(t);n=block(t);pk=t['pk'];tags=byAddr[numberKey(t)]
 ests=set(k for s in names for k in estCandidates[s]if o[k]['landuse']=='residential')
 namedaddr=set(k for k in tags if o[k]['landuse']=='residential')
 nearaddr=[pt(o[k])for k in tags]
 parcel=scan['gis'].get(t['parcel'],[])
 # A wrong floor, old house or ambiguous alias remains visible for audit.
 ctx=contexts[pk]=dict(block=n,osmAddress=tags,osmEstate=sorted(ests|namedaddr),osmTowers=[],GIS=len(parcel),
   currentGIS=[g['id']for g in parcel if g['date']==t['approved']],streetSurvey=[],numberSurvey=[],nameSurvey=[],targets=[])
 for b in byBJ[t['bj']]:
  num=bool(n and n in b['numbers'])
  tag=bounds(b['name'])or bounds(b['an'])
  sameName=bool(tag and tag in names)
  havNo=bool(t['street']and b['address'] and b['address'][1:]==t['street'][1:])
  exact=bool(havNo and b['address'][0]==t.get('code'))
  size=abs(b['area']/t['area']-1) if t['area'] else 1
  fit=t['floors']==b['floor']
  inEstate=bool((namedaddr|ests).intersection(b['zones']))
  if exact:ctx['streetSurvey'].append(b['uf'])
  if num:ctx['numberSurvey'].append(b['uf'])
  if sameName:ctx['nameSurvey'].append(b['uf'])
  if not (exact or num or sameName or havNo or inEstate):continue
  if not ((exact and (num or (not n and (fit or size<.22))or (sameName and not b['numbers'])or b['kind']=='BDK007')) or
          (num and (havNo or sameName or inEstate))or (not n and (sameName or (havNo and size<.12 and fit)))or
          (inEstate and (not n or not b['numbers'])and (fit and size<.2 or b['kind']=='BDK007')) or
          (sameName and fit and size<.13 and not b['numbers'])):continue
  score=int(num)*10+int(havNo)*4+int(exact)*6+int(fit)*2+int(sameName)*7+int(inEstate)*4+int(size<.14)*3
  ctx['targets'].append(dict(id=b['uf'],number=num,houseNumber=havNo,address=exact,alias=sameName,zone=inEstate,areaError=round(size,4),floor=fit,quality=score))
 for k in byOSM.get(n,[]):
  b=foot[k]
  if (ests|namedaddr).intersection(b['zones']) or k in tags or nearaddr and any(v.distance(pt(b))<110 for v in nearaddr):
   ctx['osmTowers'].append(k);osmset.add(k)
 ctx['targets'].sort(key=lambda v:-v['quality'])
 shortlist.update(c['id']for c in ctx['targets'])
print('NGII shape candidates',len(shortlist),'OSM tower candidates',len(osmset),flush=True)

geos={};sources=set()
byTile=defaultdict(set)
for uid in shortlist:byTile[ngByID[uid]['tile']].add(uid)
for tile,ids in byTile.items():
 path=rapid/'ngii'/(tile+'.ndjson');sources.add(path)
 assert sha(path)==scan['sha256'][str(path).replace('\\','/')]
 for line in path.open('rb'):
  if not any(key in line for key in [b'"id"']):continue
  q=json.loads(line)
  if q['id']in ids:geos[q['id']]=getShape(q)
assert set(geos)==shortlist
spare={k for c in contexts.values()for k in c['osmAddress'] if k in foot}
ott=list(foot);indexF=sh.STRtree([pt(foot[k])for k in ott])
for p in geos.values():spare.update(ott[i]for i in indexF.query(p.buffer(15),predicate='intersects'))
osmset.update(spare)
for tile in sorted(set(foot[uid]['tile']for uid in osmset)):
 path=rapid/'osm'/(tile+'.ndjson');sources.add(path)
 for line in path.open('rb'):
  q=json.loads(line)
  if q['id']in osmset:geos[q['id']]=getShape(q)
assert all(uid in geos for uid in osmset)
shapes=list(geos.values());labels=list(geos);sIndex=sh.STRtree(shapes)
obs={uid:{'raw':[],'gis':[],'osm':[],'ngii':[]}for uid in geos}
for uid,p in geos.items():
 if p.is_empty or p.area<1:continue
 for j in sIndex.query(p,predicate='intersects'):
  k=labels[j]
  if k==uid:continue
  q=geos[k]
  ratio=overlap(p,q)
  if max(ratio)<.075:continue
  item=dict(uid=k,distance=round(p.centroid.distance(q.centroid),2),ratio=ratio)
  obs[uid]['osm' if k in foot else 'ngii'].append(item)
# Raw model rows. Test all classes, not just candidates preclassified as housing.
index=read(Path('public/seoul-bld/index.json'))['tiles']
numbers=read(Path('public/seoul-bld-dong/index.json'))['tiles']
sel=defaultdict(set)
for uid,p in geos.items():
 if p.is_empty:continue
 for k in nearTiles(*p.centroid.coords[0],max(110,math.sqrt(p.area)*1.35)):sel[k].add(uid)
def ringHash(verts):
 h=2166136261
 for x in verts.ravel():h=((h^(int(x)&65535))*16777619)&4294967295
 return h
for key,ids in sorted(sel.items()):
 if key not in index:continue
 path=Path('public/seoul-bld')/(key+'.bin');sources.add(path)
 blob=path.read_bytes()
 assert hashlib.sha1(blob).hexdigest()[:8]==index[key][2]
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 rings=np.frombuffer(blob,'<u4',n+1,32)
 vi=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 xy=np.frombuffer(blob,'<i2',nv*2,40+(n+nr)*4).reshape(-1,2)
 coords=xy*.05+[x,z]
 b=40+(n+nr+nv)*4;pad=(n*2+3)&~3
 h,hmin,flags,year=[np.frombuffer(blob,'<u2',n,b+i*pad) for i in range(4)]
 small=np.frombuffer(blob,'u1',n*8,b+4*pad).reshape(n,8)
 nm=np.frombuffer(blob,'<i4',n,b+4*pad+n*8)
 names=json.loads(blob[b+4*pad+n*12:b+4*pad+n*12+size])
 if not n:continue
 low=np.minimum.reduceat(coords,vi[rings[:n]])
 high=np.maximum.reduceat(coords,vi[rings[:n]])
 dongs=numbers.get(key)
 if dongs:assert dongs[0]==index[key][2]
 for uid in ids:
  p=geos[uid]
  a,b,c,d=p.bounds
  js=np.flatnonzero((low[:,0]<c)&(high[:,0]>a)&(low[:,1]<d)&(high[:,1]>b))
  for j in js:
   l=vi[rings[j]];r1=vi[rings[j]+1]
   q=sh.Polygon(coords[l:r1])
   if not q.is_valid:q=q.buffer(0)
   if p.area<1 or q.area<1:continue
   pair=overlap(p,q)
   if max(pair)<.08:continue
   candidate=dict(key=key,index=int(j),digest=index[key][2],ringHash=ringHash(xy[l:r1]),
     kind=int(small[j][0]),style=int(small[j][1]),added=int(small[j][6]),name=names[nm[j]]if nm[j]>=0 else'',numbers=int(dongs[1].get(str(j),0))if dongs else 0,
     rings=int(rings[j+1]-rings[j]),minH=int(hmin[j]),levels=int(small[j][2]),flags=int(flags[j]),year=int(year[j]),height=int(h[j]),area=round(q.area,2),
     distance=round(q.centroid.distance(p.centroid),3),ratio=pair)
   obs[uid]['raw'].append(candidate)
print('raw shapes',len(geos),'tiles',len(sel),flush=True)
# GIS intersections include *other* parcels, so an unrelated contemporary house
# on the same or a competing site is not presumed obsolete.
for key,ids in sorted(sel.items()):
 path=rapid/'vw'/(key+'.ndjson')
 if not path.is_file():continue
 sources.add(path)
 boxes=[geos[id1].bounds for id1 in ids]
 relevant=[sh.box(a-75,b-75,c+75,d+75)for a,b,c,d in boxes]
 tree=sh.STRtree(relevant)
 for line in path.open('rb'):
  a=json.loads(line)
  if not a.get('r'):continue
  q0=a['r'][0][:2]
  if not len(tree.query(sh.Point(*q0))):continue
  q=getShape(a)
  if q.is_empty or q.area<1:continue
  for j in sIndex.query(q):
   p=shapes[j]
   ratio=overlap(p,q)
   if max(ratio)<.1:continue
   obs[labels[j]]['gis'].append(dict(key=key,id=a['id'],pnu=a['pnu'],name=a.get('nm'),number=a.get('dong'),floor=a.get('fl'),height=a.get('h'),date=day(a),ratio=ratio))
for e in obs.values():
 for src in ['raw','gis','ngii','osm']:e[src].sort(key=lambda x:-min(x['ratio']))
packedOSM={k:foot[k]for k in sorted(osmset)}
packedNGII={k:ngByID[k]for k in sorted(shortlist)}
dump('match',dict(candidates=contexts,ngii=packedNGII,osm=packedOSM,metrics=obs,sha256=stamps(sorted(sources))))
print('coverage',sum(bool(a['targets'])for a in contexts.values()),sum(bool(a['osmTowers'])for a in contexts.values()),flush=True)
