"""Fingerprint per-tile neighbours, so a subsequent building correction only
invalidates the relevant halo and estate geometry. Cache bytes never get edited."""
from importlib import import_module
import hashlib,json,sys
from pathlib import Path
import numpy as np
import shapely as sh
b=import_module('garden-bake')
from atomic_write import atomic_write_bytes,atomic_write_text
from spatial import read
geo=b.geo

def digest(parts):
    h=hashlib.sha256()
    for part in parts:
        h.update(part if isinstance(part,bytes) else repr(part).encode())
        h.update(b'\0')
    return h.hexdigest()

def inventory(geometry=None):
    meta,sites,parcels,active=geo.load_sites()
    static=digest([geometry or Path(geo.__file__).read_bytes(),Path(b.__file__).read_bytes(),geo.source_meta,
                   b.entrances.read_bytes(),b.smallTrees.read_bytes(),
                   *[(Path('public')/name/'index.json').read_bytes() for name in
                     ['seoul-bld','seoul-cover','seoul-canopy','seoul-hdroads','seoul-infrastructure','seoul-trees']]])
    parcelSigs=[digest([s,geom.wkb]) for s,geom in zip(sites,parcels.geometries)]
    cells={};hashes={}
    for i,j in sorted(active):
        geo.src.memory()
        rect=sh.box(i*1000-b.H,j*1000-b.H,i*1000+1000+b.H,j*1000+1000+b.H)
        ids=sorted(parcelSigs[n] for n in parcels.query(rect,predicate='intersects'))
        seq=[]
        for x in range(i-1,i+2):
            for z in range(j-1,j+2):
                k=f'{x}_{z}'
                if k not in cells:
                    cells[k]=digest([sorted(geo.hidden.get(k,())),sorted(b.entryList.get(k,())),
                     *[p.wkb+repr((f,t,d)).encode() for p,f,t,d in geo.new.get(k,())]])
                seq.append(cells[k])
        hashes[f'{i}_{j}']=digest([static,ids,seq])
    return hashes

def main():
    checks=inventory()
    atomic_write_text(b.folder/'signatures.json',json.dumps(checks,sort_keys=True))
    print('inputs',b.ver,len(checks),flush=True)
    if '--from' not in sys.argv:return
    parent=geo.work/sys.argv[sys.argv.index('--from')+1]
    assert parent!=b.folder
    old=read(parent/'signatures.json')
    # A site-selector-only revision can compare the resolved per-tile parcels
    # directly. Keep the updated signatures for any future run. All inputs to
    # the rasteriser and the exact collision masks must still match byte-for-byte.
    oldModule=parent/'input-geometry.py.txt'
    siteChange=False
    if oldModule.exists():
        older=oldModule.read_bytes()
        def nonSite(src):
            return src.split(b'def build_sites():')[0]+src.split(b'def load_sites():')[1]
        if nonSite(older)==nonSite(Path(geo.__file__).read_bytes()):
            siteChange=True
            checks=inventory(older)
    same=[];fresh=[]
    for k,sig in checks.items():
        source=parent/(k+'.bin')
        stats=parent/(k+'.json')
        if old.get(k)!=sig or not source.exists() or not stats.exists() or source.stat().st_size!=read(stats)['bytes']:
            fresh.append(k);continue
        atomic_write_bytes(b.folder/source.name,source.read_bytes())
        atomic_write_bytes(b.folder/stats.name,stats.read_bytes())
        same.append(k)
    print('retained',len(same),'invalidated',len(fresh),fresh[:20],flush=True)
    atomic_write_text(b.folder/'lineage.json',json.dumps(dict(parent=parent.name,retained=len(same),siteChange=siteChange,changed=fresh)))
if __name__=='__main__':main()
