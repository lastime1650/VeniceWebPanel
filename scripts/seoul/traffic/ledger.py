"""Join-only review of B1 and potentially conflicting police records. Writes no map assets."""
from prepare import *
from collections import Counter
src=read(work/'a064.json')
pol=[fromTG(r)for r in src]
coords=np.array([r[:2]for r in src])
near=cKDTree(coords)
verdict=read(ref/'decisions.json')
assert len(verdict)==len(hd['B1'])
counts=Counter(s['id']for s in hd['B1'])
stat=Counter();areas=list(names)+['서울 경계 밖']
rows=[]
for r,s in zip(verdict,hd['B1']):
    name,actual,reason,j,d=r
    assert name==s['id']
    x,z=s['x'],s['z'];family=category(s)
    at=guTree.query(sh.Point(x,z),predicate='intersects')
    districtId=int(at[0])if len(at)else 25
    aux='';delta=None;compared=None
    code,_=infer(s)
    if code and counts[name]==1 and family:
        matches=[];sub=s.get('sub','')
        for idx in near.query_ball_point((x,z),1.5):
            p=pol[idx]
            if not p or p[0]!=family:continue
            if sub and sub!='0' and not sub.endswith('99') and sub!=p.split('-')[0]:continue
            if clean(s.get('rem'))=='일방통행' and p not in ('326','327','328'):continue
            matches.append((math.dist((x,z),coords[idx]),idx))
        if matches and len({pol[idx]for q,idx in matches})==1:
            dist,idx=min(matches)
            if pol[idx]!=code:
                stat['different']+=1;aux=pol[idx];delta=round(dist,3);compared=idx
            else:stat['same']+=1
    if reason=='A064':aux=pol[j];delta=d;compared=j
    word=s.get('rem')or''
    rows.append([name,districtId,x,z,actual,reason,s.get('sub')or'',word,code,aux,delta,compared])
a=read(ref/'audit.json')
assert all(stat[k]==a['signs']['checks'][k]for k in ('same','different'))
assert Counter(row[5]for row in rows)==a['signs']['typeCounts']
byId=sorted(rows,key=lambda r:(r[5]!='speed-conflict',not(r[9]and r[8]and r[9]!=r[8]),r[1],r[0]))
package=read(Path('public/seoul-traffic/field-v1.json'))
sheet=package['atlas']
cells={k:[sheet['pages'][v['page']]['name'],v['u'],v['v'],v['W'],v['H']]for k,v in sheet['cells'].items()}
data=dict(groups=areas,codes=cells,rows=byId)
page=Path(__file__).with_name('ledger.html').read_text(encoding='utf8')
payload=json.dumps(data,separators=(',',':'),ensure_ascii=False,allow_nan=False).replace('<','\\u003c')
(ref/'ledger.html').write_text(page.replace('/*DATA*/',payload),encoding='utf8')
print('verified decisions',len(rows),stat)
