"""Offline reconciliation of all field entries. Run from the workspace root."""
from ground import *
from collections import Counter,defaultdict
import hashlib,math,csv,shapefile,warnings
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
path=Path('public/seoul-traffic')
data=read(path/'field-v1.json')
doc=read(ref/'audit.json')
g=read(ref/'guide-check.json')
audit=read(ref/'decisions.json')
package=read(work/'field.json')
assert data['base']==ix['base']==doc['base']
assert data['tiles']==package['tiles']
assert len(doc['districts'])==26
assert (read(path/'guide-v1.json')==read(work/'guide.json'))
assert set(read(path/'guide-v1.json'))=={k for i,k,f,t,avail in g['rows'] if t in ['B','g','b','T','J']and avail}
art=data['atlas']
for r in art['pages']:assert digest(path/r['name'])==r['sha']
assert set(art['cells'])==set(read(ref/'sources.json'))
for code,c in art['cells'].items():
 assert 0<=c['page']<len(art['pages']) and len(c['outline'])>=3
 assert .1<c['width']<=2 and .05<c['height']<=2.5
 assert c['u']>=8 and c['v']>=8 and max(c['u']+c['W'],c['v']+c['H'])<art['size']
ids=Counter()
for file in (rd/'fac').glob('*.json'):ids.update(r['id'] for r in read(file)['items']if r['t']=='B1')
assert ids==Counter(r[0]for r in audit)
links={};placed=Counter();audio=set();supports=[];openRows=Counter()
for key,t in data['tiles'].items():
 for k,v in t['signs'].items():
  assert k not in links and ids[k]==1 and v in art['cells'];links[k]=v
 for k in t['audio']:
  assert k not in audio;audio.add(k)
 for r in t['cameras']:
  x,z,angle,dist,kind=r
  assert 0<=dist<=7.4+.38+.001 and -180<=angle<=180 and all(math.isfinite(q) for q in r[:-1])
  placed[kind]+=1;supports.append(r)
 for r in t['posts']:assert r[3]in art['cells']
 openRows.update(dict(posts=len(t['posts']),security=len(t['security']),smart=len(t['smart'])))
for k,v,why,j,d in audit:
 assert (links.get(k)or '')==v
 if why=='A064':assert 0<=j<doc['signs']['A064']and d<=1.5001
assert len(links)==doc['signs']['approved']
assert len(audio)==doc['audio']['matched']
assert len(supports)==doc['cameras']['approved']and openRows['posts']==doc['standalone']['candidates']
assert openRows['security']==doc['existingCameras']['safe']
assert all(doc['cameras'][k]==n for k,n in placed.items())
assert sum(s['face']for s in doc['districts'].values())==len(links)
assert all(v.get('face',0)>0 for k,v in doc['districts'].items()if k!='서울 경계 밖')
assert not any(k.endswith(('.jpg','.webp','.jpeg','.svg')) for k in [r.name.lower()for r in path.iterdir()])
# Check every GLB in the installed library rather than just those encountered by the cameras.
models={}
for p in Path('public/seoul-street/models').glob('*.glb'):
 b=p.read_bytes();m,v,n,k=struct.unpack_from('<4sIII',b)
 assert m==b'glTF'and v==2 and n==len(b)
 info=json.loads(b[20:20+k]);counts=[]
 for mesh in info['meshes']:
  for part in mesh['primitives']:
   count=info['accessors'][part['attributes']['POSITION']]['count'];assert count>0;counts.append(count)
 assert counts
 models[p.stem]=[len(counts),sum(counts),digest(p)]
assert sorted(models)==doc['models']
# Raw delivery counts include overlapping releases and links crossing the city limit.
# A C5 polyline can be the underside of a bridge. It is not a count of separate posts.
layers=defaultdict(Counter);explicit=[]
warnings.filterwarnings('ignore',message='Specified encoding.*')
for p in Path('data/seoul/src/ngii/hdmap/x').rglob('C*_*.shp'):
 if p.stem[:2] not in ('C2','C3','C5'):continue
 v=layers[p.stem]
 with p.with_suffix('.dbf').open('rb')as f:n=int.from_bytes(f.read(8)[4:8],'little')
 v['files']+=1;v['raw']+=n
 if p.stem[:2]in('C2','C5'):
  with shapefile.Reader(str(p),encoding='cp949',encodingErrors='replace')as shp:
   for row in shp.iterRecords():
    a=row.as_dict(); t=a.get('Type','');v['class_'+str(t)]+=1
    if a.get('Remark') or a.get('Origin'):
     explicit.append([p.stem,a['ID'],t,a.get('Remark'),a.get('Origin'),a.get('Distance')])
save(ref/'inventory.json',dict(layers=layers,withNotes=explicit,models=models))
results=dict(records=len(audit),matched=len(links),unresolved=len(audit)-len(links),audio=len(audio),ngii=doc['ngii'],
 districtCount=len(doc['districts'])-1,placed=placed,openRows=openRows,art=len(art['cells']),guides=g['applied'],
 glb=len(models),otherLayers=layers,package={f.name:digest(f)for f in path.iterdir()if f.is_file()})
save(ref/'checks.json',results)
print('Checked',len(audit),len(links),len(models),len(art['cells']),g['applied'],openRows,placed)
