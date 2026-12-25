"""Read-only checks on the Edge captures. No reference photographs are modified."""
import sys,cv2,json
import numpy as np
from pathlib import Path
sys.path.insert(0,'scripts/seoul/city-review')
import pixels
from stock import save,load
pixels.out=out=Path('refs/street-review')
cv2.setNumThreads(1)
base=pixels.measure('baseline')
assert len(base)==48
for tag in sys.argv[1:]:
    d=pixels.measure(tag)
    assert d.keys()==base.keys()
    bad=[k for k,v in d.items() if v['std']<5 or v['blackStreaks']>max(1450,base[k]['blackStreaks']*2)]
    save(out/tag/'pixels.json',dict(flagged=bad,views=d))
    print(tag,len(d),'flagged',bad)
    if bad:raise SystemExit(1)
    if tag!='dist':continue
    metrics=[]
    for key in sorted(base):
        a,b,c=[cv2.imread(str(out/t/(key+'.jpg')))[:-18] for t in ('baseline','final','dist')]
        assert a.shape==b.shape==c.shape
        metrics.append(dict(key=key,devDistMean=round(float(cv2.absdiff(b,c).mean()),3),
            beforeAfterMean=round(float(cv2.absdiff(a,c).mean()),3)))
    metrics.sort(key=lambda v:-v['devDistMean'])
    median=round(float(np.median([r['devDistMean'] for r in metrics])),3)
    save(out/'image-delta.json',dict(samples=len(metrics),median=median,views=metrics))
    print('median',median,'highest',metrics[:3])
