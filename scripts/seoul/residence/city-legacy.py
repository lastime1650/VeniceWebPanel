"""Separate source seams from residual pre-redevelopment buildings.
An intersection by itself is never a removal decision."""
import runpy,struct,hashlib
lib=runpy.run_path('scripts/seoul/residence/flats-spatial.py')
globals().update({k:v for k,v in lib.items() if not k.startswith('_')})
s=load('footprints-before-retirement')
a={r['id']:r for r in s['rows']}
checked={r['id'] for r in s['rows'][:s['count']]}
contacts=defaultdict(list)
for c in load('overlap-before-retirement')['contacts']:
    i,j=c['ref']
    if i not in checked:i,j=j,i
    assert i in checked
    contacts[j].append(dict(ref=i,area=c['area'],name=a[i]['name'],pk=a[i]['pk']))
@functools.lru_cache(12)
def titles(bj):
    f=Path('refs/rapid/register')/(bj+'.ndjson')
    if not f.exists():return None
    res=defaultdict(list)
    for r in map(json.loads,f.open('rb')):
        k=bj+('2'if r['platGbCd']=='1'else'1')+r['bun']+r['ji']
        res[k].append(dict(name=r.get('bldNm'),n=r.get('dongNm'),date=r.get('useAprDay'),h=r.get('heit')))
    return res
def original(r):
    key,j=r['id'].split(':')
    i=int(j)
    b=Path('public/seoul-bld/'+key+'.bin').read_bytes()
    x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',b,8)
    if i>=n:return
    rs=np.frombuffer(b,'<u4',n+1,32)
    vi=np.frombuffer(b,'<u4',nr+1,36+4*n)
    xy=np.frombuffer(b,'<i2',nv*2,40+4*(n+nr)).reshape(-1,2)
    rings=[np.round(xy[vi[t]:vi[t+1]]*.05+[x,z],3).reshape(-1).tolist() for t in range(rs[i],rs[i+1])]
    if rings!=r['rings']:return
    off=40+4*(n+nr+nv)
    pad=(n*2+3)&~3
    h,m,flags,year=[int(np.frombuffer(b,'<u2',n,off+v*pad)[i])for v in range(4)]
    small=np.frombuffer(b,'u1',n*8,off+4*pad).reshape(n,8)[i].tolist()
    name=int(np.frombuffer(b,'<i4',n,off+4*pad+n*8)[i])
    names=json.loads(b[off+4*pad+n*12:off+4*pad+n*12+size])
    if (names[name]if name>=0 else '')!=r['name']or h/10!=r['h'] or m/10!=r['base']or small[0]!=r['kind']:return
    return dict(key=key,index=i,digest=hashlib.sha1(b).hexdigest()[:8],year=year,flags=flags,small=small,center=pair(polys(rings)))
def run():
    result=[]
    for k,hits in sorted(contacts.items()):
        r=a[k]
        if k in checked or k.startswith('osm'):continue
        t=original(r)
        if not t:continue
        p=polys(r['rings'])
        e=dict(id=k,name=r['name'],old=t,area=round(p.area,2),current=hits)
        e['sum']=round(sum(h['area']for h in hits),3)
        result.append(e)
        if not t['flags']&2:continue
        for kind in ('vw','ngii','osm'):
            found=sorted(spatial(p,kind),key=lambda x:-x['match'])
            e[kind]=found[:4]
        if not e['vw']:continue
        link=e['vw'][0]
        if not link.get('pnu'):continue
        parcel=link['pnu']
        regs=titles(parcel[:10])
        if regs is None:continue
        e['titles']=regs.get(parcel,[])[:4]
        e['canReview']=link['match']>.985 and link['cover']>.985 and not e['titles'] and (t['year']or 2025)<2010 and e['sum']>1 and not any(v['match']>.72 and v['cover']>.72 for v in e['ngii']+e['osm'])
    store('legacy-probe',result)
    print('tested',len(result),'review',sum(bool(r.get('canReview'))for r in result))
    print(Counter((r['old']['flags']&6,bool(r['old']['year']))for r in result))
    print(Counter((r['name']if r['name']else 'other')for r in result if r.get('canReview')))
if __name__=='__main__':run()
