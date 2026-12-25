"""Separate adjacent number posts sharing a public underground node at a narrow entrance."""
from spatial import *
from scipy.spatial import cKDTree

def separate(rows):
    def centre(o):
        u=o['w']/2-.17 if o['w'] else 0
        return np.array([o['x'],o['z']])+.14*unit(o['a'])+u*unit(o['a']+math.pi/2)
    posts=[centre(o) for o in rows]
    for i,j in sorted(cKDTree(posts).query_pairs(1.12)):
        options=[]
        for k,h in [(i,j),(j,i)]:
            o=rows[k]
            if o['w']:continue
            p=np.array([o['x'],o['z']]);source=np.array(o['source'])
            road,_,walk,blockers=site(*p)
            for angle in np.linspace(0,2*math.pi,32,endpoint=False):
                for radius in (1,1.25,1.5,1.8,2.1,2.4):
                    d=unit(angle)*radius
                    pt=Point(p+d)
                    if np.linalg.norm(posts[k]+d-posts[h])<1.2 or np.linalg.norm(source-p-d)>12:continue
                    if not walk.covers(pt) or road.distance(pt)<.54 or len(blockers.query(pt,predicate='dwithin',distance=.54)):continue
                    options.append((np.linalg.norm(source-p-d)+.28*radius,k,d))
        if not options:raise ValueError('No clear pavement for '+rows[i]['station'])
        _,k,d=min(options,key=lambda v:v[0])
        o=rows[k];o['x']=round(o['x']+d[0],2);o['z']=round(o['z']+d[1],2)
        posts[k]=centre(o)
    assert not cKDTree(posts).query_pairs(1.12)
if __name__=='__main__':
    data=read(dest/'stations.json')
    separate(data['exits'])
    write(dest/'stations.json',data)
