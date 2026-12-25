"""Retire only matched obsolete SBLD records, leaving source geometry and all indices intact."""
from pathlib import Path
import hashlib,sys,json,struct,runpy
import numpy as np
import shapely as sh
from shapely.geometry import Polygon,shape
from shapely.affinity import translate
m=runpy.run_path(str(Path(__file__).with_name('approach-boundaries.py')))
ref=Path('refs/residence')
read=m['read']
D={int(k):v for k,v in read(ref/'approach-lowrise.json').items()}
H=read(ref/'approach-district-layers.json')
def probe(p):
 parts=[[],[],[]]
 for k in m['near_files'](*p.centroid.coords[0],160):
  g,cl=m['terrain'](k)
  for i in g.query(p):parts[cl[i]].append(g.geometries[i].intersection(p))
 return [round(sh.union_all(v).area,2)for v in parts]
def roads(n,p):
 d=H[str(n)];out={}
 for name,row,t in d['osm']:
  if not t.get('highway'):continue
  g=translate(shape(row),d['x'],d['z'])
  if p.intersects(g):out[name]=round(p.intersection(g).length,2)
 return out
def reason(n,r,s):
 i=r['j'];v=r['k']
 stale=r['gis']>=.99 and not r['titles']
 if n==26 and v=='-4_-12' and i in (2183,2220,2221):
  assert stale and s['osmThrough'].get('w1456459309',0)>7.4
  assert r['ng']==0 or r['ngRow']['k']=='BDK005'and r['ngRow']['fl']==1
  return '2026-07-01의 194·239·284°에서 보행로와 수림대. w1456459309가 구필지를 직접 관통하며 대장에 당시 주택·점포가 없음. 일부 겹친 1층 BDK005는 원래 주택동과 용도·면적 불일치'
 if n==41 and v=='-15_1' and i in (2413,2419,2423,2425,2426,2427,2428,2434,2435):
  assert stale and r['ng']==0 and r['inside']>.47 and r['gisRow']['pnu'].startswith('116201010020101')
  return '관악구 봉천동 산101 옛 필지. 대장·현 수치지도에 구형 공동주택 대응 없음. 현 단지 내 92.92% 편입된 남동측 잔여 행'if i==2413 else '관악구 봉천동 산101 옛 필지. 대장·현 수치지도에 구형 공동주택 대응 없음. 2026-07-27 104·149·194·239·284°의 난간 안쪽 저지대 및 신축 부지와 대조'
 if n==95 and v=='-27_-7' and i in (2713,2714,2718,2837):
  assert stale and r['ng']==0 and s['road']>=57.5 and s['deck']==0
  return '현행 HD 차도와 겹친 공항동 구필지. 2026-08-11 000·060·104·284·329°에서 마곡중앙1로와 보행 공간으로 확인. 현 수치지도·대장에 옛 주택 없음'
 return ''
def hold(n,r,s):
 if n==39 and r['j'] in (3125,3134):return '동쪽 불투명 가림막 뒤. 현 NGII 1층 BDK005와 부분 중첩하며 현장 사진만으로 내부 잔존 여부 판독 불가'
 if r['ng']>.8:return '현 수치지도와 대응. 기존 건축물 유지'
 if r['titles']:return '필지에 건축물대장 기록 잔존. 현장 소멸 확인 전 유지'
 if r['inside']<.5:return '경계 바깥 또는 경계부에 위치. 전면 시점과 현행 도로 중첩 근거 부족'
 return '구형 GIS·신축 부속도형 혼재 가능. 현장 및 대장 대조 미확정'
