"""Cross-check the study areas against NGII, Seoul A004 and OSM. No network access."""
import runpy
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name('approach-boundaries.py')))
globals().update({k:v for k,v in m.items() if not k.startswith('_')})
from shapely.geometry import mapping
layers={n:{} for n in frames}
def survey(name,path,epsg):
 with zipfile.ZipFile(path) as file:
  pre=next(k for k in file.namelist() if k.lower().endswith('.dbf'))[:-3]
  args={k:io.BytesIO(file.read(pre+k)) for k in ['dbf','shp','shx']}
 trans=pyproj.Transformer.from_crs(epsg,4326,always_xy=True)
 def project(x,y,*z):return local(*trans.transform(np.asarray(x),np.asarray(y)))
 shp=shapefile.Reader(**args,encoding='cp949',encodingErrors='replace')
 for n,(tx,iv,ext) in frames.items():
  tiles=box(*ext);out=[];layers[n][name]=out
  pts=iv(np.array(tiles.exterior.coords))
  b=Polygon(np.c_[*trans.transform(127.115+pts[:,0]/K,37.5025-pts[:,1]/110574,direction='INVERSE')]).bounds
  for rec in shp.iterShapeRecords(bbox=b):
   attrs=rec.record.as_dict()
   if not rec.shape.points or name=='ngiiWalk' and attrs.get('SCLS')!='A0033324' or name=='seoulA004' and attrs.get('STAT_CDE')!='001':continue
   geom=tx(sh.transform(shape(rec.shape.__geo_interface__),project,interleaved=False))
   geom=geom if geom.is_valid else make_valid(geom)
   part=tiles.intersection(geom)
   if part.is_empty:continue
   out.append([str(attrs.get('UFID',rec.record.oid)),mapping(sh.set_precision(part,.02))])
 print(name,[(n,len(layers[n][name])) for n in frames])
for name,f in [('ngiiRoad','N3A_A0010000'),('ngiiWalk','N3L_A0033320')]:survey(name,next((root/'ngii/contin5000').glob('*_'+f+'.zip')),5179)
survey('seoulA004',next((root/'seoul-open').glob('x_*/A004_A*.zip')),5186)
keys={1:'-2_-3',6:'0_-1',16:'-3_0',23:'-1_-1',24:'0_-1',42:'1_-2'}
for n,k in keys.items():
 tx,iv,ext=frames[n]
 out=[];region=box(*ext)
 for line in Path(f'data/seoul/region/osm-tiles/{k}.ndjson').read_text('utf8').splitlines():
  if '"highway":' not in line:continue
  q=json.loads(line)
  if q.get('type')!='way' or not q.get('geometry') or len(q['geometry'])<2:continue
  path=tx(np.array([local(v['lon'],v['lat'])for v in q['geometry']]))
  part=LineString(path).intersection(region)
  if not part.is_empty:out.append(['w'+str(q['id']),mapping(sh.set_precision(part,.02))])
 layers[n]['osm']=out
write('refs/residence/approach-layers.json',layers)
