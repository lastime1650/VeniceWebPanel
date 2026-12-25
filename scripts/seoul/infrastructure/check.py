"""Check published bases against each other, the original HD road level and nearby objects."""
from spatial import *
from scipy.spatial import cKDTree
infrastructure=read('public/seoul-infrastructure/index.json')
factories=infrastructure['fixtures'];entries=infrastructure['exits']
def rect(o):
    p=np.array([o['x'],o['z']]);f=unit(o['a']);u=unit(o['a']+math.pi/2)
    if 'kind' in o:
        return Polygon([p+i*f*o['length']/2+j*u*o['width']/2 for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]])
    L,W=o['length'] or .3,o['w'] or .35
    return Polygon([p+i*f+j*u*W/2 for i,j in [(0,-1),(L,-1),(L,1),(0,1)]])
things=entries+factories
shapes=[rect(o) for o in things];index=STRtree(shapes);hits=[];obstructions=[];roadHits=[];decks=set()
for n,p in enumerate(shapes):
    for j in index.query(p,predicate='intersects'):
        if n<j:hits.append([things[n]['id'],things[j]['id'],round(p.intersection(shapes[j]).area,4)])
for n in sorted(range(len(things)),key=lambda k:(things[k]['x']//1000,things[k]['z']//1000)):
    o=things[n];p=Point(o['x'],o['z'])
    for k in near_files(o['x'],o['z'],13):
        t=objects(k)
        if len(t.query(p,predicate='dwithin',distance=.25)):
            obstructions.append(o['id'])
        tr,classes=terrain(k)
        for j in tr.query(shapes[n],predicate='intersects'):
            if classes[j] not in (0,1) or shapes[n].intersection(tr.geometries[j]).area<.01:continue
            if classes[j]==1:decks.add(o['id'])
            else:roadHits.append(o['id'])
print('intersections',len(hits),hits[:6], 'centres',len(obstructions),obstructions[:5],'roads',len(roadHits),roadHits[:5])
posts=[np.array([o['x'],o['z']])+.14*unit(o['a'])+(o['w']/2-.17 if o['w'] else 0)*unit(o['a']+math.pi/2) for o in entries]
pairs=cKDTree(posts).query_pairs(1.12)
source={i:(x,z) for i,x,z,_ in read(dest/'inventory.json')['exit']}
shifts=[math.dist([o['x'],o['z']],source[o['id']]) for o in entries]
print('offsets',np.quantile(shifts,[0,.5,.75,.95,1]),sum(d<.01 for d in shifts),sum(d>5 for d in shifts))
stats={'checked':len(things),'pairs':hits,'nearby':obstructions,'roads':roadHits,'original':sum(d<.01 for d in shifts),'deckOverlaps':sorted(decks),'maxOffset':round(max(shifts),2),'medianOffset':round(float(np.median(shifts)),2),'closePairs':sorted(pairs),'adjustedOver5m':sum(d>5 for d in shifts)}
write(dest/'placement.json',stats)
assert not pairs and not hits and not obstructions and not roadHits
