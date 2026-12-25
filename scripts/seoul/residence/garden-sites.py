"""Numerical comparison and local-only map of registered building envelopes,
garden locations and walk triangles on the archived Smart Seoul aerial grid.
No photo pixels or panorama tiles are copied into derived output.
"""
from importlib import import_module
from pathlib import Path
import gzip,struct,json,math,html
import shapely as sh
import numpy as np
import pyproj
b=import_module('garden-bake')
geo=b.geo
from spatial import read,K,local
from atomic_write import atomic_write_text
root=geo.root
public=Path('public/seoul-estate-garden')
index=read(public/'index.json')
folder=public/index['key']
manifest,sites,parcels,active=geo.load_sites()
project=pyproj.Transformer.from_crs(4326,5179,always_xy=True)

def tiles(area):
    x,z,X,Z=area.bounds
    for i in range(math.floor((x-80)/1000),math.floor((X+80)/1000)+1):
        for j in range(math.floor((z-80)/1000),math.floor((Z+80)/1000)+1):
            yield i,j,f'{i}_{j}'

def sample(keys):
    ids=[i for i,s in enumerate(sites) if s[1] in keys]
    return sh.union_all(parcels.geometries[ids])
def xy(q):
    e,n=project.transform(127.115+q[:,0]/K,37.5025-q[:,1]/110574)
    return np.column_stack(((e-90112)*2,-(n-1192896)*2))

def analyse(area):
    sh.prepare(area)
    fields=[];mesh=[];registered=[];stands=[];walls=[]
    for i,j,k in tiles(area):
        f=folder/(k+'.bin')
        if f.exists():
            raw=gzip.decompress(f.read_bytes())
            _,i,j,v,r,n,_,_=struct.unpack_from('<4siiIIIII',raw)
            rows=np.frombuffer(raw,'u1',8*r,32+8*v).reshape(-1,8)
            q=rows[:,:4].copy().view('<u2')*.1+[i*1000,j*1000]
            fields.append(np.c_[q,rows[:,4:]][sh.contains_xy(area,*q.T)])
            paths=np.frombuffer(raw,'<u2',6*n,32+8*(v+r)).reshape(-1,3,2)*.1+[i*1000,j*1000]
            center=paths.mean(1)
            mesh.extend(paths[sh.contains_xy(area,*center.T)])
        st,peaks=b.treePts(k)
        registered.extend(st[sh.contains_xy(area,*st.T)])
        stands.extend(peaks[sh.contains_xy(area,*peaks[:,:2].T)])
        buildings=geo.current(k)[0]
        walls.extend(buildings.geometries[buildings.query(area,predicate='intersects')])
    f=np.vstack(fields) if fields else np.empty((0,6))
    roads={'drive':0.,'walk':0.,'net':0.}
    for kind,r,g,fid in geo.features(area.bounds):
        k='walk' if kind=='walkPaver' else kind
        if k in roads and g.geom_type=='LineString' and area.intersects(g):roads[k]+=area.intersection(g).length
    valid=np.array(mesh).reshape(-1,3,2)
    triangles=sh.polygons(valid) if len(valid) else []
    paving=float(sh.area(triangles).sum()) if len(valid) else 0
    trees=f[f[:,4]<5]
    metrics=dict(landM2=round(area.area),roadMetres={k:round(v) for k,v in roads.items()},pavingM2=round(paving),
                 existingCanopy=len(stands),streetOrLowCover=len(registered),trees=len(trees),shrubs=len(f)-len(trees),
                 inferredPlantingOnBareSoil=int((f[:,5]==4).sum()),models=np.bincount(f[:,4].astype(int),minlength=8).tolist(),
                 treeHeightRangeM=(np.percentile(trees[:,2]*.1,[5,50,95]).round(2).tolist() if len(trees) else []))
    return metrics,f,np.asarray(stands),walls,triangles

