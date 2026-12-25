"""Local source audit. No automatic conversion of works-in-progress to buildings."""
from pathlib import Path
from collections import Counter,defaultdict
import json,re
from functools import lru_cache
import numpy as np
import sys
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/city-review']
from spatial import source
from stock import save
import shapely as sh
out=Path('refs/street-review')
def lines(f):
    with f.open('rb') as rows:
        for l in rows:yield json.loads(l)
def dong(s):
    m=re.fullmatch(r'(?:제)?(\d{1,4})동',re.sub(r'\s+','',s or ''))
    return m[1] if m else None
@lru_cache(12)
def register(bj):
    path=Path('refs/rapid/register')/(bj+'.ndjson')
    if not path.exists():return None
    d=defaultdict(list)
    for row in lines(path):
        label=dong(row.get('dongNm'))
        day=str(row.get('useAprDay') or '').strip()
        if not (label and '공동주택' in row.get('mainPurpsCdNm','') and len(day)==8 and '20200101'<=day<='20261213' and row.get('heit',0)>0):continue
        d[label,int(row['grndFlrCnt'])].append([row['bldNm'].strip(),day,row['heit'],row['mgmBldrgstPk']])
    return d
def run():
    district=[(r['NAME'],g)for r,g in source('G0100000') if r['BJCD'].startswith('11')]
    tree=sh.STRtree([g for _,g in district])
    records={}
    stat=Counter()
    for path in sorted(Path('data/seoul/rapid/ngii').glob('*.ndjson')):
        with path.open('rb')as f:
            for line in f:
                if b'BDK007' not in line:continue
                r=json.loads(line)
                if r['k']!='BDK007':continue
                xy=np.array(r['r'][0]).reshape(-1,2).mean(0)
                g=tree.query(sh.Point(xy),predicate='within')
                if len(g)!=1:continue
                stat['works']+=1
                if (r['fl'] or 0)<4 or not dong(r['an']):continue
                search=register(str(r['bj']))
                rows=search.get((dong(r['an']),r['fl']),[])if search else []
                if search is None:stat['unavailable']+=1
                members='multiple' if len(rows)>1 else 'unique' if rows else 'unlinked'
                stat[members]+=1
                records[r['id']]=dict(gu=district[g[0]][0],center=np.round(xy,2).tolist(),name=r['an'],floors=r['fl'],matches=rows)
    result=dict(stats=dict(stat),numbered=len(records),records=records)
    save(out/'building-review.json',result)
    print(stat,len(records),Counter(r['matches'][0][0] for r in records.values() if len(r['matches'])==1).most_common(18))
if __name__=='__main__':run()
