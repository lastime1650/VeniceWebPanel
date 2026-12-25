"""Map control lines for border gardens and entrances. Report distances along
the normal to each street, without treating vertical photography as a survey.
"""
from residence_sources import *
from spatial import terrain,near_files,local
from functools import lru_cache
import sys
poses={n:local(m['lon'],m['lat']) for m in load('refs/roadview/residence/captures.json').values() for n in m['points']}
def axis(x,z,ax,az):
    vec=np.array([ax,az])/math.hypot(ax,az)
    return np.array([x,z]),vec,np.array([-vec[1],vec[0]])
axes={
    13:axis(*poses[13],-20.62,-57.82),
    14:axis(*poses[14],87.05,-32.7),
    23:axis(*poses[23],.91,.41),
    16:axis(-11152.068,1369.263,.917,-.399),
    24:axis(2242.10275,-2263.41661,.30235743,-.95319462),
    35:axis(-6723.04,-8249.2,.35,-7.50),
    95:axis(*poses[95],.993,.121),
    96:axis(*poses[96],-.991,-.127),
    97:axis(*poses[97],89.81,-3.12),
    98:axis(*poses[98],11.64,-70.4)
}
def contacts(segments,index):
    return sorted((round(float(u[:,0].min()),2),round(float(u[:,0].max()),2),s)for s,seg in segments for line in sh.get_parts(seg)if len(u:=sh.get_coordinates(line)) and line.geom_type=='LineString')
def probe(n,lo,hi,w=44,step=10):
    origin,along,outward=axes[n]
    def to(point):return np.round(np.column_stack(((point-origin)@along,(point-origin)@outward)),4)
    radius=max(abs(lo),abs(hi))+w+60
    bx,bz=origin
    area=sh.box(bx-radius,bz-radius,bx+radius,bz+radius)
    def transform(g):return sh.transform(g,to)
    blocks=[]
    for k in near_files(*origin,radius+80):
        tree,cls=terrain(k)
        for i in tree.query(area):
            if cls[i]==1:continue
            p=transform(tree.geometries[i])
            if not p.is_valid:p=p.buffer(0)
            blocks.append((('r'if cls[i]==0 else 'w')+str(i),p))
    if str(n) in load(root/'approach-rings.json'):
        for t,rows in load(root/'approach-rings.json')[str(n)].items():
            for segments in rows:
                rings=[np.array(p).reshape(-1,2)for p in segments]
                blocks.append((t[0]+'+',transform(sh.Polygon(rings[0],rings[1:]))))
    meta=load(cache/'current.json')
    for k in near_files(*origin,radius+170):
        if k not in meta['keys']:continue
        tile=load(cache/meta['source']/(k+'.json'))
        for i,site,dong,kind,fl,pts in tile['corrected']:
            if len(pts[0])<6:continue
            p=sh.Polygon(to(np.array(pts[0]).reshape(-1,2)*.05+tile['origin']))
            if p.intersects(sh.box(lo,-w,hi,w)):blocks.append(('b'+str(dong),p.buffer(0)))
    print(n,origin.round(5),along.round(7))
    for u in range(lo,hi+1,step):
        l=sh.LineString([(u,-w),(u,w)])
        s=[]
        for tag,b in blocks:
            if not b.intersects(l):continue
            for part in sh.get_parts(l.intersection(b)):
                r=sh.get_coordinates(part)
                if len(r)>1:s.append((round(float(r[0,1]),2),round(float(r[-1,1]),2),tag))
        print('%d'%u,' '.join(f'{tag}[{a},{b}]'for a,b,tag in sorted(s)))
if __name__=='__main__':probe(*map(int,sys.argv[1:]))
