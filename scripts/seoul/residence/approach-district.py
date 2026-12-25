"""Source overlays for entrance road reviews 45..94. Numerical projection only."""
import runpy,sys,itertools
from pathlib import Path
from collections import defaultdict
m=runpy.run_path(str(Path(__file__).with_name('approach-boundaries.py')))
globals().update({k:v for k,v in m.items() if not k.startswith('_')})
from shapely.geometry import mapping
from shapely.affinity import translate
ref=Path('refs/residence')
reg=ref/'approach-district-layers.json'
transformer=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def grid(x,z):
 e,n=transformer.transform(127.115+x/K,37.5025-z/110574)
 return (e-90112)*2,(n-1192896)*2
def gis(filepath,epsg,items,field):
 with zipfile.ZipFile(filepath)as f:
  pre=next(k for k in f.namelist() if k.lower().endswith('.dbf'))[:-3]
  args={k:io.BytesIO(f.read(pre+k))for k in ('dbf','shp','shx')}
 trans=pyproj.Transformer.from_crs(epsg,4326,always_xy=True)
 def project(x,y,*z):return local(*trans.transform(np.asarray(x),np.asarray(y)))
 shp=shapefile.Reader(**args,encoding='cp949',encodingErrors='replace')
 nums=list(items);arrays=[]
 for n in nums:
  x,z=pnt(n);xx,yy=trans.transform(127.115+x/K,37.5025-z/110574,direction='INVERSE')
  arrays.append(box(xx-102,yy-102,xx+102,yy+102))
 tree=sh.STRtree(arrays)
 for rec in shp.iterShapes():
  if not rec.points:continue
  ids=tree.query(box(*rec.bbox))
  if not len(ids):continue
  attrs=shp.record(rec.oid).as_dict()
  if field=='ngiiWalk'and attrs.get('SCLS')!='A0033324'or field=='seoulA004'and attrs.get('STAT_CDE')!='001':continue
  geo=sh.transform(shape(rec.__geo_interface__),project,interleaved=False)
  if not geo.is_valid:geo=geo.buffer(0)
  for i in ids:append(items[nums[i]],field,str(attrs.get('UFID',rec.oid)),geo)
 print(field,sum(len(i[field])for i in items.values()),flush=True)
def append(r,key,label,g,tags=None):
 x,z=r['x'],r['z'];a=translate(g,-x,-z).intersection(box(-68,-68,68,68))
 if not a.is_empty:r[key].append([label,mapping(sh.set_precision(a,.01)),tags])
def build():
 old=read(reg)if reg.exists()else{}
 only=[n for n in [26,28,35,39,40,41,*range(45,99),113,114,*range(118,123),*range(140,154)]if n in C and (str(n)not in old or old[str(n)]['id']!=C[n]['id'])]
 if not only:return
 items={}
 files=defaultdict(list)
 for n in only:
  c=C[n];x,z=pnt(n)
  r=items[n]=dict(n=n,id=c['id'],x=round(x,4),z=round(z,4),title=c.get('title'),date=c.get('photodate'),source='../roadview/residence/'+c['id']+'/meta.json',
    hd=[],osm=[],ngiiRoad=[],ngiiWalk=[],seoulA004=[],views=[s['file']for s in c['shots']])
  e,t=grid(x,z);left=round(e-168);top=round(t+168)
  r['satellite']=[[f'{a}_{b}',a*256-left,top-b*256-256] for a in range(left//256,(left+335)//256+1)for b in range((top-336)//256,(top-1)//256+1)if Path(f'refs/satellite/rapid/13/{a}_{b}.png').exists()]
  q=box(x-68,z-68,x+68,z+68);groups=[[],[],[]]
  for k in near_files(x,z,178):
   tr,cl=terrain(k)
   for idx in tr.query(q):groups[cl[idx]].append(tr.geometries[idx].intersection(q))
  for i,polys in enumerate(groups):
   if polys:append(r,'hd',('road','deck','walk')[i],unary_union(polys))
  for a in range(math.floor((x-160)/4000),math.floor((x+160)/4000)+1):
   for b in range(math.floor((z-160)/4000),math.floor((z+160)/4000)+1):files[f'{a}_{b}'].append(n)
 write(ref/'approach-district-hd.json',{**old,**items})
 for tile,nums in files.items():
  path=Path(f'data/seoul/region/osm-tiles/{tile}.ndjson')
  if not path.exists():continue
  with path.open(encoding='utf8')as file:
   for line in file:
    if '"highway":'not in line and '"barrier":'not in line:continue
    q=json.loads(line)
    if q.get('type')!='way'or not q.get('geometry')or len(q['geometry'])<2:continue
    x,z=local(q['geometry'][0]['lon'],q['geometry'][0]['lat'])
    if all(math.hypot(x-items[n]['x'],z-items[n]['z'])>900 for n in nums):continue
    g=LineString([local(v['lon'],v['lat'])for v in q['geometry']]);a,b,c,d=g.bounds
    for n in nums:
     r=items[n];x,z=r['x'],r['z']
     if not (a<x+68 and c>x-68 and b<z+68 and d>z-68):continue
     tags={k:v for k,v in q['tags'].items()if k in ('highway','barrier','name','lanes','surface','width','maxspeed','access')}
     append(r,'osm','w'+str(q['id']),g,tags)
 print('osm',sum(len(i['osm'])for i in items.values()),flush=True)
 write(ref/'approach-district-hd.json',{**old,**items})
 for name,f in [('ngiiRoad','N3A_A0010000'),('ngiiWalk','N3L_A0033320')]:gis(next((root/'ngii/contin5000').glob('*_'+f+'.zip')),5179,items,name)
 gis(next((root/'seoul-open').glob('x_*/A004_A*.zip')),5186,items,'seoulA004')
 write(reg,{**old,**items})
if __name__=='__main__':build()
