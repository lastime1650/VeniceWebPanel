"""Orthophoto comparison plans for the 99 sparse city cells. No photo copies."""
from plans import *
if __name__=='__main__':
    areas={}
    ids=set()
    for cell in load(out/'footprints.json')['samples']:
        if not cell['sparse']:continue
        i,j=cell['i'],cell['j']
        x,z=200*i+100,200*j+100
        p=plan(x,z)
        a,b=map(round,grid(x,z))
        p['frame']=[]
        for dx,dz in [(-100,-100),(100,-100),(100,100),(-100,100)]:
            e,n=grid(x+dx,z+dz)
            p['frame'].append([round(384+e-a,2),round(384+b-n,2)])
        areas[f'{i},{j}']=p
        ids.update(t[0] for t in p['tiles'])
    assert len(areas)==99
    save(out/'sparse-plans.json',areas)
    print(len(areas),len(ids),'tiles',sum(len(p['tiles']) for p in areas.values()),'tile uses',
          sum(1 for p in areas.values() if not p['tiles']),'without cache')
