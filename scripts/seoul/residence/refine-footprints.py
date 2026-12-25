"""Three joined Songpa towers and two missing mixed-use buildings.
Use 5cm Q throughout. Never paint the optional external entrance steps into a tower."""
from pathlib import Path
from collections import Counter
from shapely.affinity import affine_transform,translate
import numpy as np, shapely as sh
import json,sys,math,runpy
sys.dont_write_bytecode=True
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import near_files,terrain
base=Path('refs/residence/city')
def read(name):return json.loads((base/('refine-'+name+'.json')).read_bytes())
def coords(g):return np.round(np.asarray(g.exterior.coords[:-1]).reshape(-1),2).tolist()
def center(g):return [round(x,4)for x in g.centroid.coords[0]]
def poly(r):return sh.Polygon(np.array(r[0]).reshape(-1,2),[np.array(z).reshape(-1,2)for z in r[1:]]).buffer(0)
def q(g):return sh.orient_polygons(sh.set_precision(g,.05),exterior_cw=True)
osm=read('osm')['features']
tiles=read('live')['tiles']
titles=read('titles')['byPk']
def geometry(key,i):
    row=next(r for r in tiles[key]['rows']if r['index']==i)
    return poly([np.asarray(a).reshape(-1,2)*.05+tiles[key]['origin']for a in row['rings']])
def measured(k):
    return sh.unary_union([poly(row['r'])for row in osm if row['id']==k])
def identifier(key):return [key,tiles[key]['digest'],tiles[key]['n']]
def audit(g,dropped=None):
    x,z=center(g);neighbours=[];layers=[[],[],[]]
    for key,t in tiles.items():
        if abs(t['origin'][0]-x)>700 or abs(t['origin'][1]-z)>700:continue
        for row in t['rows']:
            i=row['index']
            if (key,i)==dropped or math.dist(row['center'],(x,z))>175:continue
            h=poly([np.asarray(a).reshape(-1,2)*.05+t['origin']for a in row['rings']])
            if g.distance(h)>30:continue
            neighbours.append([round(g.distance(h),4),key,i,round(g.intersection(h).area,6)])
    for key in near_files(x,z,175):
        tr,cl=terrain(key)
        for i in tr.query(g.buffer(48)):
            layers[cl[i]].append(tr.geometries[i])
    hd={}
    for name,geoms in zip(['road','elevated','walk'],layers):
        h=sh.unary_union(geoms)
        hd[name]=dict(overlap=round(g.intersection(h).area,6),distance=None if h.is_empty else round(g.distance(h),4))
    assert all(m['overlap']==0 for m in hd.values())
    assert not any(m[3]>0 for m in neighbours)
    return dict(nearby=sorted(neighbours)[:6],hd=hd)
source=geometry('2_0',1473)
assert abs(source.area-3291.484)<.01
# Positive u follows the common retail frontage. A leg of each tower projects
# north-east in the plan and the three leg centres identify the corresponding
# L-shaped OSM buildings. The cut along the street is inferred, not cadastral.
a=np.array([.737,.676]);a/=np.linalg.norm(a)
M=np.array([a,[-a[1],a[0]]]);origin=np.array([2930.8,661.0])
def local(g):return affine_transform(g,[*M[0],*M[1],*(-M@origin)])
def world(g):return affine_transform(g,[*M.T[0],*M.T[1],*origin])
cuts=[11.93,55.76,81.54,125.44,139.03]
boundaries=[-1,*cuts,200]
# 0.129 m2 is shared with the corner of the existing 3m auxiliary building.
# Retain that building. The separation is made on the affected shop face.
obstacle=geometry('3_0',2307)
s=source.difference(obstacle.buffer(.05,join_style='mitre'))
parts=[q(world(local(s).intersection(sh.box(u,-5,v,60)))) for u,v in zip(boundaries,boundaries[1:])]
assert all(g.geom_type=='Polygon' and g.is_valid and not g.interiors for g in parts)
new=sh.unary_union(parts)
assert new.geom_type=='Polygon' and not new.interiors and abs(new.area-sum(g.area for g in parts))<.0001
assert new.distance(obstacle)>.025
retail=next(r for r in (json.loads(line) for line in Path('refs/rapid/register/1171011300.ndjson').open('rb'))
            if str(r['mgmBldrgstPk'])=='1000000000000001011650')
assert retail['archArea']==607.97 and retail['heit']==5.6 and retail['grndFlrCnt']==1 and retail['useAprDay']=='20211231'
retailId=str(retail['mgmBldrgstPk'])
site='송파시그니처롯데캐슬'
changes=[];estates=[]
def emit(g,pk,dong,site,kind,floors,height,year):
    c=np.array(g.exterior.coords[:-1]).mean(axis=0)
    key='%d_%d'%(math.floor(c[0]/1000),math.floor(c[1]/1000))
    assert np.all(np.abs(c-tiles[key]['origin'])<500)
    index=tiles[key]['n']+sum(v['key']==key for v in changes)
    assert sh.is_ccw(g.exterior)==False
    row=dict(pk=pk,key=key,index=index,digest=tiles[key]['digest'],expectedLength=tiles[key]['n'],site=site,
        dong=dong,floors=floors,height=height,kind=kind,year=year,pts=coords(g),center=center(g),
        chunk=[math.floor(c[0]/200),math.floor(c[1]/200)],area=round(g.area,5),vertices=len(g.exterior.coords)-1)
    changes.append(row)
    return row
