"""Fit the visible perimeter only. Camera bearings are evidence and not a mesh."""
from residence_sources import *
from spatial import local
records={n:rec for rec in load('refs/roadview/residence/captures.json').values()for n in rec['points']}
# Horizontals measured on 1000x614 (101 on 1100x676) without cropping.
# East booth corner is set back from the main columns, so fit separately.
observations=[
    (100,'000',1000,[200,363,553,668,726,836],[192,211,244,266,None,281],[None,380,385,386,382,381]),
    (101,'329',1100,[None,132,340,539,736,1027],[None,228,226,225,None,223],[None,399,410,421,429,443]),
    (16,'284',1000,[364,421,478,572,699,None],[272,259,243,222,None,None],[334,342,355,363,375,None])]
def camera(n,angle,width):
    r=records[n]
    s=next(z for z in r['shots'] if angle==z['file'][4:-4])
    assert abs(s['tilt'])<1
    fov=math.radians(s['fov'])
    p=math.radians(s['pan'])
    h=round(width*860/1400)
    focal=.5*h/math.tan(fov*.5)
    return np.array(local(r['lon'],r['lat'])),np.array([math.sin(p),-math.cos(p)]),np.array([math.cos(p),math.sin(p)]),focal,h
def fit():
    locations=[]
    for i in range(6):
        A=[];b=[];views=[]
        for n,angle,w,x,high,low in observations:
            if x[i] is None:continue
            eye,d,right,f,h=camera(n,angle,w)
            u=x[i]-.5*w
            axis=right*f-d*u
            axis/=np.linalg.norm(axis)
            A.append(axis);b.append(eye@axis)
            views.append((n,eye,d,right,f,h,u,high[i],low[i]))
        p=np.linalg.lstsq(A,b,rcond=None)[0]
        rays=[]
        for n,eye,d,right,f,h,u,high,low in views:
            D=(p-eye)@d
            pix=round(float((p-eye)@right*f/D-u),2)
            y1=round(2.65+(h*.5-high)*D/f,2) if high else None
            y0=round(2.65+(h*.5-low)*D/f,2) if low else None
            rays.append([n,pix,y1,y0])
        locations.append(dict(point=p.round(3).tolist(),rays=rays))
    return locations
if __name__=='__main__':
    out=fit()
    print(*out,sep='\n')
    save(root/'gate-fit.json',dict(points=out,observations=observations))
