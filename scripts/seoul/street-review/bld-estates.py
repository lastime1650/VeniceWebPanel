"""Reconcile sites with titled outlines, heights, parcel group, footprint area and OSM intersection."""
import numpy as np,json,math
from pathlib import Path
from shapely import Polygon,Point
from bld_tiles import items,generated
import hashlib
index=json.loads(Path('public/seoul-bld/index.json').read_text('utf8'))['tiles']
bundle={}
report=dict(buildings=[],removed=[],sites={})
def get_tile(k):
 if k not in bundle:
  digest=hashlib.sha1(Path('public/seoul-bld/'+k+'.bin').read_bytes()).hexdigest()[:8]
  assert index[k][2]==digest
  bundle[k]=dict(site=site,digest=digest,hide=[],add=[])
 assert bundle[k]['site']==site
 return bundle[k]
sites={'래미안 라그란데':(-4836.4,-10854.8),'올림픽파크포레온':(2209.7,-2225.7)}
data=json.loads(Path('refs/street-review/building-review.json').read_text('utf8'))['records']
for site,(x0,z0) in sites.items():
 origin=Point(x0,z0)
 known={k:v for k,v in data.items() if len(v['matches'])==1 and v['matches'][0][0]==site}
 keys=[f'{x}_{z}' for x in range(math.floor((x0-1030)/1000),math.floor((x0+1030)/1000)+1) for z in range(math.floor((z0-1030)/1000),math.floor((z0+1030)/1000)+1)]
 ng=[];vw=[];osm=[];raw=[]
 for k in keys:
  for folder,arr in [('ngii',ng),('vw',vw),('osm',osm)]:
   fl=Path('data/seoul/rapid/'+folder+'/'+k+'.ndjson')
   if not fl.exists():continue
   for a in map(json.loads,fl.read_text('utf8').splitlines()):
    p=Polygon(np.asarray(a['r'][0]).reshape(-1,2))
    if p.distance(origin)<1030:
     a['_tile']=k
     arr.append((p,a))
  if Path('public/seoul-bld/'+k+'.bin').exists():raw.extend(i for i in items(k) if i[7].distance(origin)<1030)
 bj=set(a['bj'] for w,a in ng if a['id'] in known)
 docs=[]
 for b in bj:
  for row in map(json.loads,Path('refs/rapid/register/'+b+'.ndjson').read_text('utf8').splitlines()):
   if row['bldNm'] and row['bldNm'].strip()==site:docs.append(row)
 assert docs
 titles={int(''.join(ch for ch in a['dongNm'] if ch.isdigit())):a for a in docs if a.get('dongNm') and a['dongNm'].endswith('동') and a['dongNm'][:3].isdigit() and a['grndFlrCnt']>=3}
 import shapely as sh
 chosen=[]
 for p,a in ng:
  if a['id'] not in known: continue
  d=int(a['an'][:-1])
  title=titles[d]
  if abs(p.area/title['archArea']-1)>.12:continue
  rel=known[a['id']]['matches'][0]
  assert title['mgmBldrgstPk']==rel[3] and title['grndFlrCnt']==a['fl'] and title['heit']==rel[2]
  assert p.is_valid and len(a['r'])==1
  point=np.round(np.array(a['r'][0]).reshape(-1,2)*20)/20
  p=Polygon(point)
  assert p.is_valid
  o=[(round(w.intersection(p).area/p.area,3),o['id'],o['t'].get('name')) for w,o in osm if o['t'].get('building')=='apartments' and w.centroid.distance(p.centroid)<40 and w.intersection(p).area>1]
  chosen.append((d,p,a,sorted(o,reverse=True),title,point))
 within=sh.union_all([p for _,p,*_ in chosen])
 parcel_numbers={int(r['bun']) for r in titles.values()}
 assert parcel_numbers==({432,433} if site=='래미안 라그란데' else {633})
 assert len(chosen)==(37 if site=='래미안 라그란데' else 45)
 used={d for d,*_ in chosen}
 assert len(used)==len(chosen)
 separation=min(p.distance(q)for i,p,*_ in chosen for j,q,*_ in chosen if i>j)
 assert separation>3
 hold=[]
 for d,r in sorted(titles.items()):
  if d in used:continue
  candidates=[dict(id=a['id'],level=a['fl'],area=round(w.area,1))for w,a in ng if a['k']=='BDK007' and a['bj'] in bj and a.get('an')==r['dongNm']]
  reason='층수와 지형도 불일치' if candidates else '단일 동 번호에 대응하는 공사 도형 없음'
  if site=='래미안 라그란데':
   reason='203동 외곽이 대장 건축면적보다 135% 크고 상가 G동을 포함' if d==203 else '205동 대장 17층, 지형도 20층. 인근 204동 표기 중복'
  hold.append(dict(dong=d,title=str(r['mgmBldrgstPk']),floors=r['grndFlrCnt'],area=r['archArea'],candidates=candidates,reason=reason))
 report['sites'][site]=dict(benchmarkCenter=[x0,z0],minimumSpacing=round(separation,3),titles=len(titles),held=hold)
 for d,p,a,o,r,points in sorted(chosen):
  assert o and o[0][0]>.18 and (str(d) in str(o[0][2]) or o[0][0]>.86)
  assert a['k']=='BDK007' and r['heit']>0 and str(r['useAprDay'])[:4]=='2025'
  xy=np.floor(points.mean(axis=0)/1000).astype(int)
  key=f'{xy[0]}_{xy[1]}'
  ts=get_tile(key)
  flat=points.reshape(-1).tolist()
  report['buildings'].append(dict(site=site,key=key,index=index[key][0]+len(ts['add']),dong=d,floors=a['fl'],height=r['heit'],
      pts=flat,ngiiId=a['id'],ngiiAlias=a['an'],ngiiTile=a['_tile'],registerId=str(r['mgmBldrgstPk']),parcel=r['platPlc'],
      date=r['useAprDay'],footprintArea=round(p.area,2),registerArea=r['archArea'],osmChecks=o))
  ts['add'].append([d,a['fl'],r['heit'],flat])
 tree=sh.STRtree([w for w,a in vw])
 nt=sh.STRtree([w for w,a in ng])
 for k,j,n,ki,fl,h,y,p,seq in raw:
  if not p.intersects(within):continue
  overlap={d:round(q.intersection(p).area,5) for d,q,*_ in chosen if q.intersects(p)}
  assert sum(overlap.values())>0 and y<=2003 and fl<=4 and p.area<180
  matches=sorted([(p.intersection(vw[l][0]).area/p.area,int(l))for l in tree.query(p)],reverse=True)
  assert matches and matches[0][0]>.5
  v=vw[matches[0][1]][1]
  assert v['pnu'][:10] in bj
  edges={a['id']:round(q.intersection(p).area/p.area,5) for q,a in (ng[l]for l in nt.query(p))
         if a['k']!='BDK007' and q.intersection(p).area>1}
  assert all(frac<.04 for frac in edges.values())
  get_tile(k)['hide'].append(j)
  report['removed'].append(dict(site=site,key=k,index=j,name=n,year=int(y),floors=int(fl),pts=seq.round(2).reshape(-1).tolist(),
      pnu=v['pnu'],use=v['use'],gisId=v['id'],area=round(p.area,2),overlap=overlap,
      ngiiEdges=edges,reason='재건축 전 GIS 형상. 준공 대장과 정합한 공사 도형에 겹치며 대응하는 현행 NGII 건물 없음'))
 print(site,len(chosen),len(hold),round(separation,2))
report['tiles']=bundle
Path('refs/street-review/bld-estates.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by scripts/seoul/street-review/bld-estates.py. NGII BDK007 with MOLIT 2025 title heights.
// 각 동의 대장 번호·필지·공사 도형·OSM 중첩 검수·미채택 사유는 refs/street-review/bld-estates.json 참조.
import type { Correction } from './naruteoBuildingFix';
export const reviewedEstates: Record<string,Correction & {site:string}> = """
code+=json.dumps(bundle,ensure_ascii=False,separators=(',',':')).replace('],[','],\n[')+';\n'
generated('naruteoBuildingEstates.ts',code)
print('removed',len(report['removed']))
