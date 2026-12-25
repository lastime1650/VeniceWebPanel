"""Local source window. Create an indexed, resumable snapshot. No imagery or WKT leaves this work tree."""
import csv, ctypes, hashlib, json, math, re, sqlite3, sys, time
from collections import Counter
from pathlib import Path
import numpy as np
import shapely as sh
sys.path[:0]=['scripts/seoul/infrastructure','scripts/render']
from spatial import local, K
from atomic_write import atomic_write_text

root=Path('refs/residence')
work=root/'garden-cache'
work.mkdir(parents=True,exist_ok=True)
osm=Path('data/seoul/region/osm-tiles')
walk=next(Path('data/seoul/src/seoul-open').glob('*도보*csv'))

def memory():
    if sys.platform!='win32': return
    info=(ctypes.c_uint32*16)()
    info[0]=64
    if ctypes.windll.kernel32.GlobalMemoryStatusEx(info) and (info[4]+(info[5]<<32))<2*2**30:
        raise SystemExit('Low free memory, stopped at a block boundary. Run again to resume.')

def coords(p):
    return [(float(a['lon']-127.115)*K,(37.5025-a['lat'])*110574) for a in p]

def side(tags,default):
    m=re.match(r'^([0-9]{1,2}(?:\.\d+)?)\s*(m|미터)?$',tags.get('width','').strip())
    return .5*float(m[1]) if m and .65<=float(m[1])<=12 else default

def category(t,point):
    nat=t.get('natural');lu=t.get('landuse');hw=t.get('highway');lz=t.get('leisure')
    amen=t.get('amenity');parking=t.get('parking');barrier=t.get('barrier')
    if point:
        if nat=='tree': return ('tree',.35)
        if amen=='parking_entrance' or t.get('entrance'):return ('entry',3.4)
        if amen in ('parking','bicycle_parking','bench','waste_disposal','shelter','recycling','waste_basket') or barrier:return ('fixture',1.6)
        return
    if t.get('layer','').startswith('-') or t.get('location')=='underground' or parking=='underground':return
    if t.get('tunnel') in ['yes','building_passage'] or t.get('bridge')=='yes' or t.get('indoor')=='yes':return
    if lu=='residential':
        return ('estate',1. if t.get('residential')=='apartments' else 0.)
    if nat=='tree_row': return ('treeRow',.6)
    if barrier=='hedge': return ('hedge',side(t,.45))
    if barrier in ('wall','fence','retaining_wall','gate','lift_gate'):return ('fence',.5)
    if hw in ('footway','path','pedestrian','steps','cycleway','bridleway','corridor','track'):
        if t.get('area')=='yes':return ('plaza',0.)
        if hw in ('footway','pedestrian','path') and t.get('footway') not in ('crossing','sidewalk') and \
           t.get('surface','') not in ('unpaved','sand','dirt','earth','compacted','gravel','grass','ground') and \
           t.get('access') not in ('no','military'):
            return ('walkPaver',side(t,1.5 if hw=='pedestrian' else .95))
        return ('walk',side(t,1.5 if hw in ['pedestrian','cycleway','track'] else .95))
    if hw in ['service','residential','living_street','unclassified','road']:
        return ('drive',side(t,2.25 if hw=='service' else 2.85))
    if hw and hw not in ['construction','proposed','abandoned']:
        return ('artery',side(t,9 if hw in ('primary','secondary','trunk','motorway') else 4.4))
    if amen=='parking_entrance' or t.get('building') in ('garage','garages','parking'):return ('entry',2.8)
    if amen in ('parking','bicycle_parking','taxi','motorcycle_parking'):return ('parking',.25)
    if lz in ('pitch','playground','sports_centre','fitness_station','swimming_pool','track','water_park','stadium','dog_park'):
        return ('play',.85)
    if nat in ('water','wetland') or t.get('waterway'):return ('water',1.5)
    if lu=='flowerbed':return ('flower',0.)
    if lz=='garden' or lu in ('grass','village_green','allotments') or nat in ('grassland','heath'):return ('grass',0.)
    if nat in ('scrub','shrubbery') or lu=='shrubbery':return ('scrub',0.)
    if nat=='wood' or lu in ('forest','orchard','plant_nursery'):return ('wood',0.)
    if lz=='park':return ('park',0.)
    if lu in ('industrial','retail','commercial','railway','military','farmland','cemetery') or amen in ('school','university','kindergarten','hospital','police','fire_station'):return ('other',0.)