def overview(name,area,camera,angle,description):
    info,plants,stands,buildings,triangles=analyse(area)
    meta=read(camera) if camera else None
    if meta:
        x,z=local(meta['lon'],meta['lat'])
        url='../roadview/residence/'+meta['id']+f'/pan-{angle:03d}.jpg'
    else:x,z=area.centroid.coords[0]
    crop=sh.box(x-148,z-140,x+148,z+140)
    cx,cy=xy(np.array([[x,z]]))[0]
    a,b=int(cx)-384,int(cy)-270
    scene=[f'<svg viewBox="{a} {b} 768 540" role="img" aria-label="{name} 항공 대조">']
    for i in range(a//256,(a+768)//256+1):
        for j in range(b//256,(b+540)//256+1):
            src=f'../satellite/rapid/13/{i}_{-1-j}.png'
            if (root/src).exists():scene.append(f'<image x="{256*i}" y="{256*j}" width="256" height="256" href="{src}"/>')
    scene.append('<g class="overlay">')
    def path(g,style):
        if not crop.intersects(g):return
        for part in sh.get_parts(g):
            if part.geom_type!='Polygon':continue
            a=xy(np.array(part.exterior.coords))
            d=' '.join(f'{u:.1f},{v:.1f}' for u,v in a)
            scene.append(f'<polygon points="{d}" class="{style}"/>')
    path(area,'boundary')
    for p in buildings:path(p.simplify(.13),'tower')
    for t in triangles:path(t,'path')
    for rows,kind in [(stands,'canopy'),(plants,'gardens')]:
        if not len(rows):continue
        idx=sh.contains_xy(crop,*rows[:,:2].T)
        for p,(u,v) in zip(rows[idx],xy(rows[idx,:2])):
            if kind=='canopy':r,c=p[2]*2,'existing'
            elif p[4]>=5:r,c=max(.72,p[3]*.1),'shrub'
            else:r,c=p[3]*.1,'new' if p[5]==4 else 'tree'
            scene.append(f'<circle cx="{u:.1f}" cy="{v:.1f}" r="{r:.1f}" class="{c}"/>')
    if meta:
        t=math.radians(angle)
        scene.append(f'<circle cx="{cx}" cy="{cy}" r="6" class="pano"/><path d="M{cx} {cy}l{math.sin(t)*48} {-math.cos(t)*48}" class="ray"/>')
    scene.append('</g></svg>')
    view=''.join(scene)
    if meta:
        view+=f'<figure><img loading="lazy" src="{url}" alt="{name} 거리뷰 {angle}°"><figcaption>{meta["photodate"][:10]} · {angle}°</figcaption></figure>'
    label=f'{info["trees"]:,} / {info["shrubs"]:,}'
    line=f'기존 수관 {info["existingCanopy"]:,} · 교목 / 저목 {label} · 보도 마감 {info["pavingM2"]:,}m²'
    return info,f'<section><h2>{name}</h2><p>{description}</p><div class="grid">{view}</div><p class="stat">{line}</p></section>'

pairs=[
 ('송파 헬리오시티',['w474304292'],None,0,'중앙 산책축과 나란한 수목 열 및 놀이터 경계를 보존한다. 사유 보도는 내부 선형이며 주변 공도와 구분한다.'),
 ('잠실 리센츠',['r6114968'],23,284,'2010년 9월의 내부 블록 포장과 소나무 줄은 당시의 단서다. 현재의 수고와 위치는 보관된 항공과 수관 자료를 우선한다.'),
 ('래미안 라그란데',['w969454424'],1,104,'항공은 공사 중이다. 준공 후 2026년 이문로35길의 저목과 보도, 건축물대장의 동별 외곽을 우선했다.'),
 ('신반포 메이플자이',['w998065952','w998065953'],20,104,'2026년 7월 순환로 안쪽 유리 캐노피와 기단, 낮은 둥근 관목, 반대쪽 투톤 보행면을 대조했다.'),
 ('올림픽파크 포레온',['w1428384215','w1428384214','w1428384208','w1428384209','w628196160'],8,239,'서쪽 석축의 방향과 층수를 확인했다. 표고·HD 차도 경계에 의한 추정이며 개별 돌과 철책은 실측값이 없다.'),
 ('래미안 원페를라',['w1580163511'],16,104,'촬영 시점과 준공 시점이 다른 부분을 구분한다. 진입부와 보도에서 물러난 곳의 수종과 수고는 추정이다.'),
 ('래미안 원베일리',['w412953594'],13,104,'반포대로의 가로수와 단지 안쪽을 분리했다. 위치 차이가 큰 내부 거리뷰는 사용하지 않았다.'),
 ('고덕 온빛채',['w1470249125'],None,0,'현행 단지 경계와 동별 외곽에 대조했다. 등록한 1층 공동복지시설에는 조경을 추가하지 않는다.'),
]
if __name__=='__main__':
    notes={}
    htmls=[]
    for name,keys,number,angle,description in pairs:
        meta=next((f for f in Path('refs/roadview/residence').glob('*/meta.json') if number in read(f)['points']),None) if number else None
        area=sample(keys)
        info,body=overview(name,area,meta,angle,description)
        notes[name]=dict(ids=keys,**info)
        print(name,info['trees'],info['shrubs'],info['existingCanopy'],info['pavingM2'],flush=True)
        htmls.append(body)
    atomic_write_text(root/'garden-sites.json',json.dumps(dict(key=index['key'],sites=notes),ensure_ascii=False,indent=2))
    page="""<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>서울 단지 조경 대조</title><style>
body{background:#142124;color:#f1efe7;margin:auto;padding:2.6vw;font:16px/1.6 'Malgun Gothic',sans-serif;max-width:1350px;word-break:keep-all}
section{border-top:1px solid #46575a;margin-top:30px}h1,h2{letter-spacing:-.06em}h2{margin-bottom:.35rem}
header{position:sticky;top:0;padding:.8rem 0;background:#142124ed;z-index:2}
.grid{display:grid;grid-template-columns:1.23fr 1fr;align-items:center;gap:1.5rem}svg,img{display:block;width:100%;background:#182929}
figure{margin:0}figcaption,.stat{color:#a9c7c5;font-size:.9rem;margin:.72rem 0}
.overlay{opacity:var(--opacity,.85)}.boundary{fill:none;stroke:#ef9dbf;stroke-width:2}
.tower{stroke:#fff;stroke-width:1.1;fill:#ffffff12}.path{fill:#edcc88;stroke:#edcc88;stroke-width:.3}
.existing{fill:none;stroke:#65b9ff;stroke-width:.85}.tree{fill:#8fff85bb;stroke:#1b5b37;stroke-width:.5}
.new{fill:#f3bb55bb;stroke:#cc6122;stroke-width:.7}.shrub{fill:#d6f6b8}.pano{fill:#ff4e44;stroke:white;stroke-width:2}.ray{stroke:#ff574a;stroke-width:3}
input{width:120px;vertical-align:middle}strong{color:#f4d69d}
@media(max-width:780px){.grid{grid-template-columns:1fr}}
</style><h1>서울 단지 조경 대조</h1>
<p>스마트서울맵 보관 항공과 네이버 거리뷰를 나란히 놓았다. 카메라와 투영 중심 차이, 건물 옆면의 기울기, 공사 연도 차이를 감안해 지붕보다 지상 접점을 비교한다. 지점별 수치는 두 특별 모델의 수목을 제외한 단지 전체 생성 후보 집계다.</p>
<header><label>중첩 <input type="range" min="0" max="100" value="85" oninput="document.body.style.setProperty('--opacity',this.value/100)"></label>
 · 흰 선 건물 · 파랑 기존 수관 · 연두 녹지 내 추정 교목 · 옅은 점 관목 · <strong>주황 옛 공사장 추정 교목</strong> · 황토색 보행면 · 빨강 카메라</header>"""
    page+=''.join(htmls)+'<p>서울특별시 · 국토지리정보원 · 환경부 · © OpenStreetMap contributors · WRI &amp; Meta. 보관 자료는 로컬 검수에만 쓰며 재배포하지 않는다.</p></html>'
    atomic_write_text(root/'garden-overlay.html',page)
