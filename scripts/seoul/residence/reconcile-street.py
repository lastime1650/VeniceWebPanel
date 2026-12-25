"""Match only individually reviewed, obsolete rows at the approaches and parks of Imun-ro 35-gil.
    No generic register-date cutoff is used. The output feeds reconcile-estates.py."""
import sys,json,math,hashlib
from pathlib import Path
import numpy as np,shapely as sh
from shapely import Polygon,LineString,Point
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review']
from bld_tiles import items

base=Path('refs/residence')
def read(p):return json.loads(Path(p).read_text('utf8'))
def rows(p):return (json.loads(l) for l in Path(p).open(encoding='utf8'))
def point(lat,lon):return np.array([(lon-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-lat)*110574])
def vec(p):return np.round(np.array(p).reshape(-1),2).tolist()
def geo(r):return Polygon(np.array(r['r'][0]).reshape(-1,2))
def digest(p):return hashlib.sha1(Path(p).read_bytes()).hexdigest()[:8]
captures={i:r for r in read('refs/roadview/residence/captures.json').values() for i in r['points']}
# Preserve the red brick house south of point 109 and the neighbouring upper street at the top of the stone wall.
# Point 109 looks north across the stop line. 110-112 document both sides of the main carriageway.
westViews={}
def views(ii,v,reason):
 for idx in ii:
  key='-5_-11' if idx>4000 else '-6_-11'
  assert (key,idx) not in westViews
  westViews[key,idx]=(v,reason)
views([4212,4213],[(109,'000'),(110,'104')],'Marked crossing and tactile landing opposite Gate 3. The red brick dwelling south of point 109 is #1263, preserved.')
views([4208,4203],[(109,'329'),(110,'104')],'Main road with raised cycleway below the residential terrace. Buildings south of the side street are retained.')
views([4206,4205,4204],[(109,'284'),(110,'104')],'Replacement road and the lower sidewalk alongside the stone slope. The houses behind the slope remain.')
views([991],[(110,'194'),(111,'104')],'Red cycleway, walk and stone retaining slope. Existing brick houses at the crest are outside this footprint.')
views([1037,1042],[(110,'329'),(111,'060')],'Walk and landscaped entrance with tactile paving and planted edge directly beside the northbound bicycle strip.')
views([1038,1039,1040,1050,1051],[(110,'239'),(111,'104')],'South side of raised crossing, red cycleway and planted corner of exercise park. The small partial NGII overlaps are not a matching house.')
views([1047,1054,1055],[(111,'060'),(110,'284')],'Unbuilt north sidewalk at public park. Red bicycle strip, planting, walk and benches.')
views([1053,1052,1048],[(110,'284'),(112,'104')],'Marked two-way carriageway, central yellow lines and speed cushions, visible from both ends.')
views([1049],[(111,'149'),(110,'239')],'South red cycleway and the exercise plaza entrance east of the raised crossing.')
views([989,1060],[(111,'239'),(112,'149')],'Southeast corner of western crosswalk. New cycleway ends at a tactile sidewalk and exercise plaza.')
views([990],[(111,'239'),(111,'284')],'Western junction, paved corner and tactile crossing. Church and existing shops across the far side are retained.')
views([1061],[(111,'284'),(112,'104')],'West crossing and stop line near the lane arrows.')
views([1062],[(111,'329'),(112,'060')],'North walk with bushes and open parkland. Trees occupy what was a three-storey footprint.')
sidewalk={1042:5.21,1047:32.03,1051:.96,1054:24.33,1055:32.85}
for i,ident in {109:'atmIHxlXPJP559kD6XWFsA',110:'o3vWQjmu_oP7Mdq2hIqs-Q',111:'WQUx1DfgNfSEEqsNxU3Fbg',112:'hDiWn1KCsXilPVovP74-jA',
                118:'HxU9ejmcbmBQ86wNJW0i3A',119:'Imie8dwxPFUsTrWcD9rZ5g'}.items():
 assert captures[i]['id']==ident and captures[i]['photodate'].startswith('2026-09-22')
osm={}
for r in rows('data/seoul/region/osm-tiles/-2_-3.ndjson'):
 if r.get('type')!='way' or r['id'] not in (1455917361,1582801229,1582801231,1582801232,1456053201,969454424,1456053187,1456053206,*range(1456053192,1456053201)):continue
 pts=[point(v['lat'],v['lon'])for v in r['geometry']]
 osm[r['id']]=Polygon(pts)if np.array_equal(pts[0],pts[-1])else LineString(pts)
road=osm[1455917361];parcel=osm[969454424];church=osm[1456053187]
titleDB={}
for r in rows('refs/rapid/register/1123011000.ndjson'):
 titleDB.setdefault('11230110001'+r['bun']+r['ji'],[]).append(r)
