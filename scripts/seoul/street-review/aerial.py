"""Original image URLs stay local to refs. Coordinates use the 50 cm EPSG:5179 grid."""
import sys
sys.path.insert(0,'scripts/seoul/city-review')
from plans import plan,grid
from stock import Path,np,load,save
root=Path('refs/street-review')
sets=[load(root/('bld-'+s+'.json')) for s in ['corrections','estates','taebong','retired']]
result={}
for sid in ['naruteo','seocho','taebong','maple','lagrande','foreon','eco']:
    poses=load(root/(sid+'.json'))
    p=poses[-1] if sid in ['maple','lagrande','foreon','eco'] else poses[0]
    x,z=p[1],p[3]
    here=plan(x,z)
    E,N=map(round,grid(x,z))
    def shapes(key):
        polys=[]
        for dataset in sets:
            for row in dataset.get(key,[]):
                pts=np.array(row['pts']).reshape(-1,2)
                if np.min(np.linalg.norm(pts-[x,z],axis=1))>320:continue
                e,n=grid(*pts.T)
                q=np.round(np.c_[384+e-E,384+N-n],1)
                if np.any(q.min(0)>768) or np.any(q.max(0)<0):continue
                label='' if row.get('inferredDong') else str(row.get('dong',''))
                polys.append([q.flatten().tolist(),label,row.get('floors',0)])
        return polys
    result[sid]=dict(center=[x,z],tiles=here['tiles'],old=[b[0] for b in here['buildings']],
        removed=shapes('removed'),added=shapes('buildings'),street=here['street'],chm=here['chm'])
    print(sid,{k:len(v) for k,v in result[sid].items()})
save(root/'aerial.json',result)
