"""Reconcile local authoritative records. Source tiles are always read-only."""
import math,json,sys,os,hashlib
from pathlib import Path
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import *
from bld_tiles import items
import shapely as sh, numpy as np
rows=read('refs/street-review/candidates.json')['rows']
def around(folder,center,radius):
 for k in near_files(*center,radius+60):
  f=Path(f'data/seoul/rapid/{folder}/{k}.ndjson')
  if not f.exists():continue
  for a in map(json.loads,f.read_text('utf8').splitlines()):
   x,z=a['r'][0][:2]
   if math.hypot(x-center[0],z-center[1])>radius+50:continue
   p=sh.Polygon(np.asarray(a['r'][0]).reshape(-1,2))
   if p.is_empty or p.centroid.distance(Point(*center))>radius:continue
   yield p,a
def shell(k,wid):
 for line in Path('data/seoul/region/osm-tiles/'+k+'.ndjson').read_text('utf8').splitlines():
  if '"landuse":"residential"' not in line:continue
  a=json.loads(line)
  if a['id']==wid:
   return Polygon([local(q['lon'],q['lat'])for q in a['geometry']])
def tileKeys(p,margin=100):
 a,b,c,d=p.buffer(margin).bounds
 return [f'{x}_{z}' for x in range(math.floor(a/1000),math.floor(c/1000)+1) for z in range(math.floor(b/1000),math.floor(d/1000)+1)]
places={'고덕 온빛채':('1_-2',1470249125,'1174010200'),'래미안 원베일리':('-3_-1',412953594,'1165010700'),'래미안 원페를라':('-3_0',1580163511,'1165010100')}

from collections import Counter,defaultdict
import re
from bld_tiles import generated
base=Path('refs/residence')
index=read('public/seoul-bld/index.json')['tiles']
report={'buildings':[],'removed':[],'updated':[],'sites':{},'held':[]}
changes={}
appended=Counter()
for p in ('refs/street-review/bld-corrections.json','refs/street-review/bld-estates.json','refs/residence/reconcile-buildings.json'):
 appended.update(b['key']for b in read(p)['buildings'])
def rawkey(key):
 if key not in changes:
  digest=hashlib.sha1(Path(f'public/seoul-bld/{key}.bin').read_bytes()).hexdigest()[:8]
  assert digest==index[key][2]
  changes[key]=dict(digest=digest,before=index[key][0]+appended[key],hide=[],set=[],groups=[])
 return changes[key]
def geom(seq):
 pts=np.asarray(seq).reshape(-1,2)
 pts=np.rint(pts*20)/20
 p=Polygon(pts)
 assert p.is_valid and p.area>5
 return p,pts
def add(site,d,fl,h,date,source,xy,**detail):
 p,pts=geom(xy)
 x,z=np.floor(pts.mean(axis=0)/1000).astype(int)
 key=f'{x}_{z}'
 row=rawkey(key)
 j=row['before']+sum(len(g['add']) for g in row['groups'])
 year=int(str(date)[:4])
 flags=1|256|8192|(4 if source.startswith('OSM')else 0)|(16 if 'height'in detail.get('inferred',[])else 8)
 kind={'office':5,'commercial':6}.get(detail.get('kind'),1)
 if not row['groups'] or (row['groups'][-1]['site'],row['groups'][-1]['year'],row['groups'][-1]['flags'])!=(site,year,flags):
  row['groups'].append(dict(site=site,year=year,add=[],flags=flags,kind=kind))
 a=pts.reshape(-1).tolist()
 row['groups'][-1]['add'].append([d,fl,h,a])
 report['buildings'].append(dict(site=site,key=key,index=j,dong=d,floors=fl,height=h,date=date,footprintArea=round(p.area,2),source=source,pts=a,**detail))
def retire(site,o,why,**detail):
 key,j,n,kind,fl,h,y,p,pts=o
 assert j not in rawkey(key)['hide']
 rawkey(key)['hide'].append(j)
 report['removed'].append(dict(site=site,key=key,index=j,name=n,floors=int(fl),year=int(y),reason=why,pts=pts.round(2).reshape(-1).tolist(),**detail))
def update(site,o,d,t,source):
 key,j,n,kind,fl,h,y,p,pts=o
 assert int(fl)==t['grndFlrCnt']
 rawkey(key)['set'].append([j,site,d,t['grndFlrCnt'],t['heit'],int(t['useAprDay'][:4])])
 report['updated'].append(dict(site=site,key=key,index=j,dong=d,floors=int(fl),oldHeight=round(float(h),2),height=t['heit'],date=t['useAprDay'],oldSite=n,
  year=int(y),ngiiId=source,registerId=str(t['mgmBldrgstPk']),pts=pts.round(2).reshape(-1).tolist()))
