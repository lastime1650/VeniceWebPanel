"""Angle reprojection from existing stills. All pixel coordinates use an
uncropped 520 px width for the #139 interval and 510 for #23, #127 and #128."""
from residence_sources import *
a=load(root/'approach-district-layers.json')['49']
walls=dict(load(root/'approach-district-walls.json')['49'])
pts=walls[288422]
road,walk=[sh.geometry.shape(b) for c,b,*_ in a['hd']]
def check(c):
    L=sh.LineString(c)
    print(round(L.length,2), [round(L.intersection(q).length,2)for q in (road,walk)], [round(L.distance(q),2)for q in (road,walk)])

import runpy
camera=runpy.run_path('scripts/seoul/residence/court-fit.py')['camera']
p=np.array([-9054.15,-934.95])
q=p+np.array([12.9,10.5]);u=(q-p)/np.linalg.norm(q-p)
views=[]
for angle,pixels in [('284',[88,116,145,197,207,217]),('239',[258,286,306,356,369,381])]:
    eye,n,r,f,h=camera(139,angle,520)
    U=[float(np.linalg.solve(np.stack([u,-n-r*(v-260)/f],axis=1),eye-p)[0]) for v in pixels]
    error=[float(U[i]-centre)for i,centre in [(1,12.948),(4,9.78)]]
    assert max(map(abs,error))<.075
    views.append(dict(angle=angle,pixels=pixels,u=U,residual=error))
# Compare the actual instanced centres with the vertical observations.
# Eye and base are in the same DTM as the published model. The repeat beyond
# the visible floors has no height measurement in the existing photographs.
service=load(root/'maple-service.json')
for obs,(width,bounds) in zip(views,[(652,[(189,264),(132,177)]),(616,[(177,236),(114,163)])]):
    eye,n,r,f,h=camera(139,obs['angle'],width)
    matches=[]
    for centre,(top,bottom) in zip(service['centres'][:2],bounds):
        depth=float((p+u*centre['u']-eye)@n)
        measured=service['eyeRelative']+depth*(h-top-bottom)*.5/f
        error=centre['y']-measured
        assert abs(error)<.08
        matches.append(dict(top=top,bottom=bottom,estimated=measured,model=centre['y'],delta=error))
    obs.update(checkWidth=width,vertical=matches)
def segment(tag,vertices):
    guide=sh.LineString(walls[tag])
    L=sh.LineString(vertices)
    distance=max(sh.Point(pt).distance(guide) for pt in vertices)
    # The observed wall is not grounds for extending it across the entrance.
    footprint=L.buffer(.18,cap_style=2)
    assert not footprint.intersects(road) and not footprint.intersects(walk)
    assert distance<.025
    return dict(id=tag,span=round(L.length,4),offset=distance,road=footprint.distance(road),walk=footprint.distance(walk))
lines=[segment(288422,pts[5:7]),segment(288422,pts[6:8]),segment(288443,[(-29.14,8.62),(-1.93,8.185)])]
refs=runpy.run_path('scripts/seoul/residence/ricenz-study.py')
angle=math.atan2(11.62,-10.27)
frame=[-2198.68,-1193.127,angle]
front=refs['frame'](refs['towers'],frame)
walkers=refs['frame'](refs['walk'],frame)
low=[(-13.74,18.45),(-7.52,13.99),(-2.24,11.76),(6.11,11.04),(16.46,11.86)]
panels=sh.union_all([sh.box(14.54,-4.81,22.43,-4.69),sh.box(14.54,-7.47,14.66,-4.69),sh.box(22.31,-7.47,22.43,-4.69),sh.box(22.71,-7.04,25.61,-4.57)])
stationary=sh.LineString(low).buffer(.186).union(panels)
assert stationary.intersection(front).area==0 and stationary.intersection(walkers).area==0
access=sh.LineString([(2.31,-.71),(32.66,-.71)])
assert access.distance(stationary)>2
result={'maple114':views,'miseong':lines,'ricenz':{'gradeWall':low,'retainingAndGlazingArea':stationary.area,'towerClearance':front.distance(stationary),'walkClearance':walkers.distance(stationary),'access':access.distance(stationary)},
'inferred':['wall heights and ends beyond foliage','window depth and upper repetition','light well behind the Ricenz rail and vent depth']}
save(root/'interior-fit.json',result)
print(result)
