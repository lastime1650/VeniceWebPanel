"""Georeference the surveyed entrance candidates and choose reproducible walk-in views.
Run once before envelope-test.mjs and then with --views after the geometry check.
"""
from residence_sources import *
from itertools import groupby

def collect_doors():
    meta=load(cache/'current.json')
    gu=sorted((r['NAME'],g) for r,g in source('G0100000') if r['BJCD'].startswith('11'))
    gt=sh.STRtree([g for _,g in gu])
    ev=load(root/'profiles-evidence.json')
    assert ev['inputs']==meta['source']
    candidates=[]
    for k,records in groupby(sorted(ev['entries']),lambda r:r[0]):
        t=load(cache/meta['source']/(k+'.json'))
        boxes={r[0]:r for r in t['rows']}
        for _,idx,edge,cm,code,distance,node in records:
            i,kind,year,fl,h,dong,site,mh,x,z,pts=boxes[idx]
            ring=np.asarray(pts).reshape(-1,2)*.05+t['origin']
            poly=sh.Polygon(ring)
            if not poly.is_valid:continue
            a,b=ring[edge],ring[(edge+1)%len(ring)]
            if not poly.exterior.is_ccw:a,b=b,a
            L=math.dist(a,b)
            axis=(b-a)/L
            normal=[axis[1],-axis[0]]
            target=a+axis*(cm/100)
            region=gt.query(sh.Point(target),predicate='within')
            if len(region)!=1:continue
            assert .945<=cm/100<=L-.945+1e-6
            candidates.append(dict(gu=gu[int(region[0])][0],key=k,index=i,edge=edge,cm=cm,code=code,node=node,distance=distance,
                kind=kind,year=year,fl=fl,dong=dong,site=site,first=ring[0].round(2).tolist(),centre=[x,z],
                target=target.round(4).tolist(),length=round(L,3),normal=np.round(normal,6).tolist()))
    assert len(set((r['key'],r['index'],r['edge'],r['cm']) for r in candidates))==len(candidates)
    save(root/'doors-geo.json',dict(source=meta['source'],version=ev['version'],candidates=candidates))
    print('candidates',len(candidates),Counter(r['code'] for r in candidates),len(set(r['gu'] for r in candidates)))

def views():
    data=load(root/'doors-geometry.json')
    rows=load(root/'doors-geo.json')
    assert rows['version']==data['version']
    all=rows['candidates']
    result=[];chosen={}
    counters=Counter()
    def add(q):
        i=q['i'];r=all[i]
        p='door%02d'%(len(result)+1)
        name=((r['site'] or '').strip(' .-') or ('공동주택' if r['kind']==1 else '저층주택'))+(' '+str(r['dong'])+'동' if r['dong'] else '')
        u,v=r['target'];x,z,*_=q['eye']
        shots=[[p+'-entry',x,'g1.74',z,u,'g2.26',v]]
        if q.get('back') and (r['kind']==1 or not counters['wide']):
            a,b=q['back']
            shots.append([p+'-front',a,'g1.83',b,u,'g'+str(round(min(8,(r['fl'] or 5)*1.05+1.5),2)),v])
            counters['wide']+=1
        chosen[p]={**r,**q}
        result.append(dict(id=p,x=x,z=z,gu=r['gu'],name=name,poses=shots))
        counters['gu',r['gu']]+=1
        counters['kind',r['kind']]+=1
        counters['code',r['code']]+=1
        counters['time',q['period']]+=1
        counters['shape',q['role']]+=1
        counters['site',name]+=1
    grouped=defaultdict(list)
    for q in data['active']:
        r=all[q['i']]
        if q.get('eye') and r['length']>3.45 and (r['kind']==1 or r['fl']<=7):grouped[r['gu']].append(q)
    def rank(q):
        r=all[q['i']];k=r['kind']
        h=(r['site'] or '').strip(' .-')
        return (2*bool(r['fl'])+9*(k==1)+5*(r['code']<=2)+1.5*(r['code']==1)+2*bool(h)+2*bool(q.get('back'))+4*(q['count']>1)+2*(q['same']>1)
          +min(2,r['length']/14)-.85*abs(q['rise']-.28)-1.5*r['distance']
          +3/(1+counters['shape',q['role']])+4/(1+counters['time',q['period']])+4/(1+counters['code',r['code']])+2/(1+counters['kind',k]))
    for gu,group in sorted(grouped.items(),key=lambda item:(len(item[1]),item[0])):
        add(max(group,key=rank))
    # Richer coverage of non-apartment portals and of multiple entries on one face.
    for test in [lambda r,q:q['same']>1,lambda r,q:q['count']>2,lambda r,q:r['code']==4,
                 lambda r,q:r['code']==3 and r['kind']!=1,lambda r,q:r['kind']!=1 and r['code']<=2,
                 lambda r,q:r['kind']==1 and q['period']==1,lambda r,q:r['kind']==1 and q['period']==4]:
        extra=[q for gu in grouped for q in grouped[gu] if test(all[q['i']],q) and
          not any(math.dist(v['target'],all[q['i']]['target'])<550 for v in chosen.values())]
        if extra:add(max(extra,key=rank))
    assert len(grouped)>=20 and len(chosen)==len(result)
    save(root/'doors-views.json',result)
    save(root/'doors-targets.json',chosen)
    print(len(result),len(grouped),sum(len(q['poses']) for q in result),Counter((r['kind']==1,r['code']) for r in chosen.values()))
if __name__=='__main__':
    if '--views' in sys.argv:views()
    else:collect_doors()
