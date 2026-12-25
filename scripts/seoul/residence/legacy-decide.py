"""Retire verified obsolete sources only. The raw VWorld row, date, parcel,
actual matched title and current NGII footprint are separate checks."""
import runpy,sys
lib=runpy.run_path('scripts/seoul/residence/city-legacy.py')
globals().update({k:v for k,v in lib.items() if not k.startswith('_')})
probes=load('legacy-probe')
audit=load('audit-before-retirement')
reports={r['pk']:r for r in audit['records']}
reserved={str(r.get('key'))+':'+str(r.get('index'))for r in reports.values()}
byPK={q['pk']:q for ch in ('locator','refine','flats')for q in load(ch+'-decisions')['records']}
def same(s):
    import re
    return re.sub('아파트|[^가-힣a-z0-9]','',(s or '').lower())
@functools.lru_cache(6)
def survey(k):
    return {r['id']:r for r in map(json.loads,Path('data/seoul/rapid/ngii/'+k+'.ndjson').open('rb'))}
def shape(r):
    return polys(survey(r['tile'])[r['id']]['r'])
def shared(p,q):
    return p.intersection(q).area/max(p.area,q.area)
eligible={};chosen=[];rejects=Counter()
def consider(r):
    old=r['old'];rid=r['id'];geo=a[rid];p=polys(geo['rings'])
    if rid in reserved or geo.get('title') or geo['base']!=0:return 'protected'
    if not(r.get('vw')and 'titles'in r):return 'no legacy parcel'
    v=r['vw'][0]
    dt=v.get('ymd')or''
    if not(dt and 1900<int(dt[:4])<2010 and min(v['match'],v['cover'])>.985):return 'unconfirmed age or shape'
    parcel=v['pnu']; prior=titles(parcel[:10]).get(parcel,[])
    if any(z['match']>.72 and z['cover']>.72 for z in r['ngii']+r['osm']):return 'retained outline'
    for link in sorted(r['current'],key=lambda v:-v['area']):
        if not link['pk'] or link['area']<=1:continue
        title=byPK[link['pk']]
        new=reports[link['pk']]
        if not new.get('after')or new['after']['year']<2020:continue
        newer=title['evidence']['parcel']
        if not newer or newer[:10]!=parcel[:10]:continue
        if prior and (parcel!=newer or not all(q['date']==title.get('date',title['evidence'].get('date')) and
             same(q['name'])!=same(r['name']) for q in prior)):continue
        host=polys(a[link['ref']]['rings'])
        inter=p.buffer(-.19).intersection(host.buffer(-.19)).area
        if inter<.35:continue
        for h in r['ngii']:
            o=shape(h);sim=shared(o,host)
            if sim<.972 or p.intersection(o).area<.93*link['area']:continue
            return dict(id=rid,trace=link,old=old,name=r['name'],source=v,ngii=h,shapeAgreement=round(sim,5),
                        inside=round(inter,3),reason='rebuilt' if prior else 'discontinued',
                        current=newer,approved=new['title']['approved'],rawCount=len(prior),currentName=new['site'])
    return 'insufficient current overlap'
for r in probes:
    result=consider(r)
    if type(result)==str:rejects[result]+=1;continue
    chosen.append(result);eligible[result['source']['pnu']]=result
print('matched',len(chosen),rejects,Counter(r['reason']for r in chosen))
print('named',[(r['id'],r['name'])for r in chosen if r['name']])
# Additional fragments on the same fully replaced parcel are separate from
# the 1,005 titles. Require a second distinct named current survey feature.
extra=load('legacy-extra')
s=load('footprints-before-retirement')
rows={r['id']:r for r in s['rows']+extra}
neighbours=[]
for r in extra:
    t=original(r)
    if not t or r['id']in reserved or r.get('title') or r['base']:continue
    p=polys(r['rings'])
    g=sorted(spatial(p,'vw'),key=lambda h:-h['match'])
    if not g or min(g[0]['match'],g[0]['cover'])<.985:continue
    v=g[0];ref=eligible.get(v.get('pnu'))
    if not ref or not v.get('ymd')or v['ymd'][:4]!=ref['source']['ymd'][:4]:continue
    if r['name'].split('아파트')[0]!=ref['name'].split('아파트')[0]:continue
    ng=sorted(spatial(p,'ngii'),key=lambda h:-h['match'])
    osm=sorted(spatial(p,'osm'),key=lambda h:-h['match'])
    if any(z['match']>.64 or z['cover']>.91 and z['match']>.45 for z in ng+osm):continue
    proof=[v for v in ng if same(v.get('nm'))==same(ref['ngii'].get('nm')) and same(v.get('nm')) and
              p.buffer(-.19).intersection(shape(v).buffer(-.19)).area>10]
    if not proof:continue
    h=proof[0]
    neighbours.append(dict(id=r['id'],old=t,source=v,name=r['name'],ngii=h,sourceRef=ref['id'],
      trace=ref['trace'],inside=round(p.buffer(-.19).intersection(shape(h).buffer(-.19)).area,3),
      current=ref['current'],approved=ref['approved'],currentName=ref['currentName'],reason='same development'))
print('same parcel',[(r['id'],r['name'])for r in neighbours])
chosen+=neighbours
tiles=load('audit-before-retirement')
idx=json.loads(Path('public/seoul-bld/index.json').read_bytes())['tiles']
guard={}
for v in chosen:
    before=rows[v['id']]
    t=v['old']
    ref=v['trace']['ref'].split(':')[0]
    k=t['key']
    assert idx[k][2]==t['digest'] and before['flags']==t['flags'] and before['year']==t['year']
    assert before['small']==t['small'] and not before.get('title')
    cx,cz=[int(z)*1000+500 for z in k.split('_')]
    pts=[[round((f-(cz if j%2 else cx))*20)for j,f in enumerate(ring)]for ring in before['rings']]
    group=guard.setdefault(k,[idx[k][2],[]])
    group[1].append([t['index'],t['year'],t['flags'],round(before['h']*10),before['name'],t['small'],pts,ref,idx[ref][2]])
assert len(chosen)==len({q['id']for q in chosen})
meta=dict(tiles=len(guard),considered=len(probes),matched=len(chosen)-len(neighbours),nearby=len(neighbours),
    hidden=len(chosen),districts=len(set(reports[v['trace']['pk']]['gu']for v in chosen)))
print(meta)
store('legacy-decisions',dict(stats=meta,records=chosen,remaining=dict(rejects)))
target=Path('src/character/world/seoul/registryLegacyData.ts')
code="""// Generated by legacy-decide.py. References earlier than the extensions.
type Mask=[index:number,year:number,flags:number,dm:number,name:string,small:number[],rings:number[][],current:string,hash:string];
export const oldParcels:Record<string,[string,Mask[]]>="""
code+=json.dumps(guard,ensure_ascii=False,separators=(',',':'))+';\n'
if '--write' in sys.argv:target.write_text(code,encoding='utf-8')
elif '--probe'not in sys.argv:assert target.read_text(encoding='utf-8')==code
