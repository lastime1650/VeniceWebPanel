"""Bake 5 m water height and signed shore distance, and a 40 m relief/canopy grid.
Run survey.mjs first. All coordinates use the existing Seoul origin and datum.

terrain-river (2026-12-14): parametrised.
  python -I -X utf8 scripts/seoul/landscape/bake.py [ground_dir=public/seoul-ground] [out_dir=data/seoul/ground/river/landscape] [levels.npz]
  - writes to a staging folder (never straight into public/); publish with scripts/seoul/terrain/river_publish.py landscape <out_dir> [public dir]
  - levels.npz (terrain-river river_levels.py): official / data water levels. Where given, the water surface uses them
    (nearest value within 60 m of an OSM water node) instead of the low quantile of shore ground (which after riverbed lowering put the Han 4 m low).
"""
from pathlib import Path
import gzip, json, math, struct, sys
import os
import numpy as np
from scipy import ndimage as ndi
from shapely import Polygon, intersects_xy
from PIL import Image
sys.path.insert(0,'scripts/seoul/terrain')
from tileread import read_tile
base=Path(sys.argv[1] if len(sys.argv)>1 else 'public/seoul-ground')
out=Path(sys.argv[2] if len(sys.argv)>2 else 'data/seoul/ground/river/landscape')
out.mkdir(parents=True,exist_ok=True)
LVP=sys.argv[3] if len(sys.argv)>3 else None
idx=json.loads((base/'index.json').read_text('utf8'))
assert idx['step']==5 and idx['bounds']==[-32000,-30000,12000,20000]
ny,nx=10001,8801
H=np.zeros((ny,nx),np.float32)
for k in idx['tiles']:
    x,z,n,step,h=read_tile(base/(k+'.bin'))
    i,j=(x+32000)//5,(z+30000)//5
    H[j:j+n,i:i+n]=h
LV=None
if LVP:
    Z_=np.load(LVP); LV=np.full((ny,nx),np.nan,np.float32)
    for k in Z_.files:
        if '_' not in k or k.startswith('meta') or k.startswith('cls'):continue
        tx,tz=map(int,k.split('_'));a,b=(tx*1000+32000)//5,(tz*1000+30000)//5
        if a<0 or b<0 or a+201>nx or b+201>ny:continue
        t=Z_[k];m=np.isfinite(t);blk=LV[b:b+201,a:a+201];blk[m]=t[m]
    print('levels nodes',int(np.isfinite(LV).sum()),flush=True)
data=json.loads(Path('refs/tier3/features.json').read_text('utf8'))
W=np.zeros_like(H,bool)
for i,j,rings in data['area']:
    v=[np.asarray(r).reshape(-1,2) for r in rings if len(r)>=6]
    if not v:continue
    p=Polygon(v[0],v[1:])
    if not p.is_valid:p=p.buffer(0)
    if p.is_empty:continue
    x,z=200*i,200*j
    a,b=(x+32000)//5,(z+30000)//5
    if a<0 or b<0 or a+41>nx or b+41>ny:continue
    r=np.arange(41)*5
    W[b:b+41,a:a+41]|=intersects_xy(p,x+r[None,:],z+r[:,None])
print(len(idx['tiles']),int(W.sum()),flush=True)
# NGII 좁은 물길 (폭 55 m 안, OSM 물 없음): terrain-river 가 사다리꼴 바닥(수위 − 1)으로 짓는 곳 → 물을 그린다 (2026-12-14 오케스트레이터 지시).
#  넓은 NGII 물 가장자리(항공에서 마른 땅일 수 있음)는 넣지 않는다. 수위가 있는 곳만.
if LV is not None and os.path.exists('data/seoul/ground/river/water_polys.pkl'):
    import pickle, shapely
    from PIL import Image, ImageDraw
    NG=pickle.load(open('data/seoul/ground/river/water_polys.pkl','rb'))['W']
    im=Image.new('1',(nx,ny),0);dr=ImageDraw.Draw(im)
    for q in shapely.get_parts(NG):
        if q.geom_type!='Polygon' or q.is_empty:continue
        dr.polygon([((x+32000)/5,(z+30000)/5) for x,z in q.exterior.coords],fill=1)
        for r_ in q.interiors:dr.polygon([((x+32000)/5,(z+30000)/5) for x,z in r_.coords],fill=0)
    NGm=np.asarray(im,bool);del im
    narrow=NGm&~ndi.binary_opening(NGm,np.ones((11,11),bool))&np.isfinite(LV)&~W
    W|=narrow;print('ngii narrow channels added',int(narrow.sum()),flush=True)
    # 물가 맞춤 (2026-12-14): 물 면 = 땅이 수위보다 낮은 곳. NGII 물 중 땅이 수위 아래인 마디는 넣고 (OSM 물이 좁아 드러난 강바닥 = 물가 검은 선),
    #  OSM 물 중 그 자리 수위(60 m 안)보다 땅이 0.3 m 넘게 높은 마디는 뺀다 (땅 위에 그려진 물). 수위 없는 곳은 그대로.
    fin=np.isfinite(LV);dl,(li,lj)=ndi.distance_transform_edt(~fin,return_indices=True);LVn=np.where(dl*5<=60,LV[li,lj],np.nan);del dl,li,lj
    #  NGII 물(수위 있음)은 모두 그린다 (땅이 수위보다 높은 마른 가장자리는 물 면이 땅 밑에 숨음). OSM 물 중 NGII 물 밖에서 땅이 수위보다 0.3 m 넘게 높은 곳만 뺀다.
    low=NGm&fin&~W
    high=W&~NGm&np.isfinite(LVn)&(H>LVn+0.3)
    W=(W|(NGm&fin))&~high;print('shore fit: ngii water added',int(low.sum()),'osm-on-land removed',int(high.sum()),flush=True);del NGm,narrow,low,high,LVn
