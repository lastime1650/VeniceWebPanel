"""Reference-only audit. Run from the repository root in PowerShell 5.1.
The saved browser images are never sampled or included in the application."""
import runpy
from collections import defaultdict
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name('approach-boundaries.py')))
globals().update({k:v for k,v in m.items() if not k.startswith('_')})
from shapely.affinity import translate
src=Path('refs/residence')
layers=read(src/'approach-layers.json')
raw=read(src/'approach-rings.json')
deck=read(src/'reconcile-deck.json')
rigs={1:[1,2,117,109,110,111,112,118,119],16:[100,103,101,16,102,104],6:[6,105,106],24:[24,107,108,115,116],23:[23],42:[42]}
centres={1:x1((-118,24)),16:world((16,10)),6:pnt(6),24:pnt(24),23:pnt(23),42:pnt(42)}
if '86'in raw:
 rigs[86]=[86];centres[86]=pnt(86)
 dist=read(src/'approach-district-layers.json')['86'];tx,iv,bb=frames[86]
 layers['86']={k:[[a,tx(translate(shape(p),*pnt(86))).__geo_interface__]for a,p,t in dist[k]] for k in ('osm','ngiiRoad','ngiiWalk','seoulA004')}
if '26'in raw:
 rigs[26]=[26];centres[26]=pnt(26)
 dist=read(src/'approach-district-layers.json')['26'];tx=frames[26][0]
 layers['26']={k:[[a,tx(translate(shape(p),*pnt(26))).__geo_interface__]for a,p,t in dist[k]]for k in ('osm','ngiiRoad','ngiiWalk','seoulA004')}
if 143 in C:rigs[1].extend([142,143,144])
for j,members in [(145,[145]),(146,[146,147,148]),(149,[149]),(150,[150,151]),(152,[152,153])]:
 if str(j)not in raw:continue
 rigs[j]=members;centres[j]=pnt(j)
 source=read(src/'approach-district-layers.json');tx=frames[j][0];layers[str(j)]={}
 for k in ('osm','ngiiRoad','ngiiWalk','seoulA004'):
  groups=defaultdict(list)
  for n in members:
   for a,p,t in source[str(n)][k]:groups[a].append(tx(translate(shape(p),*pnt(n))))
  layers[str(j)][k]=[[a,unary_union(v).__geo_interface__]for a,v in groups.items()]
def gshape(row):
 return Polygon(np.array(row[0]).reshape(-1,2),[np.array(r).reshape(-1,2)for r in row[1:]])
def polyParts(g):
 for p in getattr(g,'geoms',[g]):
  if p.geom_type=='Polygon' and not p.is_empty:yield p
def hdlayers(window):
 groups=[[],[],[]];trees=[]
 x,z=window.centroid.coords[0];pad=max(x-window.bounds[0],z-window.bounds[1])+65
 for k in near_files(x,z,pad):
  tr,cl=terrain(k)
  for i in tr.query(window):
   groups[cl[i]].append(tr.geometries[i].intersection(window))
 return [unary_union(g)for g in groups]
def coverage(n):
 x,z=pnt(n);q=Point(x,z);D,bt,W=hdlayers(q.buffer(18));ground=[]
 for name,g in [('road',D),('deck',bt),('walk',W)]:
  if g.contains(q):ground.append(name)
 j=next((id for id,v in rigs.items()if n in v),None)
 d=raw[str(j)]if j else {}
 extent=[kind for kind,p in d.items()if any(gshape(row).contains(q)for row in p)]
 cam=C[n]
 return dict(id=cam['id'],photodate=cam.get('photodate'),title=cam.get('title'),x=round(x,3),z=round(z,3),hd=ground,
    plan=extent,panoramas=len(cam['shots']),source='../roadview/residence/'+cam['id']+'/meta.json')
def grid(x,z):
 e,n=transformer.transform(127.115+x/K,37.5025-z/110574)
 return (e-90112)*2,(n-1192896)*2
def deserial(points):
 return Polygon(np.array(points).reshape(-1,2))
