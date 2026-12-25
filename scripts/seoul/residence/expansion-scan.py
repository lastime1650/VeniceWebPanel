"""Read-only source triage for Seoul. Re-run in the batch lane from the project root."""
import math,json,re
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np,shapely as sh

out=Path('refs/residence')
out.mkdir(exist_ok=True,parents=True)
def polygon(row):
    pts=[np.array(a).reshape(-1,2)for a in row['r']]
    p=sh.Polygon(pts[0],pts[1:])
    return p if p.is_valid else p.buffer(0)
def dong(s):
    m=re.fullmatch(r'(?:제)?\s*(\d{1,4})(?:\s*동)?',str(s or '').strip())
    return int(m[1]) if m else None
def rows(dir,match,extension='ndjson'):
    for path in sorted(Path(dir).glob('*.'+extension)):
        with path.open(encoding='utf-8')as src:
            for line in src:
                if match in line:yield path.stem,json.loads(line)
ng=[]
for tile,row in rows('data/seoul/rapid/ngii','BDK007'):
    if row['k']!='BDK007':continue
    ng.append((polygon(row),row,tile))
print('ngii',len(ng),flush=True)
tree=sh.STRtree([r[0]for r in ng])
osm=defaultdict(list)
for tile,row in rows('data/seoul/rapid/osm','apartments'):
    if row['t'].get('building')!='apartments':continue
    p=polygon(row)
    for i in tree.query(p):
        q=ng[i][0]
        area=q.intersection(p).area
        if area>1:osm[i].append(dict(id=row['id'],name=row['t'].get('name'),levels=row['t'].get('building:levels'),
            cover=round(area/q.area,4),reverse=round(area/p.area,4),area=round(p.area,1)))
print('osm',len(osm),flush=True)
titles=defaultdict(list)
for bj,r in rows('refs/rapid/register','공동주택'):
    d=dong(r['dongNm'])
    if not d or not (r['heit']>0 and r['archArea']>0 and r['grndFlrCnt']>=3 and (r['useAprDay']or'')>='20150101'):continue
    titles[bj,d].append(dict(site=str(r['bldNm']or'').strip(),dong=d,floors=r['grndFlrCnt'],height=r['heit'],area=r['archArea'],
        date=r['useAprDay'],title=str(r['mgmBldrgstPk']),parcel=r['platPlc']))
print('titles',len(titles),flush=True)
thru=[]
for i,(p,r,key)in enumerate(ng):
    choices=sorted(osm[i],key=lambda x:-x['cover'])
    d=dong(r['an'])
    oe=dong(choices[0]['name']) if choices else None
    if p.area<115 and d is None:continue
    ids=sorted(set([v for v in [d,oe]if v]))
    records=[]
    for v in ids:
        for t in titles[(r['bj'],v)]:
            delta=round(abs(p.area/t['area']-1),5)
            if delta>.45 and t['floors']!=r['fl']:continue
            records.append({**t,'delta':delta})
    thru.append(dict(ngii=r['id'],tile=key,bj=r['bj'],label=r['an'],name=r['nm'],fl=r['fl'],ngDong=d,osmDong=oe,
        area=round(p.area,2),xy=[round(q,2)for q in p.centroid.coords[0]],osm=choices[:4],titles=sorted(records,key=lambda t:t['delta'])))
counts=dict(survey=len(ng),legalGu=len(set(r['bj'][:5]for p,r,tile in ng if r['bj'])),indexed=len(thru),
             namedOSM=sum(1 for t in thru if t['osmDong']),untitledOneFloor=sum(1 for t in thru if not t['ngDong'] and t['fl']==1),
             matched=sum(1 for t in thru if t['osmDong'] and t['titles']))
print(counts,flush=True)
(out/'expansion-scan.json').write_text(json.dumps(dict(counts=counts,records=thru),ensure_ascii=False,separators=(',',':')),'utf8')
