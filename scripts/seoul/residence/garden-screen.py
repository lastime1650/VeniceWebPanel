"""Reproject the observed Maple Xi 139 facade into the Three.js station plane.
Probe only the saved local evidence and exported geometry. Distances in metres.
"""
from importlib import import_module
import json,math,gzip,struct
from pathlib import Path
import numpy as np
import shapely as sh

audit=import_module('play-song-clearance')
read=audit.read
root=audit.root
atomic_write_text=audit.atomic_write_text
basis=np.array([[.78023,-.62549],[.62549,.78023]])
origin=np.array([-9048.65,-947.05])

def terrain():
    raw=gzip.decompress(Path('public/seoul-ground/-10_-1.bin').read_bytes())
    n,step,x0,z0,base,scale=struct.unpack_from('<Hfiiff',raw,6)
    h=np.frombuffer(raw,'<i2',n*n,offset=32).astype(float).reshape(n,n)
    h[:,0]=np.cumsum(h[:,0])
    h=base+np.cumsum(h,axis=1)*scale
    def sample(pt):
        u,v=(pt-np.array([x0,z0]))/step
        i,j=int(u),int(v)
        x,z=u-i,v-j
        if x+z<=1:return h[j,i]+(h[j,i+1]-h[j,i])*x+(h[j+1,i]-h[j,i])*z
        return h[j+1,i+1]+(h[j+1,i]-h[j+1,i+1])*(1-x)+(h[j,i+1]-h[j+1,i+1])*(1-z)
    return sample

def local(q):
    return (np.asarray(q)-origin)@basis/(basis[0]@basis[0])

def observe(eye,pan,px,py,offset=4.56,eyeHeight=2.75):
    theta=math.radians(pan)-math.atan2(.62549,.78023)
    focal=430/math.tan(math.radians(40))
    rx=(px-700)/focal
    # Intersect the photo ray with the near plane v=4.56. An estimated
    # lens height is used only for the vertical residual.
    scale=(eye[1]-offset)/(math.cos(theta)-math.sin(theta)*rx)
    assert scale>0
    return [eye[0]+scale*(math.sin(theta)+math.cos(theta)*rx),eyeHeight+scale*(430-py)/focal]

