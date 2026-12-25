"""Inspect every published surface boundary and SBLD owner for all tiles."""
from stock import *
import gzip,hashlib
def main():
    dest=Path('public/seoul-cover')
    index=load(dest/'index.json')['tiles']
    edges={}
    total=joint=unequal=atmosphere=maximum=0
    nonzero=0
    for k,digest in index.items():
        i,j=map(int,k.split('_'))
        payload=(dest/(k+'.bin')).read_bytes()
        assert hashlib.sha256(payload).hexdigest()[:12]==digest
        s=gzip.decompress(payload)
        assert struct.unpack_from('<4siiHH',s)==(b'SVG1',1000*i,1000*j,401,4)
        field=np.frombuffer(s,dtype='u1',offset=16).reshape(401,401,4)
        edges[i,j]=[edge.copy() for edge in (field[:,0,:],field[:,-1,:],field[0,:,:],field[-1,:,:])]
        nonzero+=int(np.count_nonzero(field[:,:,0]))
    samples=[]
    for (i,j),e in edges.items():
        for k,axis,other in [((i+1,j),1,0),((i,j+1),3,2)]:
            if k not in edges:continue
            delta=np.abs(e[axis].astype('i')-edges[k][other])
            total+=len(delta);joint+=1
            unequal+=int(np.any(delta[:,:3]>0,axis=1).sum())
            atmosphere+=int((delta[:,3]>0).sum())
            if np.max(delta)>0:samples.append([i,j,axis,int(np.max(delta))])
            maximum=max(maximum,int(np.max(delta)))
    count=clamp=dup=invalid=0
    for k in keys():
        t=Tile(k)
        if not t.n:continue
        count+=t.n
        center=t.center.astype('f')
        i,j=map(int,k.split('_'))
        O=np.array([1000*i,1000*j])
        hit=np.where(np.any((center<O)|(center>=O+1000),axis=1))[0]
        clamp+=len(hit)
        ids={(t.h[p],t.base[p],t.name[p],t.kind[p],t.outer(p).tobytes()) for p in hit}
        dup+=len(hit)-len(ids)
        invalid+=np.count_nonzero(np.any(t.cell//5!=[i,j],axis=1))
    a=load(out/'cells.json')
    missing=set(f'{i//5}_{j//5}' for i,j,*_ in a['rows'])-set(index)
    result=dict(surfaceTiles=len(index),missing=sorted(missing),adjacent=joint,vertices=total,
        finishMismatch=unequal,occlusionMismatch=atmosphere,maxDifference=maximum,
        boundaries=samples,buildingRecords=count,ownersClipped=clamp,duplicatesSkipped=dup,ownerMismatch=int(invalid))
    save(out/'joins.json',result)
    print({k:v for k,v in result.items() if k!='boundaries'})
    assert not invalid and not missing and not unequal and not atmosphere
if __name__=='__main__':main()
