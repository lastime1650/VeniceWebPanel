"""Numeric wall lines within 58 m of candidate panoramas. NGII N3L_B0020000."""
from pathlib import Path
import io,json,math,zipfile,shapefile,pyproj,struct
import numpy as np,shapely as sh
from shapely.geometry import box,LineString,mapping
from shapely.affinity import translate
ref=Path('refs/residence')
src=json.loads((ref/'approach-district-layers.json').read_text('utf8'))
targets=list(src)
proj=pyproj.Transformer.from_crs(5179,4326,always_xy=True)
K=111320*math.cos(math.radians(37.5025))
boxes=[]
for row in src.values():
 x,z=row['x'],row['z']
 a,b=proj.transform(127.115+x/K,37.5025-z/110574,direction='INVERSE')
 boxes.append([a-62,b-62,a+62,b+62])
out={n:[]for n in targets}
with zipfile.ZipFile(next(Path('data/seoul/src/ngii/contin5000').glob('*_N3L_B0020000.zip')))as archive:
 name=next(k for k in archive.namelist() if k.endswith('.shp'))[:-3]
 raw=archive.read(name+'shp')
 offsets=np.frombuffer(archive.read(name+'shx'),'>i4',offset=100).reshape(-1,2)[:,0].astype(np.int64)*2
 bounds=np.zeros((len(offsets),4))
 for j,o in enumerate(offsets):
  if raw[o+8]:bounds[j]=struct.unpack_from('<4d',raw,o+12)
 for key,(a,b,c,d)in zip(targets,boxes):
  x,z=src[key]['x'],src[key]['z']
  for j in np.flatnonzero((bounds[:,0]<c)&(bounds[:,1]<d)&(bounds[:,2]>a)&(bounds[:,3]>b)):
   p=offsets[j]+44;n,k=struct.unpack_from('<ii',raw,p)
   parts=np.frombuffer(raw,'<i4',n,p+8).tolist()+[k]
   xy=np.frombuffer(raw,'<f8',2*k,p+8+4*n).reshape(-1,2)
   lon,lat=proj.transform(*xy.T)
   pts=np.c_[(lon-127.115)*K-x,(37.5025-lat)*110574-z]
   for l,h in zip(parts,parts[1:]):
    if h-l<2:continue
    line=LineString(pts[l:h]).intersection(box(-58,-58,58,58))
    for part in sh.get_parts(line):
     if part.length>.3:out[key].append([int(j),np.array(part.coords).round(3).tolist()])
(ref/'approach-district-walls.json').write_text(json.dumps(out,separators=(',',':')),'utf8')
print('survey lines',sum(map(len,out.values())))
