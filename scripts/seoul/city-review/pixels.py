"""Detect black one-pixel contours over much brighter neighbours, including the sky.
Read the rendered files only. A dark entrance by itself is not a defect.
"""
import sys,cv2
from stock import *
def measure(tag):
    samples=[]
    for p in sorted((out/tag).glob('*.jpg')):
        lum=cv2.imread(str(p),0)
        assert lum is not None
        # Maximum across four opposing directions. A silhouette has only one
        # bright neighbour, while an invalid narrow stripe often has two.
        sides=np.maximum.reduce([np.minimum(np.roll(lum,(a,b),(0,1)),np.roll(lum,(-a,-b),(0,1))) for a,b in [(0,3),(3,0),(2,2),(2,-2)]])
        drops=(lum<13)&(sides>64)
        drops[:4,:]=False;drops[-18:,:]=False;drops[:,:4]=False;drops[:,-4:]=False
        samples.append(dict(key=p.stem,blackStreaks=int(drops.sum()),dark=int((lum<13).sum()),std=round(lum.std(),1),width=lum.shape[1],height=lum.shape[0]))
    return {s['key']:s for s in samples}
if __name__=='__main__':
    prior=measure('baseline')
    for tag in sys.argv[1:]:
        rows=measure(tag)
        suspect=[k for k,v in rows.items() if v['std']<5 or v['blackStreaks']>max(1450,prior[k]['blackStreaks']*2)]
        print(tag,len(rows),sorted(((s['blackStreaks'],k) for k,s in rows.items()),reverse=True)[:4],'inspect',suspect)
        save(out/tag/'pixels.json',dict(flagged=suspect,views=rows))
        if suspect:sys.exit(1)
