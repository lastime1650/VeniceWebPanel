"""Check real arm ends and the front panel plane against the original B2 segments.
No centimetre reduction, simplification, or geometry from the guide span solver.
"""
import sys,json
from collections import defaultdict
from pathlib import Path
import pickle,math, numpy as np
d=Path('data/seoul/hdroads-work/blocks-seoul')
def rows(file):
 with file.open('rb') as f:
  while True:
   try: yield from pickle.load(f)
   except EOFError: break

root=Path('refs/district-detail')
read=lambda name:json.loads((root/name).read_text(encoding='utf-8'))
stage=sys.argv[1] if len(sys.argv)>1 else 'final'
before=read('signs-before.json')
after=read('signs-'+stage+'.json')
meta=read('median-index.json')
old={v['id']:v for v in before['records']}
byblock=defaultdict(list)
survey=read('approaches.json')
initial=read('before/source-lines.json')
records=[]
for t in after['records']:
 k=t['id']
 v=old[k]
 for f in ['px','pz','fx','fz','w','h']:
  target=survey[k][f] if k in survey and f not in ('w','h') else v[f]
  assert abs(t[f]-target)<.0001,(k,f)
 s=t['span']
 if k in survey:
  assert abs(t['w']-survey[k]['width'])<.0001 and abs(s['arm']-survey[k]['arm'])<.001,k
 if s['manual']:
  assert abs(t['cx']-v['cx'])<.0001 and abs(s['arm']-v['span']['arm'])<.0001
 rec=dict(id=k,source='fixed' if s['manual'] else 'width',space=s['clearance'],
          oldLength=v['span']['arm'],newLength=s['arm'],reviewed=k in survey)
 records.append(rec)
 for name,g,part in [('old',v,initial.get(k,-1)),('new',t,s['part'])]:
  if part<0:continue
  byblock[(g['px']//4000,g['pz']//4000)].append((rec,name,g,part))
assert len(set(survey).intersection(t['id'] for t in after['records']))==len(survey)
def crossing(t,line,depth):
 x,z=t['px'],t['pz']
 u,w=t['fx'],t['fz']
 for (a,_,b),(c,_,e) in zip(line,line[1:]):
  dx,dz=c-a,e-b
  den=u*dx+w*dz
  if abs(den)<=.86*math.hypot(dx,dz):continue
  m=((x-a)*u+(z-b)*w-depth)/den
  if 0<=m<=1:
   far=(a+m*dx-x)*w-(b+m*dz-z)*u
   if far>0:yield far
def edges(t):
 return {'arm':t['span']['arm'],'face':abs(t['cx'])+t['w']/2}
for (i,j),tags in byblock.items():
 path=d/f'{int(i)}_{int(j)}/B2.pkl'
 db={a['id']:a for a in rows(path) if a['attr']['Kind']=='501'} if path.exists() else {}
 for record,name,t,part in tags:
  k=t['id']
  date,code=meta['lines'][k][part]
  assert code in db,(k,code)
  def hit(depth):
   r=[f for line in db[code]['parts'] for f in crossing(t,line,depth)]
   return min(r) if r else None
  arm=hit(0)
  if arm is None:raise RuntimeError((k,code,'end near a line break'))
  face=hit(.16 if name=='old' else .33 if t['span']['toe']<.26 else .20 if k.endswith('[은평로]-상-26') else .16)
  if name=='new':record.update(source=code,date=date,axis=arm)
  record[name]=dict(source=code,axis=arm,arm=arm-edges(t)['arm'],face=None if face is None else face-edges(t)['face'])
a=[r for r in records if 'axis' in r]
agg={}
for stageName in ('old','new'):
 for kind in ('arm','face'):
  values=[r[stageName][kind] for r in records if stageName in r and r[stageName][kind] is not None]
  agg[stageName+'_'+kind]=dict(samples=len(values),over=sum(float(v)<0 for v in values),minimum=float(min(values)))
print(len(records),len(a),agg)
assert len(a)>0 and before['skipped']==after['skipped'] and len(records)==len(old)
assert min(r['space'] for r in records if r['source']=='width')>=0
out={'registered':before['n'],'cells':before['cells'],'sites':len(records),'ngii':len(a),'summary':agg,'records':records,'unplaced':after['skipped']}
(root/('boundaries-'+stage+'.json')).write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
assert not agg['new_arm']['over'] and not agg['new_face']['over']