case={'-5_-11':[4203,4212,4204,4208,4206,4205,4213,4106,4158],'-6_-11':[1037,1062,1053,1048,1060,1049,1061,990,989,1052,1038,1050,1039,991,1040,1042,1047,1051,1054,1055]}
# Only the preconstruction rows visually checked at points 118/119 and 110–112.
# The southern plaza has no OSM park boundary. Pin each old row independently,
# stopping before the residential terrace including #606, #607 and #611.
northPark={1023,1024,1025,*range(1028,1035),*range(1043,1047),*range(1056,1060),*range(1063,1087),*range(1088,1100)}
exercise={*range(992,999),1000,1001,1002,1003,1010,1041}
edgeWalk={1087:3950006,1004:2640130,1007:2640134,
          1005:2640131,1006:2640133,999:2640124,1011:2640479,1012:2640480}
case['-6_-11']+=sorted(northPark|exercise|edgeWalk.keys())
green=sh.union_all([osm[i] for i in range(1456053192,1456053201)])
hashes={'-5_-11':'7375760b','-6_-11':'9ad7363d'}
ngii=[(geo(q),q)for k in case for q in rows('data/seoul/rapid/ngii/'+k+'.ndjson')if q.get('bj')=='1123011000']
gis=[(geo(q),q)for k in case for q in rows('data/seoul/rapid/vw/'+k+'.ndjson') if (q.get('pnu')or'').startswith('1123011000')]
gtr=sh.STRtree([p for p,_ in gis]);ntr=sh.STRtree([p for p,_ in ngii])
report=dict(hashes=hashes,removed=[],pending=[])
def project(p,h,view,pan):
 frame=captures[view]
 img=next(r for r in frame['shots'] if r['file']=='pan-'+pan+'.jpg')
 phi=math.radians(img['pan']);f=430/math.tan(math.radians(img['fov'])*.5)
 rays=np.array(p.exterior.coords)[:-1]-point(frame['lat'],frame['lon'])
 lx=rays@np.array([math.cos(phi),math.sin(phi)])
 z=rays@np.array([math.sin(phi),-math.cos(phi)])
 assert min(z)>0 and img['tilt']==0
 x=700+f*lx/z
 rect=[min(x),430-f*max(.05,h-2.5)/min(z),max(x),430+f*2.5/min(z)]
 return dict(point=view,pan=pan,id=frame['id'],date=frame['photodate'],approxImageRect=np.round(rect).astype(int).tolist())
def parkViews(p,h,north):
 # Record full horizontal bounds where possible. The near field in the same
 # frame may include a tree, play equipment or slope in front of the parcel.
 candidates={118:['000','060','104','149','194'],111:['000','060','329'],112:['060','000'],110:['329','284']} if north else {
             119:['000','060','104','149','194'],111:['104','149','194','239'],112:['104','149','194']}
 hits=[]
 for view,pans in candidates.items():
  for pan in pans:
   try:img=project(p,h,view,pan)
   except AssertionError:continue
   left,_,right,_=img['approxImageRect']
   if left<0 or right>1399:continue
   hits.append((view,-min(left,1399-right),img))
 best={}
 for v,s,img in sorted(hits,key=lambda q:q[:2]):best.setdefault(v,img)
 assert best,(p.bounds,north)
 return sorted(best.values(),key=lambda r:r['point']<118)[:2]
