"""Reattach surveyed apartment dong numbers to the exact published footprints.

Run in the batch lane to survey, then use --publish in the public lane.
The public file is a compact overlay keyed by SBLD content version and local building index.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import struct
import sys

import numpy as np
from shapely import Polygon, STRtree, make_valid

sys.path.insert(0, 'scripts/render')
from atomic_write import atomic_write_text

out = Path('refs/city-review')
root = Path('public/seoul-bld')
source = Path('data/seoul/rapid')
manifest = json.loads((root/'index.json').read_text('utf8'))['tiles']
overlay = out/'buildings-dong.json'
notes = out/'buildings.json'
schema = 1

def write(path, data):
    atomic_write_text(str(path), json.dumps(data, ensure_ascii=False, separators=(',', ':')))

def geometry(rings):
    parts = [np.asarray(r).reshape(-1, 2) for r in rings if len(r) >= 6]
    if not parts:
        return Polygon()
    p = Polygon(parts[0], parts[1:])
    return p if p.is_valid else make_valid(p)

def records(folder, counter):
    shapes, keys = [], []
    survey = folder == 'ngii'
    for path in sorted((source/folder).glob('*.ndjson')):
        # AN denotes the secondary name. Restrict the records before parsing polygon coordinates.
        with path.open('r',encoding='utf8') as rows:
            for line in rows:
                if survey and '"k": "BDK003"' not in line and '"k":"BDK003"' not in line:
                    continue
                if not survey and '"dong":"' not in line:
                    continue
                row = json.loads(line)
                name = (row.get('an' if survey else 'dong') or '').strip()
                n = re.fullmatch(r'(?:제\s*)?([1-9]\d{0,3})\s*(동)?', name)
                if not n or (not n[2] and len(n[1])<3):
                    continue
                # Reject single-building labels and generic administrative serials.
                if not survey and row.get('use') not in ('공동주택','아파트'):
                    continue
                p = geometry(row['r'])
                if p.area < 32:
                    continue
                shapes.append(p)
                keys.append((int(n[1]),int(row.get('fl') or 0), str(row.get('id'))))
    counter[folder+'Candidates'] = len(shapes)
    return STRtree(shapes), keys

def match(tree, footprint, floors):
    spatial, records = tree
    hits = []
    for k in spatial.query(footprint):
        p = spatial.geometries[k]
        dong, fl, src = records[k]
        if floors and fl and abs(floors-fl)>1:
            continue
        if min(footprint.area,p.area)<.62*max(footprint.area,p.area):
            continue
        cover = p.intersection(footprint).area / max(footprint.area, p.area)
        if cover >= .62:
            hits.append((cover,dong,src))
    if not hits:
        return None
    hits.sort(reverse=True)
    if len(hits)>1 and hits[0][0]-hits[1][0]<.12 and hits[0][1]!=hits[1][1]:
        return None
    return hits[0]

def inspect(key, counter, ngii, gis, rejected):
    blob = (root/(key+'.bin')).read_bytes()
    assert blob[:4]==b'SBLD' and len(blob)==manifest[key][1]
    assert hashlib.sha1(blob).hexdigest()[:8]==manifest[key][2]
    x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
    r=np.frombuffer(blob,'<u4',n+1,32)
    v=np.frombuffer(blob,'<u4',nr+1,36+n*4)
    coords=np.frombuffer(blob,'<i2',2*nv,40+(n+nr)*4).reshape(-1,2)*.05+[x,z]
    b=40+(n+nr+nv)*4
    t=(n*2+3)&~3
    h,base,flags,years=[np.frombuffer(blob,'<u2',n,b+j*t) for j in range(4)]
    q=np.frombuffer(blob,'u1',n*8,b+4*t).reshape(n,8)
    nm=np.frombuffer(blob,'<i4',n,b+4*t+n*8)
    names=json.loads(blob[b+4*t+n*12:b+4*t+n*12+size])
    k=q[:,0]
    fl=q[:,2].astype('i')
    apt=(k==1)|((k==19)&(h>base+180))
    courts=(r[1:]-r[:-1])>1
    storey=(h.astype('i')-base)/(10*np.maximum(fl,1))
    counts=dict(tiles=1,all=n,courtyards=courts.sum(),apartment=apt.sum(),aptWithCourt=(apt&courts).sum(),
                aptNamed=(apt&(nm>=0)).sum(),aptWithFloors=(apt&(fl>0)).sum(),aptWithYear=(apt&(years>0)).sum(),
                aptSurveyHeight=(apt&((flags&8)>0)).sum(),aptClampedFloor=(apt&(fl>0)&((h.astype('i')-base-30)<fl*25)).sum(),
                aptOver10Floors=(apt&(fl>10)).sum(),aptHeightGuess=(apt&((flags&64)>0)).sum(),
                aptStoreyUnder2=(apt&(fl>0)&(storey<2)).sum(), aptStoreyOver55=(apt&(fl>0)&(storey>5.5)).sum())
    counter.update({k:int(t) for k,t in counts.items()})
    for j in np.flatnonzero(apt):
        name=names[nm[j]] if nm[j]>=0 else ''
        old=re.search(r'(\d{3,4})\s*동|(?:^|\s)(\d{3,4})$',name)
        prev=int(old[1] or old[2]) if old else 0
        counter['originalParser']+=int(bool(prev))
        p=geometry([coords[v[i]:v[i+1]].reshape(-1) for i in range(r[j],r[j+1])])
        if fl[j]<4 or p.area<32:
            continue
        a=match(ngii,p,fl[j])
        g=match(gis,p,fl[j])
        if not (a or g):
            continue
        if (a and g and a[1]!=g[1]) or (prev and prev!=(a or g)[1]):
            counter['sourceDisagreement']+=1
            rejected.append(dict(key=key,index=int(j),name=name,existing=prev,ngii=a,gis=g))
            continue
        num=(a or g)[1]
        via='both' if a and g else 'ngii' if a else 'gis'
        x0,z0=p.centroid.coords[0]
        yield {'key':key,'index':int(j),'dong':num,'name':name,'x':round(x0,2),'z':round(z0,2),
               'floors':int(fl[j]),'height':round(float(h[j])*.1,1),'existing':prev,'source':via,
               'ngii':a[2] if a else None,'gis':g[2] if g else None,'coverage':round(max((a or [0])[0],(g or [0])[0]),4)}

def survey():
    out.mkdir(exist_ok=True,parents=True)
    count=Counter()
    ngii=records('ngii',count)
    gis=records('vw',count)
    rejected=[]
    hits=[row for k in sorted(manifest) for row in inspect(k,count,ngii,gis,rejected)]
    hits.sort(key=lambda r:r['coverage'],reverse=True)
    # No source ID can label two buildings, including when a surveyed building was split into parts.
    used=set()
    accepted=[]
    tiles={}
    for row in hits:
        ids={row[t] for t in ('ngii','gis') if row[t]}
        if ids.intersection(used):
            count['duplicateSource']+=1
            continue
        used.update(ids)
        key=row['key']
        count[row['source']]+=1
        count['accepted']+=1
        count['new']+=int(not row['existing'])
        accepted.append(row)
        tile=tiles.setdefault(key,[manifest[key][2],{}])
        tile[1][row['index']]=row['dong']
    # A zero is an explicit veto of a conflicting number in the name field.
    for row in rejected:
        if row['existing']:
            key=row['key']
            tiles.setdefault(key,[manifest[key][2],{}])[1][row['index']]=0
            count['veto']+=1
    print(count)
    write(overlay,{'version':schema,'source':'GIS건물통합정보 동명 A25 (국토교통부) · 국토지리정보원 수치지형도 건물 별칭 AN','tiles':tiles})
    write(notes,dict(count))
    write(out/'buildings-sources.json',accepted)
    write(out/'buildings-conflicts.json',rejected)

def verify():
    data=json.loads(overlay.read_text('utf8'))
    count=json.loads(notes.read_text('utf8'))
    assert data['version']==schema and count['tiles']==len(manifest)
    assert count['accepted']==sum(d>0 for p in data['tiles'].values() for d in p[1].values())
    assert count.get('veto',0)==sum(d==0 for p in data['tiles'].values() for d in p[1].values())
    for key,(digest,records) in data['tiles'].items():
        assert manifest[key][2]==digest
        assert hashlib.sha1((root/(key+'.bin')).read_bytes()).hexdigest()[:8]==digest
        assert all(0<=int(j)<manifest[key][0] and 0<=d<10000 for j,d in records.items())
    return data

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--publish',action='store_true')
    parser.add_argument('--check',action='store_true')
    args=parser.parse_args()
    if not args.publish and not args.check:
        survey()
    data=verify()
    if args.publish:
        write(Path('public/seoul-bld-dong/index.json'),data)
    if args.check:
        assert data==json.loads(Path('public/seoul-bld-dong/index.json').read_text('utf8'))
    print('Survey verified',len(data['tiles']),'tiles with supplementary dong labels')
