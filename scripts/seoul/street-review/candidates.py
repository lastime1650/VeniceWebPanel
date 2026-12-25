"""Independent checks on remaining single-title candidates. This never writes runtime data."""
from pathlib import Path
import sys
sys.path.insert(0,'scripts/seoul/city-review')
from plans import grid,plan
import json,math
from collections import defaultdict,Counter
import numpy as np
from shapely import Polygon,STRtree
from bld_tiles import items
def read(p):return json.loads(Path(p).read_text('utf8'))
root=Path('refs/street-review')
used={b['ngiiId']for site in ['corrections','estates']for b in read(root/f'bld-{site}.json')['buildings']}
records=read(root/'building-review.json')['records']
candidates={k:v for k,v in records.items() if k not in used and len(v['matches'])==1}
byTile=defaultdict(list)
for key,v in candidates.items():
    x,z=v['center']
    byTile[(math.floor(x/1000),math.floor(z/1000))].append(key)
def lines(folder,k):
    f=Path(f'data/seoul/rapid/{folder}/{k}.ndjson')
    if f.exists():yield from map(json.loads,f.read_text('utf8').splitlines())
def poly(a):return Polygon(np.array(a['r'][0]).reshape(-1,2))
rows=[]
for (i,j),ids in byTile.items():
    near=[f'{x}_{z}'for x in range(i-1,i+2)for z in range(j-1,j+2)]
    edges=[(poly(v),v,k)for k in near for v in lines('ngii',k)if v['id'] in ids]
    assert len(edges)==len(ids),(i,j,ids)
    osm=[(poly(v),v)for k in near for v in lines('osm',k)if v['t'].get('building')=='apartments']
    buildings=[b for k in near if Path('public/seoul-bld/'+k+'.bin').is_file() for b in items(k)]
    ot,bt=STRtree([b[0]for b in osm]),STRtree([b[7] for b in buildings])
    for p,v,source in edges:
        r=candidates[v['id']]
        site,date,height,pk=r['matches'][0]
        title=next(t for t in map(json.loads,Path('refs/rapid/register/'+v['bj']+'.ndjson').read_text('utf8').splitlines())if str(t['mgmBldrgstPk'])==str(pk))
        area=title['archArea']
        ratio=round(abs(p.area/area-1),4) if area else None
        checks=sorted([(round(p.intersection(osm[q][0]).area/p.area,4),osm[q][1]['id'],osm[q][1]['t'].get('name'))for q in ot.query(p) if osm[q][0].is_valid],reverse=True)
        conflicts=[]
        for q in bt.query(p):
            tile,n,name,kind,fl,h,y,f,_=buildings[q]
            a=(f if f.is_valid else f.buffer(0)).intersection(p).area
            if a>.05:conflicts.append(dict(tile=tile,row=int(n),year=int(y),height=round(float(h),1),area=round(a,2),name=name))
        reason=[]
        if not p.is_valid or len(v['r'])!=1:reason.append('외곽 재확인')
        if ratio is None or ratio>.12:reason.append('면적 재확인')
        if not checks or checks[0][0]<.18:reason.append('아파트 중첩 미약')
        elif checks[0][0]<=.86 and r['name'].replace('동','') not in str(checks[0][2]):reason.append('동 번호 재확인')
        if conflicts:reason.append('기존 건물 간섭')
        rows.append(dict(outline=v['r'][0],gu=r['gu'],site=site,dong=r['name'],center=r['center'],height=height,date=date,floors=r['floors'],
                         ngii=v['id'],tile=source,register=str(pk),archArea=area,area=round(p.area,2),difference=ratio,
                         osm=checks[:2],intersections=conflicts,review=reason))
assert len(rows)==len(candidates)
report=dict(sites=len(set(b['site']for b in rows)),total=len(rows),singleAlreadyUsed=len([k for k in used if len(records[k]['matches'])==1]),
            issues=Counter(key for r in rows for key in r['review']),noFlag=sum(not r['review'] for r in rows),rows=sorted(rows,key=lambda b:(b['gu'],b['site'],b['dong'])))
print({k:v for k,v in report.items() if k!='rows'})
(root/'candidates.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
# Store the local tile references and the candidate polygon for screening only.
screens={}
for b in report['rows']:
    x,z=b['center'];E,N=map(round,grid(x,z))
    ref=plan(x,z)
    e,n=grid(*np.array(b['outline']).reshape(-1,2).T)
    q=np.round(np.c_[384+e-E,384+N-n],1).flatten().tolist()
    screens[b['ngii']]=dict(ref=ref['tiles'],candidate=q,old=[v[0]for v in ref['buildings']])
(root/'candidate-plans.json').write_text(json.dumps(screens,ensure_ascii=False,separators=(',',':')),'utf8')
print('aerial tiles',Counter(len(x['ref'])for x in screens.values()))
