"""Versioned inputs for the residential envelope. Keep all source identifiers local."""
import ctypes,hashlib,json,math,sqlite3,sys,re
from collections import Counter,defaultdict
from pathlib import Path
import shapely as sh
import numpy as np
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/city-review','scripts/render']
from spatial import source
from stock import load
from atomic_write import atomic_write_text
root=Path('refs/residence')
cache=root/'profile-cache'
cache.mkdir(parents=True,exist_ok=True)
def save(name,obj):
    atomic_write_text(str(name),json.dumps(obj,ensure_ascii=False,separators=(',',':')))
def stamp(*args):
    h=hashlib.sha256()
    for x in args:
        h.update((x.read_bytes() if isinstance(x,Path) else repr(x).encode()))
    return h.hexdigest()[:14]
def memory():
    if sys.platform=='win32':
        info=(ctypes.c_uint64*8)()
        info[0]=64
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(info) and info[2]<2*2**30:
            raise SystemExit('Low memory. Resume from last block with the same arguments.')
def polygon(xy):
    p=sh.Polygon(xy)
    return p if p.is_valid else p.buffer(0)
def dongnum(x):
    m=re.fullmatch(r'(?:제\s*)?([1-9]\d{0,3})\s*동?',str(x or '').strip())
    return int(m[1]) if m else 0
def key(x,z):
    return str(math.floor(x/1000))+'_'+str(math.floor(z/1000))
def sources():
    folder=root/'garden-cache'
    db=sqlite3.connect((folder/(load(folder/'source.json')['stamp']+'.sqlite')).resolve().as_uri()+'?mode=ro',uri=True)
    return db
def load_estates():
    with sources() as db:
        rows=db.execute("select source,title,wkb from f where kind='estate' order by source").fetchall()
        data=[(r[0],r[1],sh.from_wkb(r[2])) for r in rows]
    return data,sh.STRtree([r[2] for r in data])
def collect():
    # Keep authoritative entrance points separate from footway tips inferred as potential approaches.
    target=cache/('approaches-'+stamp(Path(__file__),root/'entrance-nodes.json',root/'garden-cache'/'source.json')+'.json')
    if target.exists():return load(target)
    pts=[]
    for x,z,kind,src in load(root/'entrance-nodes.json')['nodes']:
        pts.append([x,z,1 if kind=='main' else 2,src,0,0])
    # Retain degree-one endpoints. Reject through paths and multiway junctions, even if
    # split across input blocks. Edges still need an outward normal and a close match.
    with sources() as db:
        for kind,code in [('walk',3),('net',4)]:
            ends=Counter()
            collect=[]
            for ref,b in db.execute('select source,wkb from f where kind=? order by source',(kind,)):
                g=sh.from_wkb(b)
                if g.geom_type!='LineString':continue
                c=sh.get_coordinates(g)
                for x,z in c:ends[round(x),round(z)]+=1
                if g.length<1.6 or g.is_closed:continue
                for first,tail in ((0,1),(-1,-2)):
                    x,z=c[first];dx,dz=c[tail]-c[first];s=math.hypot(dx,dz)
                    if s>=.74:collect.append([round(x,2),round(z,2),code,ref,round(dx/s,4),round(dz/s,4)])
            for r in collect:
                if ends[round(r[0]),round(r[1])]==1:pts.append(r)
    save(target,pts)
    return pts
def public_registry():
    # Never join by name alone. Same PNU, unambiguous dong, compatible floors and area.
    folders=sorted(Path('refs/rapid/register').glob('11*.ndjson'))
    vk=stamp(Path(__file__),[(f.name,f.stat().st_size,f.stat().st_mtime_ns)for f in folders])
    file=cache/('register-'+vk+'.json')
    if file.is_file():return load(file)
    out=defaultdict(list)
    for file0 in folders:
        memory()
        for line in file0.open(encoding='utf8'):
            if '아파트' not in line and '공동주택' not in line:continue
            r=json.loads(line)
            year=r.get('useAprDay') or ''
            fl=int(r.get('grndFlrCnt') or 0)
            if fl<4 or str(r.get('mainAtchGbCd') or '0')!='0' or len(year)!=8 or year[:4]<'1950' or year[:4]>'2026':continue
            m=dongnum(r.get('dongNm'))
            area=r.get('archArea') or 0
            if area<45:continue
            pnu=file0.stem+('2' if r.get('platGbCd')=='1' else '1')+(r.get('bun')or '0000')+(r.get('ji')or '0000')
            out[pnu].append([m,fl,int(year[:4]),round(area,1),int(r.get('hhldCnt') or 0),r.get('heit') or 0,str(r['mgmBldrgstPk'])])
    save(file,out)
    return out
def parcels():
    folder=Path('data/seoul/rapid/vw')
    files=sorted(folder.glob('*.ndjson'))
    signature=stamp(Path(__file__),[(f.name,f.stat().st_size,f.stat().st_mtime_ns)for f in files])
    chunks=cache/('parcel-'+signature)
    chunks.mkdir(exist_ok=True)
    # Small, resumable batches of source features. Exclude low-rise non-residential uses.
    for i in range(0,len(files),60):
        p=chunks/f'{i}.json'
        if not p.exists():
            memory()
            out=[]
            for f in files[i:i+60]:
                for line in f.open(encoding='utf8'):
                    if '공동주택' not in line and '아파트' not in line and '주공' not in line and '아파' not in line and '"use":null' not in line:continue
                    d=json.loads(line)
                    if not d.get('pnu','') or not d['pnu'].startswith('11') or not d['r'] or len(d['r'][0])<6:continue
                    fl=d.get('fl') or 0
                    if fl and fl<4:continue
                    if not fl and not d.get('use'):
                        pts=np.asarray(d['r'][0]).reshape(-1,2)
                        if np.ptp(pts[:,0])*np.ptp(pts[:,1])<150:continue
                    if d.get('ba') and d['ba']<45:continue
                    out.append([d['pnu'],dongnum(d.get('dong')),fl,d.get('ymd'),d['r'][0]])
            save(p,out)
        for r in load(p):
            xy=np.asarray(r.pop()).reshape(-1,2)
            p0=polygon(xy)
            if p0.area>58:yield [*r,p0]
if __name__=='__main__':
    print('gates and path ends',Counter(r[2] for r in collect()),flush=True)
    print('apartment register sites',len(public_registry()),flush=True)
    print('candidate GIS shapes',sum(1 for r in parcels()),flush=True)