def shape(e,kind):
    if e['type']=='node':return sh.Point(*local(e['lon'],e['lat']))
    if e['type']=='relation':
        if e['tags'].get('type')!='multipolygon':return
        lines=[sh.LineString(coords(m['geometry'])) for m in e['members'] if len(m['geometry'])>=2]
        return sh.build_area(sh.MultiLineString(lines)) if lines else None
    a=coords(e['geometry'])
    if len(a)<2:return
    if kind in ['treeRow','walk','walkPaver','drive','artery','hedge','fence'] and e['tags'].get('area')!='yes':return sh.LineString(a)
    if len(a)>=4 and a[0]==a[-1]:
        p=sh.Polygon(a);return p if p.is_valid else p.buffer(0)
    if kind in ('water','entry'):return sh.LineString(a)

def add(db,id,kind,width,g,title=''):
    if g is None or g.is_empty:return
    x,z,X,Z=g.bounds
    if x>6450 or z>8500 or X< -31300 or Z< -22800:return
    if kind=='estate' and (g.area<450 or g.area>1400000):return
    cur=db.execute('insert or ignore into f(source,kind,r,wkb,title) values (?,?,?,?,?)',(id,kind,width,g.wkb,title))
    if cur.rowcount:
        db.execute('insert into s values (?,?,?,?,?)',(cur.lastrowid,x-width,X+width,z-width,Z+width))

def token(p):
    m=p.stat()
    return p.name,m.st_size,m.st_mtime_ns

def main():
    inputs=sorted(osm.glob('*.ndjson'))
    stamp=hashlib.sha256(Path(__file__).read_bytes()+repr(list(map(token,inputs+[walk]))).encode()).hexdigest()[:12]
    path=work/(stamp+'.sqlite')
    db=sqlite3.connect(path)
    db.executescript('''
        pragma cache_size=-32500;
        create table if not exists f(id integer primary key,source text unique,kind text,r real,wkb blob,title text);
        create virtual table if not exists s using rtree(id,x0,x1,z0,z1);
        create table if not exists done(id text primary key);
    ''')
    processed={row[0] for row in db.execute('select id from done')}
    started=time.time()
    for ix,f in enumerate(inputs):
        if f.name in processed:continue
        i,j=map(int,f.stem.split('_'))
        if i< -8 or i>1 or j< -6 or j>2:continue
        memory()
        with f.open(encoding='utf8') as stream:
            for line in stream:
                if not any(marker in line for marker in ['"landuse":','"natural":','"leisure":','"highway":','"amenity":','"barrier":','"waterway":','"entrance":','"building":"garage','"building":"parking']):continue
                item=json.loads(line);tags=item['tags']
                info=category(tags,item['type']=='node')
                if info is None:continue
                kind,r=info
                add(db,item['type'][0]+str(item['id']),kind,r,shape(item,kind),tags.get('name','') if kind=='estate' else '')
        db.execute('insert into done values (?)',(f.name,));db.commit()
        if ix%14==0:print('OSM block',ix,round(time.time()-started,1),flush=True)
    with walk.open(encoding='cp949',errors='replace',newline='') as stream:
        rows=csv.reader(stream);next(rows)
        for ix,r in enumerate(rows):
            job='n'+str(ix//25000)
            if ix and ix%25000==0:
                memory()
                db.execute('insert or ignore into done values (?)',('n'+str(ix//25000-1),))
                db.commit()
            if job in processed or len(r)<23 or r[0]!='LINK' or r[6] not in ('1000','1001','1010','1011'):continue
            if any(v=='1' for v in r[14:20]+[r[21]]) or not r[4].startswith('LINESTRING'): continue
            g=sh.from_wkt(r[4])
            a=sh.get_coordinates(g)
            b=sh.LineString(np.column_stack(local(a[:,0],a[:,1])))
            if .8<b.length<2500:add(db,'net'+r[5],'net',.95,b)
    db.execute('insert or ignore into done values (?)',(job,))
    db.commit()
    counts=dict(db.execute('select kind,count(*) from f group by kind'))
    meta=dict(stamp=stamp,count=counts,osm='OpenStreetMap contributors, ODbL',walk='서울시 자치구별 도보 네트워크 공간정보 OA-21208')
    atomic_write_text(work/'source.json',json.dumps(meta,ensure_ascii=False,indent=2))
    print(stamp,counts,round(time.time()-started,1),'s',flush=True)
    db.close()

if __name__=='__main__':main()