def check():
    controls=audit.capture((20,139))
    eye=local(controls[139]['position'])
    prefix='estate-20-'
    footprint=read(root/'garden-footprints.json')
    roof=prefix+'parking-canopy'
    heights=read(root/'garden-height.json')
    clearance=read(root/'garden-clearance.json')['results']
    # The bottom pair on each of the 32 wall panels must be below grade.
    # The portal returns have four boxes with six quads per box.
    panels=np.asarray(heights[prefix+'parking-sill'])[:32*6].reshape(32,6)
    bottoms=panels[:,[0,3,5]]
    returns=np.asarray(heights[prefix+'return']).reshape(4,36)
    baseCorners=returns[:,[0,1,7,13]]
    assert bottoms.max()<-.15 and baseCorners.max()<-.14
    assert np.min(panels[:,[1,2]])>1.45
    # Six strips in every cross-section. Read the actual terminal positions
    # from the two triangles of each quad, as emitted by the runtime.
    q=local(footprint[roof]).reshape(-1,6,6,2)
    y=np.asarray(heights[roof]).reshape(-1,6,6)
    seam=np.linalg.norm(q[1:,:,0]-q[:-1,:,1],axis=2)
    assert seam.max()<.001
    assert np.max(np.abs(y[1:,:,0]-y[:-1,:,1]))<.00015
    near=np.vstack((q[:,5,5],q[-1,5,2]))
    level=np.r_[y[:,5,5],y[-1,5,2]]
    width=np.mean(q[:,5,5,1]-q[:,0,0,1])
    assert np.max(np.abs(near[:,1]-4.56))<.002
    assert len(near)==17
    # Manual points at the top of the steel beam. End panel is intentionally
    # clipped against the entrance and assessed separately.
    picks={
      0:[(9,797,357),(10,1090,285)],
      60:[(9,106,315),(10,487,306),(11,750,306),(12,912,306),(13,1056,306),(14,1181,306),(15,1250,306),(16,1316,305)],
      104:[(11,285,275),(12,493,304),(13,615,324),(14,685,339),(15,715,341),(16,753,344)]}
    data=[]
    camera=read(root.parent/'roadview/residence/captures.json')[controls[139]['id']]
    ground=terrain()
    worldEye=ground(np.array(controls[139]['position']))+.10+2.65
    frontEye=ground(np.array(controls[20]['position']))+.10+2.65
    frontCoord=local(controls[20]['position'])
    front=near[0]
    frontCam=read(root.parent/'roadview/residence/captures.json')[controls[20]['id']]
    angle=next(o['pan']for o in frontCam['shots'] if o['file']=='pan-104.jpg')
    theta=math.radians(angle)-math.atan2(.62549,.78023)
    dx,dz=front-frontCoord
    focal=430/math.tan(math.radians(40))
    dep=math.sin(theta)*dx-math.cos(theta)*dz
    x20=700+focal*(math.cos(theta)*dx+math.sin(theta)*dz)/dep
    y20=430-focal*(ground(origin+basis@front)+level[0]-frontEye)/dep
    for pan,entries in picks.items():
        shot=next(a for a in camera['shots'] if a['file']==f'pan-{pan:03}.jpg')
        assert shot['fov']==80 and shot['tilt']==0
        for index,x,z in entries:
            u,h=observe(eye,shot['pan'],x,z)
            delta=math.radians(shot['pan'])-math.atan2(.62549,.78023)
            du,dv=near[index]-eye
            depth=math.sin(delta)*du-math.cos(delta)*dv
            focal=430/math.tan(math.radians(40))
            worldBase=ground(origin+basis@near[index])
            predX=700+focal*(math.cos(delta)*du+math.sin(delta)*dv)/depth
            predY=430-focal*(worldBase+level[index]-worldEye)/depth
            data.append(dict(pan=shot['pan'],px=[x,z],post=index,u=round(u,4),du=round(float(u-near[index,0]),4),
                             h=round(h,4),dh=round(float(h-level[index]+worldEye-2.75-worldBase),4),
                             mapDeltaPixels=np.round([predX-x,predY-z],2).tolist(),
                             mapHeightGapM=round(float((predY-z)*depth/focal),4)))
    inner=np.array([[abs(r['du']),abs(r['dh'])] for r in data if r['post']!=16])
    tip=[abs(r['du'])for r in data if r['post']==16]
    # Check plan clearance of the actual needle and edge geometry. Treat
    # sides of the vertical glass and strips by the projected roof extent.
    site=read(root/'garden-bed-check.json')['sites']['20']
    beds=site['mesh']
    parts={name:audit.planar(beds[prefix+name])for name in
            ('parking-canopy','coping','granite','turn','paving','paving-band')}
    gaps={}
    for name in ('maple-cypress','maple-verge','maple-blossoms'):
        # Convex hull per triangle preserves boundary lines on vertical cards.
        triangles=sh.convex_hull(sh.multipoints(np.array(beds[name]).reshape(-1,3,2)))
        gaps[name]={tag:round(float(sh.distance(triangles,part).min()),4)for tag,part in parts.items()}
        assert min(gaps[name].values())>0
    stems=[p for p in site['planted']if p.get('form')=='columnar']
    assert len(stems)==9
    cards=np.array(beds['maple-cypress']).reshape(len(stems),-1,2)
    over=[]
    for points,r in zip(cards,stems):
        d=np.max(np.linalg.norm(points-[r['x'],r['z']],axis=1))
        over.append(d-.5*r['cw'])
    assert max(over)<.001
    sections={name:{k:n for k,n in v.items() if k.endswith('OverheadM')}
              for name,v in clearance.items() if name.startswith(prefix)and any(k.endswith('OverheadM')for k in v)}
    report={
      'views':controls,'plane':{'worldOrigin':origin.tolist(),'basis':basis.tolist(),'modelStations':np.c_[near,level].round(4).tolist(),
        'eye':eye.round(4).tolist(),'assumedEyeHeightM':2.75,'nearV':4.56,'resolution':[1400,860],'verticalFOV':80,
        'lengthM':round(float(near[-1,0]-near[0,0]),3),'widthM':round(float(width),3),
        'seamMaxM':round(float(seam.max()),5),'roofRiseM':round(float(level[-1]-level[0]),4)},
      'interiorPicks':len(inner),'medianAbsResidualStationAndHeightM':np.median(inner,axis=0).round(4).tolist(),
      'maxAbsResidualStationAndHeightM':np.max(inner,axis=0).round(4).tolist(),
      'entranceReturnAbsResidualM':tip,'measurements':data,
      'front20':{'pan':angle,'referencePx':[1091,541],'projectionPx':np.round([x20,y20],2).tolist()},
      'mapCamera':{'roadM':.10,'relativeEyeM':2.65,'worldEyeY':round(float(worldEye),5),
                   'interiorMedianSignedHeightGapM':round(float(np.median([r['mapHeightGapM'] for r in data if r['post']!=16])),4)},
      'minClearancesFromPlantTrianglesM':gaps,'crownLimitExcursionM':round(max(float(max(over)),0),4),
      'support':{'panels':len(panels),'returnBoxes':len(returns),'highestWallBaseM':float(bottoms.max()),
                 'highestReturnBaseM':float(baseCorners.max())},
      'onDrivewayClearanceM':sections,
      'limits':'The two controls are five seconds apart. Visible station estimates use one viewpoint with three rotations. End cover is cut back for OSM entry clearance. No claim of survey-grade accuracy. Garage interior below grade is omitted.'}
    atomic_write_text(root/'garden-screen.json',json.dumps(report,indent=2,ensure_ascii=False))
    print(report['plane'],report['medianAbsResidualStationAndHeightM'],report['maxAbsResidualStationAndHeightM'],tip,gaps)

if __name__=='__main__':check()
