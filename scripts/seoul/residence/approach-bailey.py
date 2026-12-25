"""Cross-match surviving low rises against NGII, OSM and both eras of parcels."""
import runpy,hashlib,struct
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name("approach-lowrise.py")))
globals().update({k:v for k,v in m.items()if not k.startswith('_')})
def bailey():
 k='-11_-1'
 raw=Path('public/seoul-bld/'+k+'.bin').read_bytes()
 digest=hashlib.sha1(raw).hexdigest()[:8]
 assert digest==read('public/seoul-bld/index.json')['tiles'][k][2]
 x,z,n=struct.unpack_from('<iiI',raw,8)
 q=Point(-10267,-349)
 P=outline('-3_-1',412953594)
 omit={r['index']for r in EC['removed']+ER['removed']+RET['removed']if r['key']==k}|set(RB.get(k,{}).get('hide',[]))
 G={f:list(source(q.buffer(205),f))for f in ['ngii','osm','vw']}
 old={'반포경남아파트','남서울교회 선교센터'}
 reg=regfile('1165010700')
 rec=[v for v in reg if v['bldNm']=='반포우체국' and v['bun']=='0001' and v['ji']=='0005']
 assert len(rec)==1 and rec[0]['grndFlrCnt']==5 and rec[0]['heit']==23.1 and rec[0]['useAprDay']=='20231011'
 rec=dict(rec[0]);rec['mgmBldrgstPk']=str(rec['mgmBldrgstPk'])
 changes=[];kept=[];rows=[]
 for _,i,name,kind,fl,h,y,g,xy in items(k):
  if i in omit or g.distance(q)>=160 or g.intersection(P).area<g.area*.5:continue
  if name not in old:
   kept.append(dict(index=i,name=name,fl=int(fl),metres=round(float(h),2),year=int(y),area=round(g.area,1)))
   continue
  assert i in (83,166)
  matches={}
  for f,rs in G.items():
   entries=[dict(row=r,cover=round(g.intersection(p).area/g.area,5),area=round(p.area,2))for p,r in rs if p.intersects(g)]
   if entries:matches[f]=max(entries,key=lambda r:r['cover'])
  prev=matches['vw']['row']['pnu']
  assert not any(d['bun']==prev[11:15] and d['ji']==prev[15:19]for d in reg)
  ng=matches['ngii']['row']
  assert matches['ngii']['cover']>=.997 and ng['fl']==fl
  if i==83:
   assert ng['id']=='B0010000000RDOKRF'and ng['nm']=='래미안원베일리아파트'
   corrected=ng['nm'];year=dm=0
   why='NGII 저층부 1층 12㎡와 일치. 종전 GIS 619㎡·12층 속성에 의한 명칭과 연도만 철회. 정확한 동·준공연도 미배정, 기존 추정 높이 3.4m 유지'
  else:
   assert ng['id']=='B0010000000RDQF3O'and ng['an']=='서울반포우체국'
   assert matches['osm']['cover']>.94 and matches['osm']['row']['id']=='w413280013' and matches['osm']['row']['t']['name']==ng['an']
   corrected=ng['an'];year=int(rec['useAprDay'][:4]);dm=round(rec['heit']*10)
   why='NGII 5층, OSM 건물명과 94% 이상 일치. 반포동 1-5번지 현 대장의 지상 5층과 높이·연도 적용. 기존 249.8㎡ 외곽은 대장 건축면적 272.02㎡와 달라 확장하지 않음'
  sig=[i,int(kind),int(fl),round(float(h)*10),int(y),len(xy),round((xy[0,0]-x)*20),round((xy[0,1]-z)*20)]
  changes.append(dict(index=i,stock=name,matched=corrected,stockYear=int(y),year=year,stockH=round(float(h),1),height=dm/10 if dm else None,
    area=round(g.area,2),pts=xy.round(3).reshape(-1).tolist(),reason=why,matches=matches,formerParcelTitleCount=0,register=rec if i==166 else None))
  rows.append([*sig,name,corrected,year,dm])
 assert len(changes)==2
 write(ref/'approach-bailey.json',dict(key=k,digest=digest,changes=changes,kept=kept,way=412953594,within=160))
 return {k:dict(digest=digest,rows=rows)}
if __name__=='__main__':print(bailey())
