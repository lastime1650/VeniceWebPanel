"""Batch verification. Hash using bounded memory and confirm the live
register and the post-merge 3D geometry use disjoint identities."""
from pathlib import Path
from collections import Counter,defaultdict
import json,hashlib,math
root=Path('refs/residence')
city=root/'city'
def read(p):return json.loads(p.read_bytes())
def loc(stem):return read(city/('locator-'+stem+'.json'))
def sha(p):
 h=hashlib.sha256()
 with p.open('rb')as f:
  for block in iter(lambda:f.read(2097152),b''):h.update(block)
 return h.hexdigest()
def pos(r):return r['key'],r['index']
def write(name,result):(city/('locator-'+name+'.json')).write_text(json.dumps(result,ensure_ascii=False,indent=1)+'\n','utf8')
def verify():
 result=loc('decisions');report=loc('runtime');rows=result['records'];src=result['sourceHashes']
 categories={'attributeMismatch','noHeightOrArea','multipleGeometries','osmOnly','yearOnly','sourcePositionConflict','noMatchingTower','noCoordinate'}
 pre=[q for q in read(root/'reconcile-disposition.json')['rows']if q['category']in categories]
 other=read(city/'refine-decisions.json')['records']
 expected={str(q['pk'])for q in pre if q['category']=='noCoordinate'}
 keys={str(q['pk'])for q in rows};theirs={str(q['pk'])for q in other}
 assert len(rows)==len(expected)==len(keys)==604 and keys==expected
 assert keys.isdisjoint(theirs) and len(other)==len(theirs)==401 and len(pre)==1005
 assert keys|theirs=={str(q['pk'])for q in pre}
 used=[q for q in rows if q['applied']];refs=[q for q in other if q['action']in ('updated','added')]
 assert all(v['category']=='noCoordinate' and v['reason']and (v['action'] in ('updated','added'))==v['applied']for v in rows)
 direct=set(pos(v)for v in used);expired={pos(v['source'])for v in result['retired']}
 assert len(direct)==len(used) and direct.isdisjoint(expired)
 assert (direct|expired).isdisjoint(pos(v)for v in refs)
 assert len(expired)==len(result['retired']) and expired==set(pos(v)for v in report['hidden'])
 assert report['seen']==len(report['rows'])==len(used) and report['maxBaseGap']<=0
 measured={v['pk']:v for v in report['rows']}
 assert len(measured)==len(used)
 assert all(math.isfinite(x) for v in measured.values() for x in v['pts'])
 confirmed=Counter();sources={};titles=loc('scan')['records']
 title={q['pk']:q for q in titles}
 assert set(title)==keys
 for t in titles:
  if t.get('code'):
   c=t['crosswalk']
   assert len(c)==1 and c[0]['distinct']>=2 and c[0]['code']==t['code']
   assert all(r[0]!=t['parcel']for r in c[0]['sample'])
 for v in used:
  m=measured[v['pk']];e=v['evidence'];t=title[v['pk']]
  assert pos(m)==pos(v)
  assert m['levels']==v['floors']==t['floors'] and m['dong']==v['dong'] and abs(m['h']-t['height'])<1e-6
  assert m['error']<.001 and m['gap']<=0 and 6<=len(m['pts']) and len(m['pts'])%2==0
  assert e['aerial'] in src and e['ngii'] and e['parcel']==t['parcel']
  if v['action']=='updated':
   b=e['raw'];assert pos(b)==pos(v)
   if t['floors']!=b['levels']:confirmed['changedLevels']+=1
   if abs(m['h']-.1*b['height'])>.051:confirmed['changedHeight']+=1
   if m['kind']=='apartments'and b['kind']!=1:confirmed['changedUse']+=1
  if e.get('addressCodeMatched'):confirmed['directAddress']+=1
  if t.get('code'):confirmed['coded']+=1
  if v['dong']==0:confirmed['noDongNumber']+=1
 assert len(src)>1000
 size=0
 for p,h in sorted(src.items()):
  f=Path(p)
  assert sha(f)==h,p
  size+=f.stat().st_size
 print('source SHA256',len(src),size,flush=True)
 for p in (city/'locator-runtime.json',city/'locator-decisions.json',city/'refine-decisions.json',Path('src/character/world/seoul/registryLocator.ts'),Path('src/character/world/seoul/registryLocatorData.ts')):
  sources[p.as_posix()]=sha(p)
 checks=dict(scope='noCoordinate',input=len(rows),other=len(other),otherActions=len(refs),keyCollisions=0,indexCollisions=0,measured=len(measured),
    footprintChanges=len(report['split'])+len(report['added']),retired=len(expired),netRows=len([v for v in used if v['action']=='added'])-len(expired),
    held=Counter(v['reason']for v in rows if v['action']=='held'),confirmed=confirmed,distinctSheets=len({v['evidence']['aerial']for v in used}),
    addressCodes=sum('code'in x for x in titles),sourceHashCount=len(src),sourceBytes=size,failedHashes=0,outputs=sources)
 write('audit',checks)
 print('runtime/ledger',len(used),len(measured),'claimed',len(direct),'retired',len(expired),'other',len(refs),'overlaps',0,confirmed)
if __name__=='__main__':verify()
