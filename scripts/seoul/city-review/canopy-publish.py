"""Validate the derived crest set, then install a content-addressed snapshot atomically.
The only public files are derived crown geometry and credits. No photos or rasters.
"""
import sys,json,gzip,struct
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0,'scripts/render')
from atomic_write import atomic_write_bytes,atomic_write_text
out=Path('refs/city-review/canopy')
target=Path('public/seoul-canopy')
s=json.loads((out/'summary.json').read_text('utf8'))
src=out/s['key'];folder=target/s['key']
write='--publish' in sys.argv
if write:folder.mkdir(exist_ok=True,parents=True)
totals=dict(tiles=0,nonempty=0,peaks=0,seamPairs=0,badTiles=0,rawBytes=0,gzipBytes=0)
hist=np.zeros(41,dtype=np.int64);tiles=[]
edge={}
for name,stats in s['tiles'].items():
    i,j=map(int,name.split('_'))
    raw=(src/(name+'.bin')).read_bytes()
    assert len(raw)==stats['peaks']*8
    totals['tiles']+=1
    if not raw:continue
    a=np.frombuffer(raw,dtype=np.uint8).reshape(-1,8)
    p=a[:,:4].copy().view('<u2').astype(np.int32)
    assert np.all(p>=0) and np.all(p<1000)
    assert np.all((a[:,4]>=3)&(a[:,4]<=40)&(a[:,5]>=10)&(a[:,5]<=55)&((a[:,6]&127)<=3))
    assert int(np.count_nonzero(a[:,6]&128))==stats['shoulder']
    # A 9x9 non-maximum filter suppresses crowns at Chebyshev distance <=4 m.
    assert not cKDTree(p).query_pairs(4,p=np.inf), name
    edge[(i,j)]=p[((p<5)|(p>=995)).any(axis=1)]+np.array([i*1000,j*1000])
    hist+=np.bincount(a[:,4],minlength=41)
    tiles.append(name)
    data=gzip.compress(struct.pack('<4siiI',b'SCV1',i,j,len(p))+raw,compresslevel=4,mtime=0)
    if write:
        path=folder/(name+'.bin')
        if not path.exists() or path.read_bytes()!=data:atomic_write_bytes(path,data)
    totals['nonempty']+=1
    totals['peaks']+=len(p);totals['rawBytes']+=len(raw);totals['gzipBytes']+=len(data)
for (i,j),a in edge.items():
    for di,dj in [(1,0),(0,1),(1,1),(-1,1)]:
        b=edge.get((i+di,j+dj))
        if b is not None and len(a) and len(b):
            totals['seamPairs']+=int(cKDTree(a).count_neighbors(cKDTree(b),4,p=np.inf))
assert not totals['seamPairs'] and totals['peaks']==s['totals']['peaks']
index={
    'version':1,'tile':1000,'key':s['key'],'tiles':tiles,'count':totals['peaks'],
    'attribution':'WRI & Meta High Resolution Canopy Height Maps, Maxar imagery, CC BY 4.0 · 산림청 임상도 · 국토지리정보원 · 서울시 가로수 위치정보',
    'source':'WRI/Meta 1 m CHM (2018–20 Maxar). Derived canopy summits and representatives of continuous sub-canopy, estimated radius. Trunks are not surveyed. Forest stand group and height where available.',
    'licence':'https://creativecommons.org/licenses/by/4.0/',
    'summits':s['totals']['crest'],'shoulders':s['totals']['shoulder']
}
report={**totals,'source':s['totals'],'forms':s['forms'],'heightHistogram':hist.tolist(),'key':s['key']}
atomic_write_text(out/'validation.json',json.dumps(report,indent=2))
if write:atomic_write_text(target/'index.json',json.dumps(index,ensure_ascii=False,separators=(',',':')))
print('Published' if write else 'Validated',totals)