result=dict(tiles={},removed=[],held=[])
index=read('public/seoul-bld/index.json')['tiles']
checks={}
for n,d in D.items():
 for r in d['stock']:
  p=Polygon(np.asarray(r['pts']).reshape(-1,2)).buffer(0)
  road,deck,walk=probe(p);key=r['k'];i=r['j']
  s=dict(key=key,index=i,site=d['site'],camera=n,pts=r['pts'],road=road,deck=deck,walk=walk,osmThrough=roads(n,p),
   kind=r['kind'],floors=r['floors'],year=r['year'],oldName=r['name'],oldMetres=r['height'],inside=r['inside'],ngiiOverlap=r['ng'],
   gisCoverage=r['gis'],pnu=r['gisRow'].get('pnu'),titleCount=len(r['titles']))
  why=reason(n,r,s)
  if not why:
   result['held'].append(dict(s,reason=hold(n,r,s)));continue
  result['removed'].append(dict(s,reason=why))
  raw=Path('public/seoul-bld/'+key+'.bin').read_bytes()
  digest=hashlib.sha1(raw).hexdigest()[:8];assert digest==index[key][2]
  table=result['tiles'].setdefault(key,dict(digest=digest,hide=[]));table['hide'].append(i)
  t=checks.setdefault(key,dict(digest=digest,rows=[]))
  x,z,rows=struct.unpack_from('<iiI',raw,8);assert i<rows
  t['rows'].append([i,r['kind'],r['floors'],round(10*r['height']),r['year'],len(r['pts'])//2,round((r['pts'][0]-x)*20),round((r['pts'][1]-z)*20)])
corrected=runpy.run_path(str(Path(__file__).with_name('approach-bailey.py')))['bailey']()
out='// Generated row signatures from scripts/seoul/residence/approach-clear.py.\n'
out+='import type { Tile } from \'./rapidBuildings\';\n'
out+='import { estateFacilities } from \'./estateExpansionAnnexData\';\n\n'
out+='export const obsoleteEstates:Record<string,{digest:string;rows:number[][]}> = {\n'
for key,t in checks.items():out+='  '+json.dumps(key)+': '+json.dumps(t,separators=(',',':'))+',\n'
out+='};\n\n'
out+='type NameRow=[number,number,number,number,number,number,number,number,string,string,number,number];\n'
out+='export const reconciledNames:Record<string,{digest:string;rows:NameRow[]}> = {\n'
for key,t in corrected.items():out+='  '+json.dumps(key)+': '+json.dumps(t,ensure_ascii=False,separators=(',',':'))+',\n'
out+='''};

function sameFootprint(t:Tile,i:number,kind:number,floors:number,height:number,year:number,count:number,x:number,z:number){
  if(i>=t.n||!Number.isFinite(t.cx[i])||t.titles?.has(i))return false;
  const ring=t.ringStart[i],v=t.vertStart[ring];
  return t.small[i*8]===kind&&t.small[i*8+2]===floors&&t.year[i]===year&&t.h[i]===height&&
     t.vertStart[ring+1]-v===count&&t.verts[v*2]===x&&t.verts[v*2+1]===z;
}

// The signed rows are old footprints obstructing the surveyed roads or
// rebuilt estates. Keep source vertices and every downstream index stable.
export function clearFormerBuildings(t:Tile,digest:string):Tile{
  // Keep the heights of the residential towers, the floor count of each
  // facility and the original index. Only its own register can set height.
  const annex=estateFacilities[t.key];
  if(annex?.digest===digest)for(const [i,k,f,h,y,n,x,z,fc,from,to,kind,style,year,metres]of annex.rows){
    if(!sameFootprint(t,i,k,f,h,y,n,x,z)||t.small[i*8+1]!==fc||t.names[t.name[i]]!==from)continue;
    const idx=t.names.indexOf(to);
    t.name[i]=idx<0?t.names.push(to)-1:idx;
    t.year[i]=year;
    t.small[i*8]=kind;t.small[i*8+1]=style;
    if(metres){
      if(!(t.h instanceof Float64Array))t.h=Float64Array.from(t.h);
      t.h[i]=metres*10;
      t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    }
  }
  // Two replacement footprints retain their original geometry. A zero
  // replacement height leaves the estimated height and its flags intact.
  const names=reconciledNames[t.key];
  if(names?.digest===digest)for(const [i,k,f,h,y,n,x,z,from,to,year,dm]of names.rows){
    if(!sameFootprint(t,i,k,f,h,y,n,x,z)||t.names[t.name[i]]!==from)continue;
    const idx=t.names.indexOf(to);
    t.name[i]=idx<0?t.names.push(to)-1:idx;
    t.year[i]=year;
    if(dm){
      t.h[i]=dm;
      t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    }
  }
  const entry=obsoleteEstates[t.key];
  if(!entry||entry.digest!==digest)return t;
  for(const [i,kind,floors,height,year,count,x,z]of entry.rows){
    if(sameFootprint(t,i,kind,floors,height,year,count,x,z))t.cx[i]=Infinity;
  }
  return t;
}
'''
target=Path('src/character/world/seoul/estateExpansionClear.ts')
if '--write'in sys.argv:target.write_text(out,'utf8')
else:assert target.read_text('utf8')==out
m['write'](ref/'approach-clear.json',result)
print('retired',len(result['removed']),'held',len(result['held']),result['tiles'])