def overview(j,groups):
 x,z=centres[j];E,N=grid(x,z);extent=930 if j==1 else 640 if j==26 else 562 if j==120 else 440 if j in (6,16,24,146,149) else 288
 left,top=round(E-extent*.5),round(N+extent*.5)
 def project(points):
  a=np.array(points).reshape(-1,2)
  if not len(a):return []
  e,n=grid(*a.T)
  return np.column_stack((e-left,top-n)).round(1).reshape(-1).tolist()
 tiles=[];missing=0
 for i in range(left//256,(left+extent-1)//256+1):
  for k in range((top-extent)//256,(top-1)//256+1):
   key=f'{i}_{k}'
   if Path('refs/satellite/rapid/13/'+key+'.png').exists():tiles.append([key,i*256-left,top-k*256-256])
   else:missing+=1
 display=[]
 for kind,geom in groups:
  for g in polyParts(geom):
   display.append({'pts':project(g.exterior.coords),'type':kind,'holes':[project(v.coords)for v in g.interiors]})
 return dict(width=extent,tiles=tiles,missing=missing,buildings=display,
    points={str(n):project([pnt(n)])for n in rigs[j]if n in C})
def summary(j):
 tx,iv,bb=frames[j]
 r,w=[unary_union([gshape(g)for g in raw[str(j)][k]])for k in ('carr','walk')]
 b=r.union(w).envelope.buffer(32).envelope
 H,D,W=hdlayers(b)
 road=tx(r);paved=tx(w);T,A=garden(j)
 stock=list(bld(j))
 solids=[(a['name'],tx(deserial(a['pts'])))for a in deck['solids']if a['frame']==j and not a['overhead']]
 collisions=[]
 for k,g in stock+solids:
  if g.intersects(road)and road.intersection(g).area>.0001:collisions.append([k,round(road.intersection(g).area,3)])
 old=unary_union([p for k,p in stock])
 def area(g):return round(g.area,3)
 ng=layers.get(str(j),{})
 cmp={}
 for k,rows in ng.items():
  ref=unary_union([shape(g)for _,g in rows])
  if k=='osm':
   cmp[k]=dict(records=len(rows),roadLength=round(ref.intersection(road).length,2),walkLength=round(ref.intersection(paved).length,2),
    roadSources=[key for key,v in rows if shape(v).intersects(road)],walkSources=[key for key,v in rows if shape(v).intersects(paved)])
  else:cmp[k]=dict(records=len(rows),area=area(ref),roadArea=area(ref.intersection(road)),walkArea=area(ref.intersection(paved)))
 meta=dict(carr=area(r),walk=area(w),driveInOriginalDrive=area(r.intersection(H)),driveInOriginalWalk=area(r.intersection(W)),
  walkInOriginalWalk=area(w.intersection(W)),walkInOriginalDrive=area(w.intersection(H)),newRoad=area(r.difference(H)),newWalk=area(w.difference(W.union(H))),
  deckConflict=area(D.intersection(r.union(w))),driveInBuilding=area(old.intersection(road)),walkInBuilding=area(old.intersection(paved)),
  driveConflicts=collisions,walkInGardenWalk=area(A.intersection(paved)),driveInGardenWalk=area(A.intersection(road)),
  rawPlantCentresBeforeScreening=dict(drive=int(sh.contains_xy(road,*T.T).sum()),walk=int(sh.contains_xy(paved,*T.T).sum())),layers=cmp)
 compare=[('old',H),('oldwalk',W),('road',r),('hold',w)]
 for a in deck['solids']:
  if a['frame']==j and not a['overhead']:compare.append(('pier',deserial(a['pts'])))
 return meta,overview(j,compare)
transformer=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
if '120'in raw:
 rigs[120]=[120,121,122];centres[120]=x1((181,-2))
 survey=read(src/'approach-district-layers.json')
 layers['120']={}
 for k in ('osm','ngiiRoad','ngiiWalk','seoulA004'):
  groups=defaultdict(list)
  for n in (120,121,122):
   for a,p,t in survey[str(n)][k]:groups[a].append(t1(translate(shape(p),*pnt(n))))
  layers['120'][k]=[[a,unary_union(v).__geo_interface__]for a,v in groups.items()]
meta={};maps={}
for n in rigs:meta[n],maps[n]=summary(n)
# The terrain falloff is checked in the TS sampler at half metre
# intervals on neighbouring facades, HD borders and mapped planting.
checks={}
for n in (150,152):
 if n not in rigs:continue
 tx,iv,bb=frames[n]
 room=box(*bb)
 t,_=garden(n)
 R,W=junction(n)
 def samples(geom):
  return np.asarray(sh.get_coordinates(geom.segmentize(.49))).round(4).tolist()
 def edgePoints(g):
  if g is None or g.is_empty:return []
  return samples(g.intersection(room))
 h,d,w=hdlayers(Polygon(iv(np.array(room.exterior.coords))))
 checks[n]=dict(stock={k:edgePoints(g.boundary)for k,g in bld(n)if g.intersects(room)},
   oldHD=edgePoints(tx(h).boundary),oldWalk=edgePoints(tx(w).boundary),
   trees=t[sh.contains_xy(R.union(W),*t.T)].round(4).tolist())
write(src/'approach-court-edges.json',checks)
result={'sites':meta,'cameras':{n:coverage(n) for n in sorted(C) if n<=44 or n==86 or 99<=n<=122 or 142<=n<=153}}
write(src/'approach-validation.json',result);write(src/'approach-plans.json',maps)
print('Missing ground in HD',[(n,cam['plan']) for n,cam in result['cameras'].items()if not cam['hd']])
for j,d in meta.items():print(j,'carr/walk',d['carr'],d['walk'],'collisions',d['driveConflicts'],'deck',d['deckConflict'],'walk in stock',d['walkInBuilding'],'in path',d['driveInGardenWalk'])
# File:// inspection page. The HTML links only to the saved aerial and camera references.
def emit_index():
 from html import escape
 names={1:'이문로35길',6:'양재대로84길',16:'방배로31길',23:'잠실 리센츠',24:'명일로',42:'고덕 온빛채'}
 if 86 in rigs:names[86]='정릉로52길'
 if 120 in rigs:names[120]='이문로 동측 진입로'
 if 26 in rigs:names[26]='동일로139길'
 if 145 in rigs:names[145]='이문로42길 출입로'
 if 146 in rigs:names[146]='이문동 동측 골목'
 if 149 in rigs:names[149]='이문로34길 남측'
 if 150 in rigs:names[150]='우성 12동 주차면'
 if 152 in rigs:names[152]='신동아리버파크 103동'
 def path(points):return 'M'+' '.join(map(str,points))+'Z'
 out=['''<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>재건축 단지 가로 비교</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;background:#101924;color:#f1f2f0;font:15px/1.65 "Malgun Gothic",sans-serif;max-width:1480px;padding:3vw}
h1,h2,p{margin:.2rem 0 .55rem}h1{font-size:clamp(24px,3.1vw,39px)}h2{font-size:23px}
header{margin-bottom:22px}nav{padding:13px 5px;background:#101924;position:sticky;top:0;border-block:1px solid #344457;z-index:2}
main{display:grid;gap:28px;margin:34px 0;grid-template-columns:minmax(360px,1.22fr) 1fr;scroll-margin:80px}
svg{width:100%;display:block;background:#1b2430}a{color:#9be1f3;text-underline-offset:3px;margin-inline-end:11px}
label{margin-right:16px;font-weight:bold;cursor:pointer}input{accent-color:currentColor}
path{fill-opacity:.23;stroke-width:1.3;fill-rule:evenodd;vector-effect:non-scaling-stroke}
aside{display:flex;flex-direction:column;justify-content:center;gap:12px}
figure{margin:0}figure img{width:100%;display:block}
select,button{border:1px solid #527190;background:#17283a;color:#eee;padding:.4rem .6rem;border-radius:3px;margin:0 5px 6px 0}
small{color:#becad8}figcaption{padding:6px 0;font-size:14px}
@media(max-width:830px){main{grid-template-columns:1fr;gap:8px}nav{position:static}main{scroll-margin:10px}}
</style><header><h1>재건축 단지 가로 비교</h1><p>항공과 도로 원자료 위에 준공 후 관찰한 접속부를 겹쳤다. 촬영점 번호를 바꾸면 각 지점의 수평과 상향 사진을 볼 수 있다.</p>
<small>항공 촬영일이 공개되지 않아 구형 건물과 공사 중인 부지가 보인다. 항공 및 거리뷰는 대조용이며 렌더링에 사용하지 않았다. 좌표 단위는 m이다.</small></header>''']
 palette={'aerial':'#eee','old':'#8ab0df','oldwalk':'#be9ddf','road':'#4bead0','hold':'#fed665','pier':'#ff755c'}
 out.append(''.join(f'<a href="#p{n}">{name}</a>' for n,name in names.items()))
 out.append('<nav>')
 for k,title in zip(palette,['항공','원 차도','원 보도','접속 차도','접속 보도','교각·계단 등']):
  out.append(f'<label style="color:{palette[k]}"><input type="checkbox" checked data-layer="{k}">{title}</label>')
 out.append('</nav>')
 camData={}
 for n,name in names.items():
  p=maps[n];side=p['width'];info=meta[n];out.append(f'<main id="p{n}"><section><h2>{name}</h2><svg viewBox="0 0 {side} {side}" role="img" aria-label="{name} 중첩도"><g class="aerial">')
  for key,x,y in p['tiles']:out.append(f'<image x="{x}" y="{y}" href="../satellite/rapid/13/{key}.png" width="256" height="256"/>')
  out.append('</g>')
  for q in p['buildings']:
   k=q['type'];cl=palette[k];d=path(q['pts'])+''.join(map(path,q['holes']))
   out.append(f'<path d="{d}" class="{k}" fill="{cl}" stroke="{cl}"/>')
  for i,(x,y)in p['points'].items():
   r=side*.009
   out.append(f'<circle id="cam{i}" cx="{x}" cy="{y}" r="{r:.1f}" fill="#ff8b25" stroke="#222"/>')
  out.append(f'<path d="M14 {side-22}h40" stroke="white" fill="none"/><text x="15" y="{side-30}" fill="white" font-size="12" stroke="#111" stroke-width="2" paint-order="stroke">20 m</text></svg>')
  out.append(f'<small>접속면 전체 폭 기준 차도 {info["carr"]:,.1f}㎡ · 보도 {info["walk"]:,.1f}㎡ · 기존 차도와 연결부 {info["driveInOriginalDrive"]:,.1f}㎡ 중첩</small></section>')
  cams=[C[k]for k in rigs[n] if k in C]
  out.append(f'<aside data-scene="{n}"><div><select aria-label="촬영 지점">')
  for k in rigs[n]:
   if k not in C:continue
   c=C[k];camData[k]=[c['id'],[a['file']for a in c['shots']]]
   out.append(f'<option value="{k}">{k:03} · {escape(c["photodate"][:10])}</option>')
  out.append('</select><select aria-label="촬영 방향"></select></div><figure><a target="_blank" rel="noreferrer"><img alt="거리 대조" loading="lazy"></a><figcaption></figcaption></figure></aside></main>')
 out.append('<script>const source='+json.dumps(camData)+''';
for(const c of document.querySelectorAll('input'))c.onchange=()=>document.querySelectorAll('.'+c.dataset.layer).forEach(layer=>layer.style.display=c.checked?'':'none');
for(const el of document.querySelectorAll('aside')){
 const [site,angle]=el.querySelectorAll('select'),photo=el.querySelector('img'),caption=el.querySelector('figcaption');
 const preferred={1:284,6:284,16:60,23:194,24:239,26:239,42:104,86:239,120:104,145:239,146:194,149:194,150:60,152:194};
 function show(){
   const [id]=source[site.value],file=angle.value;
   photo.src='../roadview/residence/'+id+'/'+file;
   photo.parentElement.href=photo.src;
   caption.textContent=file+' · '+id;
   el.parentElement.querySelectorAll('circle').forEach(c=>{c.style.fill=c.id==='cam'+site.value?'#ff3b20':'#ffe879';c.style.stroke=c.id==='cam'+site.value?'white':'black'});
 }
 function update(){
   const [,files]=source[site.value];angle.replaceChildren(...files.map(f=>new Option(f.replace('pan-','').replace('.jpg','°'),f)));
   const pick='pan-'+String(preferred[el.dataset.scene]).padStart(3,'0')+'.jpg';if(files.includes(pick))angle.value=pick;
   show();
 }
 site.onchange=update;angle.onchange=show;update();
}
</script></html>''')
 (src/'approach.html').write_text(''.join(out),'utf8')
emit_index()