for key,ii in case.items():
 assert digest('public/seoul-bld/'+key+'.bin')==hashes[key]
 db={r[1]:r for r in items(key)}
 for j in sorted(ii):
  k,_,n,kind,fl,h,y,p,pts=db[j]
  overlap,g=max([(gis[i][0].intersection(p).area/p.area,gis[i][1])for i in gtr.query(p)],key=lambda hit:hit[0])
  isPark=key=='-6_-11' and j in northPark|exercise|edgeWalk.keys()
  assert overlap>.988 and (kind in (0,2,3,4) and fl<=(4 if isPark else 3))
  title=titleDB.get(g['pnu'],[])
  maps=[dict(id=ngii[i][1]['id'],use=ngii[i][1]['k'],overlap=round(ngii[i][0].intersection(p).area/p.area,4),
             area=ngii[i][1]['a'])for i in ntr.query(p) if ngii[i][0].intersects(p)]
  assert all(r['overlap']<.5 for r in maps)
  detail=dict(road=1455917361,roadAxisM=round(road.distance(p),3),roadBand53Overlap=round(road.buffer(5.3).intersection(p).area,3),
              footway={str(i):round(osm[i].intersection(p).length,3)for i in (1582801229,1582801231,1582801232,1456053201)},
              activeRegister=[dict(key=str(r['mgmBldrgstPk']),date=r['crtnDay'],gross=r['totArea'])for r in title])
  eligible=False
  if isPark:
   assert not title and overlap>.99 and int(y)<=2001
   assert not n or (j==1003 and n=='유리빌딩2' and g['id']=='2001205026874552786900000000' and not maps)
   assert all(a['use'] in ('BDK005','BDK008') and a['overlap']<.27 for a in maps)
   if j not in edgeWalk:detail.update(views=parkViews(p,h,j in northPark))
   if j in edgeWalk:
    assert not maps and not n and overlap>.995 and g['pnu']=='11230110001'+str(edgeWalk[j]).zfill(8)
    assert db[607][4]==5 and db[607][2]=='남경빌딩' and db[611][4]==5 and db[606][4]==3
    if j==1087:
     detail.update(views=[project(p,h,118,'000'),project(p,h,118,'060')])
     reason='The north park corner is an open bench and paved walk area, not a 3 m utility shed.'
    else:
     assert all(not p.intersects(db[i][7]) for i in (606,607,611))
     source=[(119,'149'),(119,'194'),(111,'194')] if j in (1004,1007) else [(119,'104'),(111,'149' if j in (1011,1012) else '194')]
     detail.update(views=[project(p,h,v,pan) for v,pan in source],
       preserved=['-6_-11#606','-6_-11#607','-6_-11#611'],terraceDistance=round(min(p.distance(db[i][7]) for i in (606,607,611)),3))
     reason=('Street corner by the retaining wall and tactile sidewalk. The five-storey building behind it is #607.' if j in (1004,1007)
        else 'Open lawn and exercise equipment in front of #606 and #611. No additional one- or two-storey structures in the corresponding foreground from 111 and 119.')
   elif j in northPark:
    fraction=osm[1456053206].intersection(p).area/p.area
    assert fraction>.32 and green.intersects(p)
    detail.update(park1456053206Fraction=round(fraction,4),greenFraction=round(green.intersection(p).area/p.area,4))
    reason='New public hillside park, planted berm and adjacent walks. No matching current title or NGII building. The small shelter seen from 118 is a different structure.'
   else:
    assert p.bounds[3]<-10754 and p.distance(db[606][7])>.3 and p.distance(db[611][7])>0
    detail.update(preserved=['-6_-11#606','-6_-11#611'],terraceDistance=round(p.distance(db[606][7]),3))
    reason='New exercise plaza above the fieldstone wall. Cross-check from 119 and 111–112. No matching title or current NGII shape. Keep neighbouring residences behind the lawn.'
   eligible=True
  elif key=='-5_-11' and j==4106:
   assert not title and g['pnu']=='1123011000102570687' and g['id']=='1966205372674552315400000000' and not maps
   keep=db[2587]
   doc=titleDB['1123011000102570686'][0]
   assert keep[4]==doc['grndFlrCnt']==4 and abs(doc['heit']-keep[5])<.05 and keep[7].intersection(church).area>97.
   detail.update(preserved='-5_-11#2587',ngiiKept='B0010000000RLMR45',OSMChurch=1456053187,
     neighbourOverlap=round(church.intersection(p).area,2),observedWalkwayOverlap=1.65,
     views=[project(p,h,1,'104'),project(p,h,1,'149')])
   reason='Former 1966 shop. Current address 143-1 has its own NGII footprint and register row. Preserve it.'
   eligible=True
  elif key=='-5_-11' and j==4158:
   assert len(title)==1 and title[0]['mgmBldrgstPk']==1007121197 and title[0]['crtnDay']=='20220813'
   assert g['pnu']=='1123011000102620054' and g['id']=='1960205357094552082300000000' and not maps
   assert title[0]['totArea']<.41*p.area and parcel.contains(p) and parcel.boundary.distance(p)>16.
   assert detail['footway']['1582801231']>6.6
   detail.update(observedWalkwayOverlap=30.95,views=[project(p,h,1,'149'),project(p,h,2,'104')])
   reason='Former single-storey house. Title record still exists (1960, last updated 2022), but no current NGII house. The 2026 sidewalk and street views supersede this old footprint.'
   eligible=True
  else:
   assert not title and not n
   if j in sidewalk:
    detail['observedWalkwayOverlap']=sidewalk[j]
    detail['park1456053206Fraction']=round(osm[1456053206].intersection(p).area/p.area,4)
    assert detail['park1456053206Fraction']>.80 or detail['footway']['1582801232']>4
   elif j==1040:assert detail['footway']['1582801232']>2.
   else:assert detail['roadBand53Overlap']>0.
   if j==4213:
    assert p.bounds[3]<-10777 and db[1263][7].bounds[1]>-10771 and db[1269][7].bounds[1]>-10771
    detail['preserved']=['-5_-11#1263','-5_-11#1269']
   check=westViews.get((key,j))
   reason='No independent verification'
   if check:
    detail.update(views=[project(p,h,*v)for v in check[0]])
    reason=check[1];eligible=True
  record=dict(site='래미안 라그란데',key=key,index=j,pnu=g['pnu'],gisId=g['id'],year=int(y),kind=int(kind),levels=int(fl),
    pts=vec(pts),name=n,landUse=g.get('use'),ngii=maps,gisOverlap=round(overlap,4),sourceArea=round(p.area,2),
    fractionInside=round(parcel.intersection(p).area/p.area,4),edge=round(p.distance(parcel.boundary),3),street=detail,
    reason=reason)
  report['removed' if eligible else 'pending'].append(record)
print('eligible',len(report['removed']),'held',len(report['pending']))
(base/'reconcile-street.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
