"""Count rendered high-rise industrial candidates, retaining recorded use."""
from stock import *
import math
def main():
    rows=[]
    for k in keys():
        t=Tile(k)
        if not t.n:continue
        f=np.maximum(t.fl,1)
        c=(t.kind==9)&(t.fl>=5)&(t.tall>=18)&(t.base<.5)&((t.tall-1)/f>=2.5)&((t.tall-1)/f<=5.5)
        rows.extend(t.center[c].tolist())
    group={}
    for f in out.glob('*.json'):
        v=load(f)
        if type(v)!=list or not v or type(v[0])!=list or len(v[0])!=7:continue
        x,z=v[0][4],v[0][6]
        a,b=math.floor(x/200),math.floor(z/200)
        n=sum(abs(math.floor(u/200)-a)<=2 and abs(math.floor(w/200)-b)<=2 for u,w in rows)
        if n:group[f.stem]=n
    report=dict(records=len(rows),sites=group)
    save(out/'industry.json',report)
    print(report)
if __name__=='__main__':main()