for j,g in enumerate(parts):
    if j%2==0:
        emit(g,retailId,0,site+' 상가동',4,1,5.6,2021)
        continue
    dong=115+j//2
    pk,t=next((k,v)for k,v in titles.items() if v['bldNm']==site and v['dongNm']==str(dong)+'동')
    assert t['grndFlrCnt']==17 and t['useAprDay']==retail['useAprDay']
    row=emit(g,pk,dong,site,1,17,t['heit'],2021)
    ref='r'+str(19653157+j//2)
    shape=measured(ref)
    assert shape.geom_type=='Polygon' and abs(shape.area/t['archArea']-1)<.05
    assert abs(g.area-t['archArea'])<1.5
    dx,dz=np.array(g.centroid.coords[0])-np.array(shape.centroid.coords[0])
    aligned=translate(shape,dx,dz)
    estates.append(dict(pk=pk,osm=ref,osmArea=round(shape.area,4),legalArea=t['archArea'],
        rawIntersects=round(g.intersection(shape).area,3),shift=[round(dx,3),round(dz,3)],
        centeredOverlap=round(g.intersection(aligned).area/min(g.area,shape.area),5),
        oldAngleShift=round(math.hypot(dx,dz),3)))
touch=[round(g.boundary.intersection(h.boundary).length,4)for g,h in zip(parts,parts[1:])]
assert min(touch)>10
report=dict(songpa=dict(original=['2_0',1473],sourceArea=round(source.area,6),tiles=[identifier(k)for k in ('2_0','3_0')],
        osmRetail='r19654845',marketArea=round(sum(g.area for g in parts[::2]),4),marketLegalArea=retail['archArea'],marketRegisterId=retailId,
        union=round(new.area,4),oldBoundaryDelta=round(source.symmetric_difference(new).area,5),
        previousAuxiliaryOverlap=round(source.intersection(obstacle).area,5),finalAuxiliaryClearance=round(new.distance(obstacle),5),
        contactsM=touch,cuts=cuts,controls=estates,audit=audit(new,('2_0',1473))))
pk='10131100319715';t=titles[pk]
assert t['bldNm']=='디앤제이하우징' and t['grndFlrCnt']==12 and t['heit']==35.8
o=measured('w1466120834');g=q(o)
vw=next(m for m in read('vw')['features']if m['id']=='2022193783564565187900000000')
h=poly(vw['r'])
assert vw['pnu']=='1138010300102810089' and vw['ymd']=='2022-05-23' and vw['nm']==t['bldNm']
assert abs(vw['ba']-t['archArea'])<.05 and vw['fl']==t['grndFlrCnt'] and vw['h']==t['heit']
assert h.intersection(o).area/o.area>.93
row=emit(g,pk,0,t['bldNm'],1,12,35.8,2022)
assert row['key']=='-17_-12'and row['index']==2925
report['bulgwang']=dict(originalTile=identifier(row['key']),osm='w1466120834',gis=vw['id'],osmArea=round(o.area,4),
   legalArea=t['archArea'],gisArea=round(h.area,4),gisAttributedArea=vw['ba'],intersection=round(o.intersection(h).area,4),audit=audit(g))
pk='10081100273430';t=titles[pk];uid='B0010000000RNZLAK'
ng=next(f for f in read('ngii')['features'] if f['id']==uid)
assert t['bldNm']==ng['an']=='스마트트라움' and t['grndFlrCnt']==ng['fl']==16 and t['hhldCnt']==127 and t['heit']==50.8
assert t['useAprDay']=='20220407' and t['bun']=='0128' and t['ji']=='0034'
dbf=runpy.run_path(str(Path(__file__).with_name('locator-address.py')))['subset']([uid])[uid]
assert dbf['bj']==ng['bj']=='1126010200' and dbf['mainNo']==236 and dbf['subNo']==0 and dbf['alias']==t['bldNm']
survey=poly(ng['r']);upper=measured('w1477874108')
assert abs(survey.area/t['archArea']-1)<.06 and survey.intersection(upper).area/upper.area>.88
# The source alias identifies the 16-storey block. The 13-storey namesake
# further south stays untouched. Retain the small adjacent corners as well.
adj=[(i,geometry('-4_-11',i))for i in (1348,2661,2663)]
before=[[i,round(survey.intersection(p).area,5)] for i,p in adj]
g=q(survey.difference(sh.union_all([p for i,p in adj if survey.intersects(p)]).buffer(.05,join_style='mitre')))
assert g.is_valid and g.geom_type=='Polygon' and not g.interiors and sh.minimum_clearance(g)>.12
assert max(v[1]for v in before)<2.2 and abs(g.area/survey.area-1)<.005
row=emit(g,pk,0,t['bldNm'],1,t['grndFlrCnt'],t['heit'],2022)
assert row['key']=='-4_-11' and row['index']==2868
report['sangbong']=dict(originalTile=identifier(row['key']),osm='w1477874108',ngii=uid,dbf=dbf,osmArea=round(upper.area,5),
    legalArea=t['archArea'],surveyArea=round(survey.area,5),intersection=round(survey.intersection(upper).area,5),
    nearestBefore=before,clearance=[[i,round(g.distance(p),5)]for i,p in adj],audit=audit(g))
report['additions']=changes
(base/'refine-footprints.json').write_text(json.dumps(report,ensure_ascii=False,indent=1)+'\n',encoding='utf-8')
print('area before, after',source.area,new.area,'contacts',touch,'changes',[(r['key'],r['index'],r['area'])for r in changes])
