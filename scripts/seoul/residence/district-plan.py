"""Orthographic plans and wall bearings for the same camera stations as views.mjs.
No reference pixels are exported to the app. Uses local Seoul ortho cache only.
"""
from residence_sources import *
from spatial import local,K
import pyproj
from functools import lru_cache
trans=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def earth(p):
    e,n=trans.transform(127.115+p[:,0]/K,37.5025-p[:,1]/110574)
    return np.column_stack(((np.asarray(e)-90112)*2,(np.asarray(n)-1192896)*2))
def grid(x,z):
    e,n=trans.transform(127.115+x/K,37.5025-z/110574)
    return (e-90112)*2,(n-1192896)*2
meta=load(cache/'current.json')
@lru_cache(maxsize=25)
def tile(k):
    p=cache/meta['source']/(k+'.json')
    if not p.is_file():return None
    q=load(p)
    rows=[v for v in q['rows'] if v[1]==1]
    return q['origin'],rows
def homes(x,z,r):
    for i in range(math.floor((x-r-170)/1000),math.floor((x+r+170)/1000)+1):
        for j in range(math.floor((z-r-170)/1000),math.floor((z+r+170)/1000)+1):
            k=f'{i}_{j}'
            a=tile(k)
            if not a:continue
            origin,rows=a
            for row in rows:
                index,kind,year,fl,h,dong,title,base,bx,bz,pts=row
                if max(abs(bx-x),abs(bz-z))>r+145:continue
                q=np.asarray(pts).reshape(-1,2)*.05+origin
                if not len(q) or np.max(q[:,0])<x-r or np.min(q[:,0])>x+r or np.max(q[:,1])<z-r or np.min(q[:,1])>z+r:continue
                yield k,row,q
# Distinguish an unset tile from a privacy mask, sea, or forest. No texture
# or colour is obtained from the layer for use on walls or in planting.
@lru_cache(maxsize=600)
def ortho(key):
    p=Path('refs/satellite/rapid/13')/(key+'.png')
    if not p.is_file():return 0
    if p.stat().st_size<1024:return 1
    return 2
def plan(x,z,target=None,headings=None,r=119):
    u,v=x,z
    if target:
        u=.625*x+.375*target[0];v=.625*z+.375*target[1]
    E,N=grid(u,v)
    left,top=round(E)-256,round(N)+256
    def tr(q):
        a=earth(q)
        a[:,0]-=left;a[:,1]=top-a[:,1]
        return a.round(2).reshape(-1).tolist()
    def xy(px,pz):
        e,n=grid(px,pz);return [round(e-left,2),round(top-n,2)]
    tiles=[];missing=0;flat=0
    for i in range(left//256,(left+511)//256+1):
        for j in range((top-512)//256,(top-1)//256+1):
            tile=f'{i}_{j}';stat=ortho(tile)
            if not stat:missing+=1;continue
            if stat==1:flat+=1
            tiles.append([tile,i*256-left,top-256*(j+1)])
    outlines=[]
    for k,row,q in homes(u,v,r+12):
        index,kind,year,fl,h,dong,title,base,bx,bz,pts=row
        shape=tr(q)
        if len(shape)<6:continue
        a=sh.Polygon(q).representative_point()
        outlines.append(dict(key=k,row=index,first=q[0].round(2).tolist(),pts=shape,centre=xy(a.x,a.y),
          dong=dong,site=title,year=year,floors=fl,base=base,height=h))
    rays=[]
    for angle in headings or []:
        az=math.radians(angle);rays.append([angle,*xy(x+math.sin(az)*68,z-math.cos(az)*68)])
    return dict(camera=xy(x,z),arrow=xy(x,z-25),target=xy(*target)if target else None,local=[round(x,2),round(z,2)],
        tiles=tiles,missing=missing,flat=flat,buildings=outlines,rays=rays)
def main():
    photos=Path('refs/roadview/residence')
    plans={p['n']:p for f in sorted(photos.glob('plan*.json')) for p in load(f).get('points',[]) if 'n' in p}
    shots=load(photos/'captures.json')
    output={}
    for s in shots.values():
        for n in s['points']:
            p=plans.get(n,{})
            x,z=local(s['lon'],s['lat'])
            target=p.get('target')
            a=plan(x,z,(target['x'],target['z']) if target else None,[q['pan']for q in s['shots']])
            a.update(gu=p.get('gu'),site=p.get('site'),date=s['photodate'][:10])
            if target:
                b=next((q for q in a['buildings']if q['key']==target['key']and q['row']==target['index']),None)
                a['match']=[target['key'],target['index']]
                assert b is not None,(n,target['key'],target['index'])
            output['p%03d'%n]=a
    for id,r in load(root/'doors-targets.json').items():
        a=plan(*r['eye'],r['target'])
        a.update(gu=r['gu'],site=r['site'],match=[r['key'],r['index']])
        output[id]=a
    for name,fn in [('sky','complexes'),('close','detail'),('path','journey')]:
        file=root/(fn+'-views.json')
        if file.is_file():
            for r in load(file):
                a=plan(r['x'],r['z']);a.update(gu=r['gu'],site=r['name'])
                output[r['id']]=a
    result=dict(source=meta['source'],plans=output)
    print('stations',len(output),'missing tiles',sum(o['missing']for o in output.values()),'solid',sum(o['flat']for o in output.values()),'unique tiles',len(set(t[0]for o in output.values()for t in o['tiles'])))
    save(root/'district-plans.json',result)
    atomic_write_text(str(root/'district-plans.js'),'window.SECTIONS='+json.dumps(output,ensure_ascii=False,separators=(',',':'))+';')
if __name__=='__main__':main()