# Use a large overlap for both smoothing passes so neighbouring 1 km tiles agree exactly.
# Sample a low local quantile before smoothing to suppress elevated deck returns inside the river.
def write(name,b):
    (out/name).write_bytes(gzip.compress(b,compresslevel=6,mtime=0))
    print(name,len(b),(out/name).stat().st_size,flush=True)
pack=bytearray();n=0
for j in range(0,ny-1,200):
  for i in range(0,nx-1,200):
    a,b=max(0,i-64),max(0,j-64)
    wet=W[b:j+265,a:i+265]
    if not wet.any():continue
    dy,dx=j-b,i-a
    sl=np.s_[dy:dy+200,dx:dx+200]
    dist,inds=ndi.distance_transform_edt(~wet,return_indices=True)
    if np.min(dist[sl])>44:continue
    signed=np.where(wet,ndi.distance_transform_edt(wet)-.5,.5-dist)
    elev=H[b:j+265,a:i+265][tuple(inds)]
    low=ndi.minimum_filter(elev,7)
    level=ndi.gaussian_filter(low,3)
    # Preserve the existing upstream/downstream pools at the Jamsil weir.
    xx=(np.arange(elev.shape[1])+a)*5-32000
    zz=(np.arange(elev.shape[0])+b)*5-30000
    depth=np.maximum(signed,0)
    pool=ndi.gaussian_filter((depth>3).astype('f'),4)
    reach=(xx[None,:]>-29000)&(xx[None,:]<6100)&(zz[:,None]>-7200)&(zz[:,None]<200)
    wide=ndi.gaussian_filter((depth>12).astype('f'),14)
    weight=np.where(reach & (level<-24),np.clip(wide*3,0,1),0)
    # Broad stretches have long smooth gradients. Do not carry this correction across land.
    smooth=ndi.gaussian_filter(np.minimum(low,-24)*pool,12)/np.maximum(.0001,ndi.gaussian_filter(pool,12))
    level+=np.clip(smooth-level,-4,2)*weight
    if LV is not None:
        lv=LV[b:j+265,a:i+265]
        if np.isfinite(lv).any():
            dl,(li,lj)=ndi.distance_transform_edt(~np.isfinite(lv),return_indices=True)
            near=lv[li,lj]
            level=np.where((dl*5<=60)&np.isfinite(near),near,level)
    h=np.rint(level[sl]*20).clip(-32767,32767).astype('<i2')
    d=np.rint(signed[sl]*2).clip(-110,110).astype('i1')
    h[d<-15]=0
    pack.extend(struct.pack('<hh',i//200-32,j//200-30))
    pack.extend(h.tobytes());pack.extend(d.tobytes());n+=1
def group_water(data):
    # Group by 4 km. Only load the neighbourhood of the current camera.
    groups={}
    for k in range(0,len(data),120004):
        i,j=struct.unpack_from('<hh',data,k)
        groups.setdefault(f'{i//4}_{j//4}',bytearray()).extend(data[k:k+120004])
    for key,buf in groups.items():
        (out/(key+'.bin')).write_bytes(gzip.compress(struct.pack('<4sI',b'SW03',len(buf)//120004)+buf,compresslevel=6,mtime=0))
    (out/'index.json').write_text(json.dumps(sorted(groups)))
group_water(pack)
# WRI & Meta canopy raster in the project's 40 m metric grid. Read as numeric data.
cover=np.asarray(Image.open('public/seoul-veg/t4/far/far.png'))
assert cover.shape[:2]==(1250,1100)
h=H[4::8,4::8]
water=W[4::8,4::8]
assert h.shape==water.shape==cover.shape[:2]
grid=np.zeros((*h.shape,4),dtype='u1')
grid[:,:,0:2]=np.ascontiguousarray(np.rint(h*10).astype('<i2')).view('u1').reshape(*h.shape,2)
grid[:,:,2]=cover[:,:,0]
grid[:,:,3]=np.where(water,255,cover[:,:,1].clip(0,125))
write('relief.bin',grid.tobytes())
# 1 km blocks are half-open. The final row and column are a DEM interpolation halo.
data['stats'].update(waterTiles=n,groundTiles=len(idx['tiles']),waterSamples=int(W[:-1,:-1].sum()),reliefSamples=h.size)
(out/'coverage.json').write_text(json.dumps(data['stats'],indent=2))  # 스테이징 폴더에 (refs/tier3 기록은 건드리지 않음)
