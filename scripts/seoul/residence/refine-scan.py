"""Collect raw evidence for exactly the 401 located register rows, read-only.
Run in the batch lane. Stages are resumable, caching each source with SHA-256."""
from pathlib import Path
from collections import defaultdict
import hashlib,json,sys,runpy,os
import numpy as np
import shapely as sh
sys.dont_write_bytecode=True
base=Path('refs/residence')
out=base/'city'
read=lambda f: json.loads(Path(f).read_bytes())
def save(name,obj):
    path=out/('refine-'+name+'.json')
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n','utf-8')
    tmp.replace(path)
def memory():
    if os.name=='nt':
        import ctypes
        mem=(ctypes.c_ulonglong*8)()
        mem[0]=64
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
            if mem[2]<2.5*1024**3:raise SystemExit('Memory low, resume after checkpoint')
def hashfile(path):
    with path.open('rb')as fp:return hashlib.file_digest(fp,'sha256').hexdigest()
disp=read(base/'reconcile-disposition.json')
members={r['pk']:r for r in disp['rows'] if r['category'] in disp['pending'] and r['category']!='noCoordinate'}
records={r['pk']:r for r in read(base/'reconcile-city.json')['records'] if r['pk'] in members}
assert len(records)==len(members)==401
groups=defaultdict(set)
heads=defaultdict(list)
for pk,r in records.items():
    groups[r['bj']].add(pk)
    for g in r['sourceNGII']+r['gis']+r['osm']:
        x,z=g.get('xy') or g['center']
        for i in range(int((x-160)//1000),int((x+160)//1000)+1):
            for j in range(int((z-160)//1000),int((z+160)//1000)+1):
                heads[f'{i}_{j}'].append((pk,x,z))
def titles():
    matched={};sha={}
    for bj,pks in sorted(groups.items()):
        path=Path('refs/rapid/register')/(bj+'.ndjson')
        sha[str(path)]=hashfile(path)
        with path.open('rb')as file:
            for line in file:
                if b'"mgmBldrgstPk"'not in line:continue
                q=json.loads(line)
                key=str(q['mgmBldrgstPk'])
                if key not in pks:continue
                v=records[key]
                assert q['useAprDay']==v['approved'] and q['grndFlrCnt']==v['floors']
                assert (q['archArea'] or 0)==v['area'] and (q['heit']or 0)==v['height']
                q['mgmBldrgstPk']=key
                matched[key]=q
    assert len(matched)==401
    save('titles',dict(sha256=sha,byPk=matched))
def collect(kind):
    features=[];lookup=defaultdict(list);sha={};total=0
    for key,probes in sorted(heads.items()):
        path=Path('data/seoul/rapid')/kind/(key+'.ndjson')
        if not path.exists():continue
        sha[str(path)]=hashfile(path)
        boxes=[]
        with path.open('rb') as f:
            for line in f:
                r=json.loads(line);total+=1
                if not r['r']:continue
                outer=r['r'][0]
                if len(outer)<6:continue
                xx=outer[::2];zz=outer[1::2]
                boxes.append((r,min(xx),min(zz),max(xx),max(zz)))
        if not boxes:continue
        index=sh.STRtree(sh.box(*np.asarray([b[1:]for b in boxes]).T))
        keep=defaultdict(set)
        for pk,x,z in probes:
            for i in index.query(sh.box(x-78,z-78,x+78,z+78)):keep[int(i)].add(pk)
        for i in sorted(keep):
            row=boxes[i][0]
            for pk in keep[i]:lookup[pk].append(len(features))
            row['file']=key
            features.append(row)
        if len(sha)%30==0:memory()
    save(kind,dict(sha256=sha,total=total,features=features,byPk=lookup))
    print(kind,len(sha),total,len(features),flush=True)
def addresses():
    m=runpy.run_path('scripts/seoul/residence/locator-address.py')
    ids={r['id']for r in read(out/'refine-ngii.json')['features']if r['id']}
    addresses=m['subset'](sorted(ids))
    save('dbf',dict(sha256={str(m['F']):hashfile(m['F'])},addresses=addresses))
    print('addresses',len(ids),len(addresses),flush=True)
steps={'titles':titles,'ngii':lambda:collect('ngii'),'osm':lambda:collect('osm'),'vw':lambda:collect('vw'),'dbf':addresses}
for name,fn in steps.items():
    if '--all' in sys.argv or name in sys.argv or not (out/('refine-'+name+'.json')).exists():
        memory()
        fn()