def primary(site,k,w,bj):
 P=shell(k,w)
 raw=[o for key in tileKeys(P) for o in items(key) if o[7].intersects(P)]
 docs=list(map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()))
 titles={int(t['dongNm'][:3]):t for t in docs if (t['bldNm'] or '').strip()==site and re.fullmatch(r'\d{3}동',t['dongNm'] or '')}
 ng=[(p,q) for p,q in around('ngii',P.centroid.coords[0],530) if P.contains(p.centroid)]
 shapes={int(q['an'][:3]):(p,q) for p,q in ng if re.fullmatch(r'\d{3}동',q['an'] or '')}
 osm={int(q['t']['name'][:3]):(p,q) for p,q in around('osm',P.centroid.coords[0],530) if P.contains(p.centroid) and
  q['t'].get('building')=='apartments' and re.fullmatch(r'\d{3}동?',q['t'].get('name',''))}
 report['sites'][site]=dict(way=w,legalDong=bj,osmCount=len(osm),titleCount=len(titles),center=list(P.centroid.coords[0]))
 if site=='래미안 원페를라':
  floors=dict(zip(sorted(osm),[20,22,22,16,20,22,21,20,10,11,15,16,19,17,17,19]))
  assert sorted(osm)==[*range(101,109),*range(201,205),*range(301,305)]
  num=[v['heit']/v['grndFlrCnt']for ff in Path('refs/rapid/register').glob('11650*.ndjson') for v in map(json.loads,ff.read_text('utf8').splitlines())if
    10<=v['grndFlrCnt']<=22 and v['heit']>0 and v['mainPurpsCdNm']=='공동주택'and (v['useAprDay'] or '')>='20180101'and '아파트' in (v['etcPurps']or'')]
  rate=float(np.median(num))
  report['sites'][site].update(heightSampleCount=len(num),heightPerFloor=np.percentile(num,[10,50,90]).round(6).tolist(),
    floorsFrom='https://www.raemian.co.kr/sales/sub/s/oneperla?menuSeq=10393',phaseFrom='https://www.raemian.co.kr/sales/sub/s/oneperla?menuSeq=10314')
  for d,(p,q) in sorted(osm.items()):
   assert len(q['r'])==1
   add(site,d,floors[d],round(floors[d]*rate,2),'202511','OSM + RAEMIAN',q['r'][0],osmId=q['id'],inferred=['height'],dateKind='occupancy')
  codes={t['bun']+t['ji']for t in docs}
  vw=list(around('vw',P.centroid.coords[0],380))
  tree=STRtree([a for a,b in vw])
  for o in raw:
   key,j,n,kind,fl,h,y,p,_=o
   vol,i=max([(p.intersection(vw[i][0]).area,int(i))for i in tree.query(p)] or [(0.,-1)])
   t=vw[i][1]
   if vol/p.area>.95 and t['pnu'].startswith(bj+'1')and t['pnu'][-8:] not in codes and y<2015 and max([0]+[p.intersection(b).area/p.area for b,q in ng])<.5:
    retire(site,o,'구 지번 표제부 소멸, 정비 경계와 교차, 현행 NGII 대응 없음',pnu=t['pnu'],gisId=t['id'],gisOverlap=round(vol/p.area,4),boundaryShare=round(p.intersection(P).area/p.area,4))
   else:report['held'].append(dict(site=site,key=key,index=j,reason='현행 지도 건물 유지'))
  return
 assert set(titles)==set(osm)
 for d,t in sorted(titles.items()):
  po,q=osm[d]
  if d in [122,123]:
   assert int(q['t']['building:levels'])==t['grndFlrCnt']
   add(site,d,t['grndFlrCnt'],t['heit'],t['useAprDay'],'OSM + register',q['r'][0],osmId=q['id'],registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'])
   continue
  p,r=shapes[d]
  assert r['bj']==bj and po.intersection(p).area>min(p.area,po.area)*.37
  if r['k']=='BDK007':
   assert abs(p.area/t['archArea']-1)<.08 and len(r['r'])==1
   assert r['fl']==t['grndFlrCnt'] or int(q['t']['building:levels'])==t['grndFlrCnt']
   add(site,d,t['grndFlrCnt'],t['heit'],t['useAprDay'],'NGII + register',r['r'][0],ngiiId=r['id'],ngiiFloors=r['fl'],osmId=q['id'],
       osmOverlap=round(po.intersection(p).area/p.area,4),registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'],parcel=t['platPlc'])
  else:
   matches=[o for o in raw if o[7].intersection(p).area/p.area>.98]
   assert len(matches)==1
   update(site,matches[0],d,t,r['id'])
 if site=='래미안 원베일리':
  p,a=next((p,a) for p,a in ng if a['id']=='B0010000000RDY2BR')
  t=next(t for t in docs if t['dongNm']==t['bldNm']=='원베일리 스퀘어')
  w,u=next((w,u)for w,u in around('osm',p.centroid.coords[0],65)if u['id']=='w1177226165')
  assert u['t']['name']==t['dongNm'] and p.intersection(w).area>.97*p.area and t['grndFlrCnt']==a['fl']==5
  add(t['dongNm'],0,5,t['heit'],t['useAprDay'],'NGII + register',a['r'][0],ngiiId=a['id'],osmId=u['id'],osmOverlap=round(p.intersection(w).area/p.area,4),
      kind='commercial',registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'],parcel=t['platPlc'])
  for o in raw:
   key,j,n,kind,fl,h,y,p,_=o
   if j==65:
    assert y==0 and fl==18 and key=='-11_-1'
    retire(site,o,'122·123동 통합 표기 외곽을 OSM 두 동과 각각의 표제부로 분리')
   elif y==1978 and n in ['신반포아파트','반포경남아파트'] and fl==12:
    assert all(p.intersection(a).area/p.area<.8 for a,b in ng)
    retire(site,o,'1978년 옛 12층 아파트. 원베일리 재건축 경계 내, 현행 NGII 대응 없음')
for site,args in places.items():
 primary(site,*args)
groups={
 '서울대벤처타운역 푸르지오':('-4_1',1150323591,'1162010200'),
 'e편한세상 답십리 아르테포레':('-2_-2',1563668432,'1123010500'),
 '리버센 SK VIEW 롯데캐슬':('-1_-3',1044625322,'1126010300'),
 '센트레빌 아스테리움 시그니처':('-5_-3',1062228800,'1138010800'),
 '서울숲아이파크리버포레':('-2_-2',976894533,'1120011400'),
 '힐스테이트 서울숲리버':('-2_-2',877923486,'1120011200'),
 '서울은평뉴타운 디에트르 더 퍼스트':('-4_-4',1171224062,'1138011400'),
 '힐스테이트 남산':('-3_-2',985703568,'1114013600'),
 '힐스테이트 청량리 메트로블':('-2_-3',1040110307,'1123010200'),
 '잠실래미안아이파크':('0_-1',503503947,'1171010200'),
 '잠실르엘':('-1_-1',503503948,'1171010200'),
 '휘경자이디센시아':('-2_-3',1038125793,'1123010900'),
 '청담르엘':('-2_-1',967847676,'1168010400'),
 '힐스테이트관악센트씨엘':('-4_0',983077632,'1162010100'),
}
import re
from collections import Counter,defaultdict
def partition(site):
 if site=='영등포자이 디그니티':
  P=next(p for p,v in around('osm',(-20120,-2466),140)if v['id']=='w1463166872'and v['t'].get('name')=='영등포자이디그니티'and v['t']['building']=='construction')
  k,w,bj='-',1463166872,'1156012500'
 else:
  k,w,bj=groups[site];P=shell(k,w)
 raw=[o for key in tileKeys(P) if Path('public/seoul-bld/'+key+'.bin').exists()for o in items(key)if o[7].intersects(P)]
 docs=list(map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()))
 titles={int(re.match(r'(\d+)',t['dongNm'])[0]):t for t in docs if (t['bldNm']or'').strip()==site and t['grndFlrCnt']>=2 and re.fullmatch(r'\d+동',t['dongNm']or'')}
 rowsIn=lambda folder:[(p,q)for p,q in around(folder,P.centroid.coords[0],550)if p.intersects(P)]
 ng=rowsIn('ngii')
 osm=[(p,q)for p,q in rowsIn('osm')if q['t'].get('building')=='apartments']
 vw=rowsIn('vw');tree=STRtree([a for a,b in vw])
 return locals()

def groupShape(p,a):
 return len(a['r'])==1 and p.is_valid and p.area>50

def clearPrior(site,d,targets):
 """Never delete by age or proximity alone. Require exact GIS identity plus
 retired parcel and absent present building, or a confirmed replacement on the same foundation."""
 P=d['P'];bk=d['bj'];names={bk+('2' if t.get('platGbCd')=='1'else '1')+t['bun']+t['ji']:t for t in d['docs']}
 for o in d['raw']:
  key,j,n,kind,fl,h,y,p,_=o
  crossed=[uid for uid,m in targets.items()if m.intersection(p).area>.002]
  vol,i=max([(p.intersection(d['vw'][i][0]).area,int(i))for i in d['tree'].query(p)]or[(0,-1)])
  q=d['vw'][i][1]if i>=0 else {}
  cover=max([0]+[p.intersection(a).area/p.area for a,v in d['ng']if v['k']!='BDK007'])
  mapped=vol/p.area
  pnu=q.get('pnu','')
  retired=pnu.startswith(bk+'1') and pnu not in names
  if site=='힐스테이트관악센트씨엘'and pnu=='1162010100201010196'and j==2422 and crossed==[106]:
   retired=pnu not in names
  if site=='힐스테이트관악센트씨엘'and pnu=='1162010100104780011'and j==2190 and crossed==[109]:
   # The old title survives with zero surveyed area. Its 1973 footprint
   # intersects the separately numbered, 22-storey 109 in the newer map.
   assert y==1973 and not names[pnu]['archArea']and cover==0 and mapped>.99
   retire(site,o,'1973년 대장 면적 누락. 109동 외곽과 겹치며 현행 NGII에 종전 개체 없음',
     pnu=pnu,gisId=q['id'],gisOverlap=round(mapped,4),boundaryShare=round(P.intersection(p).area/p.area,4),hits=crossed,inferred=['retired'])
   continue
  fraction=P.intersection(p).area/p.area
  special=site=='힐스테이트 남산' and j==2184 and key=='-11_-7' and '제일병원'in n
  if special:
   retire(site,o,'101동 현행 NGII 도형, 제일병원 옛 명칭 및 층수 대신 준공 표제부')
   continue
  # Mountain parcels that survived renumbering can keep a pre-demolition
  # title without floor area. Require a mapped replacement conflict then.
  unresolved=not y and pnu.startswith(bk+'2') and q.get('ymd') is None
  stale=crossed and not y and pnu in names and not names[pnu]['archArea'] and (names[pnu]['useAprDay']or'')<'20100101'
  if (unresolved or stale) and fraction>.99 and cover<.02 and mapped>.95:
   retire(site,o,'신축 부지 내 미상 동. 현행 지형도에 미수록, GIS 승인일·원본 층수 또는 대장 건축면적 누락',pnu=pnu,
          gisId=q['id'],gisOverlap=round(mapped,4),boundaryShare=round(fraction,4),hits=crossed,inferred=['retired'])
   continue
  if cover>.45 or not (retired and mapped>.9 and y<2017):continue
  if d['w']:
   if fraction<.5 and not crossed:continue
  elif not crossed:continue
  retire(site,o,'대장 구필지 폐지, 원 GIS 건물 일치, 새 단지 경계 또는 건축선 확인',pnu=pnu,gisId=q['id'],
    gisOverlap=round(mapped,4),boundaryShare=round(fraction,4)if d['w']else None,ngCurrentShare=round(cover,4),hits=crossed)

def projectA(site):
 d=partition(site)
 titles=d['titles'];ng=d['ng'];osm=d['osm']
 P=d['P'];targets={}
 report['sites'][site]=dict(way=d['w']or None,legalDong=d['bj'],osmCount=len(osm),titleCount=len(titles),center=list(P.centroid.coords[0]))
 for num,t in sorted(titles.items()):
  if site=='서울숲아이파크리버포레' and num not in range(101,106):continue
  if not t['hhldCnt'] and t['grndFlrCnt']<=2:continue
  if num<100:continue
  assert t['heit']>0
  n=[(q,m)for q,m in ng if m['an'] and (m['an']==str(num)+'동'or(site=='힐스테이트 남산'and m['an'].endswith(str(num)+'동'))) and q.area>100]
  match=[(q,m)for q,m in osm if m['t'].get('name')in[str(num),str(num)+'동']]
  if site=='서울숲아이파크리버포레':
   # 104 and 105 have one surveyed podium. Their separate OSM heights
   # round to the registered 103.6 and 102.8 m. Do not extrude the whole podium.
   match=[(q,m)for q,m in osm if m['t'].get('height')==str(round(t['heit']))]
  if len(n)>1:raise AssertionError((site,num))
  if not n and match:
   z=match[0][0]
   n=sorted([(q,m) for q,m in ng if m['k']=='BDK007' and q.intersection(z).area/z.area>.35],key=lambda x:-x[0].intersection(z).area)[:1]
  if n:
   x,m=n[0];assert m['bj']==d['bj']
  if match:
   assert len(match)==1
   a,b=match[0]
  chosen='ngii'
  if site=='서울숲아이파크리버포레' and num!=103:chosen='osm'
  if site=='힐스테이트 서울숲리버' and num==114:chosen='osm'
  if site=='서울은평뉴타운 디에트르 더 퍼스트' and num not in [1406,1407,1408,1414,1415]:chosen='osm'
  if chosen=='osm':
   assert match and groupShape(a,b),(site,num)
   p,v=a,b
  else:
   assert n and groupShape(x,m),(site,num)
   p,v=x,m
  data=dict(registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'],parcel=t['platPlc'],sourceLevel=chosen,
   areaDelta=round(p.area/t['archArea']-1,4),shapeMatch=round(P.intersection(p).area/p.area,4)if d['w']else None)
  if n:data.update(ngiiId=m['id'],ngiiFloors=m['fl'],ngiiAlias=m['an'])
  if match:data.update(osmId=b['id'],osmLevels=b['t'].get('building:levels'),osmHeight=b['t'].get('height'))
  if n and match:data.update(overlap=round(x.intersection(a).area/min(x.area,a.area),4))
  if site=='e편한세상 답십리 아르테포레' and num==101:
   report['held'].append(dict(site=site,dong=num,reason='공사 외곽이 단지 밖 28%, 21층과 8층 불일치',**data));continue
  if chosen=='osm' and abs(data['areaDelta'])>.28:data['inferred']=['outlineOfUpperFloors']
  assert data['shapeMatch'] is None or data['shapeMatch']>.75,(site,num,data)
  if n and not match:assert m['an']==str(num)+'동'
  add(site,num,t['grndFlrCnt'],t['heit'],t['useAprDay'],('OSM'if chosen=='osm'else 'NGII')+' + register',v['r'][0],**data)
  targets[num]=geom(v['r'][0])[0]
 clearPrior(site,d,targets)

def office():
 site='인시그니아 반포'
 bj='1165010100'
 titles={int(q['dongNm'][:3]):q for q in map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()) if q['bldNm']==site and q['grndFlrCnt']==20}
 assert set(titles)=={101,102}
 P=Point(-11433,440)
 report['sites'][site]=dict(legalDong=bj,titleCount=2,center=list(P.coords[0]),wrongCandidate='방배그랑자이',kind='office')
 for p,q in around('ngii',P.coords[0],53):
  if q['k']!='BDK007':continue
  num=int(q['an'][:3]);t=titles[num]
  pnu=bj+'1'+t['bun']+t['ji']
  assert pnu=='1165010100107500020'and abs(t['archArea']/p.area-1)<.13
  gis=sum(w.intersection(p).area for w,o in around('vw',P.coords[0],88)if o['pnu']==pnu)/p.area
  po=next(o for w,o in around('osm',P.coords[0],65)if w.intersection(p).area>.6*p.area and o['t'].get('building:levels')=='20')
  assert gis>.60 and po['t']['start_date']==t['useAprDay'][:4]
  add(site,num,20,t['heit'],t['useAprDay'],'NGII + register',q['r'][0],ngiiId=q['id'],registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'],
    pnu=pnu,parcel=t['platPlc'],osmId=po['id'],gisOverlap=round(gis,4),kind='office')
 old=next(o for o in items('-12_0')if o[1]==1035)
 assert old[2]=='에이동(주유동)'and old[4]==20
 retire(site,old,'현행 표제부 오피스텔의 옛 주유동 지번 명칭과 GIS 도형 오류 정정')
for name in list(groups)[:9]+['영등포자이 디그니티']:
 projectA(name)
office()
extras={
 '힐스테이트 장승배기역':('-4_-1',789963997,'1159010100'),
 '은평자이더스타':('-5_-3',1054396651,'1138010900'),
 '마곡엠밸리17단지':('-7_-2',1575352852,'1150010500'),
 'e편한세상 고덕 어반브릿지':('1_-2',901459214,'1174010300'),
}
groups.update(extras)

def numberedOsm(site):
 d=partition(site);P=d['P']
 titles=d['titles']
 if site=='은평자이더스타':
  titles[101]=next(a for a in d['docs'] if a['bldNm']==site and a['dongNm']=='101동(공동주택)')
  office=next(a for a in d['docs'] if a['bldNm']==site and a['dongNm']=='101동(오피스텔)')
  assert office['heit']==titles[101]['heit']and office['grndFlrCnt']==titles[101]['grndFlrCnt']
 osm={int(re.sub('동','',q['t']['name'])):(p,q) for p,q in d['osm']if P.contains(p.centroid)}
 if site=='e편한세상 고덕 어반브릿지':
  titles={1006:titles[1006]};osm={1006:osm[1006]}
 assert set(osm)==set(titles)
 report['sites'][site]=dict(way=d['w'],legalDong=d['bj'],osmCount=len(osm),titleCount=len(titles),center=list(P.centroid.coords[0]))
 targets={}
 for num,t in sorted(titles.items()):
  po,v=osm[num]
  assert groupShape(po,v)and po.intersection(P).area>.98*po.area
  matches=[(p,q)for p,q in d['ng']if p.intersection(po).area>po.area*.1]
  assert (site=='힐스테이트 장승배기역')==bool(matches)
  assert not v['t'].get('building:levels')or int(v['t']['building:levels'])==t['grndFlrCnt']
  exact=[q for q in d['docs']if (q['bldNm']or'').strip()==site and q['dongNm']==t['dongNm']]
  assert len(exact)==1 and t['heit']>0 and t['useAprDay']>='20240101'
  detail=dict(registerId=str(t['mgmBldrgstPk']),registerArea=t['archArea'],parcel=t['platPlc'],sourceLevel='osm',
      shapeMatch=round(po.intersection(P).area/po.area,4),osmId=v['id'],osmName=v['t']['name'],osmLevels=v['t'].get('building:levels'))
  if site=='은평자이더스타' and num==101:
   detail.update(otherRegisterId=str(office['mgmBldrgstPk']),otherKind='오피스텔',registerArea=t['archArea']+office['archArea'])
  if matches:
   a,q=max(matches,key=lambda r:po.intersection(r[0]).area)
   assert q['k']=='BDK007' and q['nm'].startswith('힐스테이트장승배기역아파트')
   # The 101/102 podium crosses into Sangdo-dong. The occupancy titles use Noryangjin-dong.
   assert q['bj']==d['bj'] or (q['bj']=='1159010200'and q['id']=='B0010000000SHS8PA')
   detail.update(ngiiDistrict=q['bj'],ngiiName=q['nm'])
   detail.update(ngiiId=q['id'],ngiiAlias=q['an'],ngiiFloors=q['fl'],overlap=round(a.intersection(po).area/po.area,4))
  detail['areaDelta']=round(po.area/detail['registerArea']-1,4)
  if abs(detail['areaDelta'])>.25:detail['inferred']=['outlineOfUpperFloors']
  add(site,num,t['grndFlrCnt'],t['heit'],t['useAprDay'],'OSM + register',v['r'][0],**detail)
  targets[num]=geom(v['r'][0])[0]
 if site=='e편한세상 고덕 어반브릿지':return
 # In Magok and Noryangjin the historical parcels belong to a different
 # administrative district than the new construction. Check that older ledger too.
 pnuIndex={}
 for o in d['raw']:
  key,j,n,kind,fl,h,y,p,_=o
  ratio=P.intersection(p).area/p.area
  hit=[num for num,w in targets.items()if p.intersection(w).area>.002]
  if ratio<=.5 and not hit:continue
  vol,i=max([(p.intersection(d['vw'][i][0]).area,int(i))for i in d['tree'].query(p)]or[(0,-1)])
  if vol<.94*p.area:continue
  q=d['vw'][i][1];pnu=q['pnu'];bj=pnu[:10]
  if bj not in pnuIndex:
   docs=list(map(json.loads,Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()))
   pnuIndex[bj]={bj+('2' if v.get('platGbCd')=='1'else '1')+v['bun']+v['ji']for v in docs}
  current=[w for w,v in d['ng']if v['k']!='BDK007'and p.intersection(w).area>.1*p.area]
  if current or y>2000:continue
  detail=dict(pnu=pnu,gisId=q['id'],gisOverlap=round(vol/p.area,4),boundaryShare=round(ratio,4),hits=hit)
  if pnu not in pnuIndex[bj]:
   retire(site,o,'기존 법정동 대장 구지번 소멸. 현행 지도에 대응하지 않는 구형 GIS 외곽',**detail)
  elif site=='마곡엠밸리17단지'and pnu=='1150010500107300090'and j==2464 and y==1993 and hit==[1703]:
   retire(site,o,'1993년 자동차시설 지번은 유지. 2026년 1703동 도형과 중첩되며 현행 지도에 대응 없음',**detail,inferred=['retired'])
for site in extras:numberedOsm(site)
# Housing approvals unavailable in the local snapshot. Use measured BDK007
# outlines only. The source year and floor-based height remain distinct.
releases={
 '잠실래미안아이파크':('202512',[28,28,31,31,35,30,32,31,29,21,22,29,35,35,29,28,34,26,23,9,13,18,21],
    'https://www.raemian.co.kr/sales/sub/s/jamsiljinju?menuSeq=10204','https://www.newspim.com/news/view/20251230001016'),
 '휘경자이디센시아':('202506',[21,35,35,35,33,33,24,33,28,20,27,28,15,15],
    'https://www.yeonsu.go.kr/UpFiles/board_1/%5B붙임-일정변경%5D_휘경자이_디센시아_기관추천_특별공급_안내문(1).pdf#page=13',
    'https://cleanup.seoul.go.kr/assc/scrin-bbs/execute.do?cafeId=230100006045f81','https://010-3297-0426.asil.kr/asil/agent/aptprice.jsp?apt=1500074113'),
 '청담르엘':('202511',[15,35,34,35,35,35,35,35,15],'https://www.lottecastle.co.kr/APT/AT00400/14190/summary/view.do'),
 '힐스테이트관악센트씨엘':('202501',[24,25,25,25,28,28,28,22,22],'https://hillstate.co.kr/complex/search/movein-list.ajax','https://hillstate.co.kr/upload/2023/09/20230919021220013331.pdf')
}
@lru_cache(8)
def sampled(prefix):
 return [(v['grndFlrCnt'],v['heit']/v['grndFlrCnt'])for ff in Path('refs/rapid/register').glob(prefix+'*.ndjson')
  for v in map(json.loads,ff.read_text('utf8').splitlines())if 8<=v['grndFlrCnt']<=38 and v['heit']>0 and v['mainPurpsCdNm']=='공동주택'and
  (v['useAprDay'] or '')>='20180101' and '아파트'in(v['etcPurps']or'')]
def heightRate(prefix,fl):
 lo,hi=next((i,j)for i,j in [(8,19),(20,28),(29,38)]if i<=fl<=j)
 areas=[prefix]
 def use():return [rate for area in areas for floors,rate in sampled(area) if lo<=floors<=hi]
 if len(use())<20:
  if prefix=='11620':areas=['11620','11590','11545','11530','11650','11560']
  else:lo=20
 series=use()
 assert len(series)>=20,(prefix,lo,hi)
 return dict(districts=areas,band=[lo,hi],count=len(series),heightPerFloor=np.percentile(series,[10,50,90]).round(6).tolist())
def projectB(site):
 d=partition(site)
 date,floors,*links=releases[site]
 P=d['P']
 ng=[(p,v)for p,v in d['ng']if v['k']=='BDK007'and p.area>120]
 osm=[(p,q)for p,q in around('osm',P.centroid.coords[0],510)if P.contains(p.centroid)and'apartments'in q['t'].get('building','').split(';')]
 info=report['sites'][site]=dict(way=d['w'],legalDong=d['bj'],osmCount=len({q['id']for p,q in osm}),titleCount=0,
     center=list(P.centroid.coords[0]),sourceUrls=links,sample={})
 assigned=set();targets={}
 for num,fl in enumerate(floors,101):
  links=[(p,q)for p,q in osm if any(s in [str(num),str(num)+'동']for s in q['t'].get('name','').split(';'))]
  matches=[(p,q)for p,q in ng if q['an']==str(num)+'동']
  if not matches:
   assert links and (site=='잠실래미안아이파크' or site=='휘경자이디센시아'and num in[103,105])
   p,q=max(links,key=lambda a:a[0].area)
   matches=[(a,b)for a,b in ng if not b['an']and a.intersection(p).area>.6*min(a.area,p.area)]
  assert len(matches)==1,(site,num,len(matches))
  p,v=matches[0]
  assert v['fl']==fl or v['fl']==1 and not v['an']
  assert v['bj']==d['bj'] and v['id']not in assigned and groupShape(p,v)
  assigned.add(v['id'])
  extra=dict(ngiiId=v['id'],ngiiFloors=v['fl'],ngiiAlias=v['an'],shapeMatch=round(P.intersection(p).area/p.area,4),
   inferred=['height'],dateKind='occupancy',floorSource='unitChart'if site in['잠실래미안아이파크','휘경자이디센시아']else'ngii')
  assert extra['shapeMatch']>.75
  if links:
   assert len({v['id']for a,v in links})==1
   a,b=max(links,key=lambda u:u[0].intersection(p).area)
   extra.update(osmId=b['id'],osmName=b['t']['name'],osmLevels=b['t'].get('building:levels'),
       overlap=round(a.intersection(p).area/min(a.area,p.area),4))
   assert not extra['osmLevels']or int(extra['osmLevels'])==fl
   if extra['overlap']<=.15:
    assert site=='힐스테이트관악센트씨엘'and num==109 and v['an']=='109동'and v['fl']==22
    extra.update(positionalDisagreement=round(a.centroid.distance(p.centroid),2),positionFrom='NGII')
  else:assert site=='힐스테이트관악센트씨엘'and num in[104,109]
  sample=heightRate(d['bj'][:5],fl)
  label='-'.join(map(str,sample['band']))
  info['sample'][label]=sample
  extra.update(sample=label)
  height=round(sample['heightPerFloor'][1]*fl,2)
  add(site,num,fl,height,date,'NGII + '+extra['floorSource'],v['r'][0],**extra)
  targets[num]=geom(v['r'][0])[0]
 clearPrior(site,d,targets)
for project in releases:projectB(project)
def correctExisting():
 verified=read(base/'expansion-eligible.json')['cases']
 removed={(r['key'],r['index'])for r in report['removed']}
 seen={(r['key'],r['index'])for r in report['updated']}
 for rec in verified:
  r=rec['item'];site=r['site'];d=r['dong'];key=r['key'];i=r['index']
  if rec['intersections']:
   report['held'].append(dict(site=site,dong=d,reason='발행본에 원인 불명 중첩 잔존',key=key,index=i,intersections=rec['intersections']));continue
  if (key,i)in removed or (key,i)in seen:raise AssertionError((key,i))
  assert r['ngiiAlias']==str(d)+'동'and r['ngiiFloors']==r['oldFloors']and min(r['shapeAgreement'])>=.98
  assert r['floors']==r['ngiiFloors'] or str(r['floors'])==r['osmLevels']
  assert r['height']>=r['floors']*2.35 and r['date']>='20210101'
  rawkey(key)['set'].append([i,site,d,r['floors'],r['height'],int(r['date'][:4])])
  report['updated'].append(r)
  seen.add((key,i))
  p=geom(r['pts'])[0]
  report['sites'].setdefault(site,dict(way=r['way'],legalDong=r['legalDong'],center=list(p.centroid.coords[0]),partial=True))
  for old in rec['retire']:
   k,h=old['key'],old['index']
   if (k,h)in removed:continue
   assert (k,h)not in seen
   rawkey(k)['hide'].append(h)
   report['removed'].append(old)
   removed.add((k,h))
correctExisting()
def communalBuilding():
 site='고덕 온빛채'
 name='경로당,피트니스'
 title=next(t for t in map(json.loads,Path('refs/rapid/register/1174010200.ndjson').read_text('utf8').splitlines())
   if t['bldNm']==site and t['dongNm']==name)
 survey=next((p,q)for p,q in around('ngii',(4908.52,-6762.01),5)if q['id']=='B0010000000SKMF4T')
 p,q=survey
 o=next(o for o in items('4_-7')if o[1]==848)
 assert q['k']=='BDK004'and q['bj']=='1174010200'and q['fl']==o[4]==title['grndFlrCnt']==1
 assert p.intersection(o[7]).area/p.area>.995 and abs(p.area/title['archArea']-1)<.01
 assert title['heit']==4.55 and title['useAprDay']=='20250516'
 short=site+' '+name
 update(short,o,0,title,q['id'])
 rawkey(o[0])['set'][-1].append(13) # social
 report['updated'][-1].update(kind='social',registerArea=title['archArea'],parcel=title['platPlc'],oldKind=int(o[3]),
   point=42,shapeAgreement=round(p.intersection(o[7]).area/p.area,5),areaDelta=round(p.area/title['archArea']-1,5))
communalBuilding()
def save():
 print('add',Counter(a['site']for a in report['buildings']),'remove',Counter(a['site']for a in report['removed']),'update',len(report['updated']))
 if '--draft'in sys.argv:
  (base/'expansion-draft.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
  return
 (base/'expansion-corrections.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
 header="""// Generated by scripts/seoul/residence/expansion-build.py. Evidence in refs/residence/expansion-corrections.json.
import type { TitleAddition } from './naruteoBuildingFix';
type Changes={digest:string;before:number;hide:number[];set:[number,string,number,number,number,number,number?][];groups:{site:string;year:number;add:TitleAddition[];flags:number;kind:number}[]};
export const expansionData:Record<string,Changes>="""
 generated('estateExpansionData.ts',header+json.dumps(changes,ensure_ascii=False,separators=(',',':')).replace('],[','],\n[')+';\n')
save()
