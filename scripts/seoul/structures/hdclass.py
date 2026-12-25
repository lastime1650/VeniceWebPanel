# A3 구간 RoadType 의미 확인: 구간 꼭짓점 Z − datum − H
import pickle, collections, numpy as np, sys
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/structures')
from groundh import H, DATUM
els = pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb'))
a3 = [e for e in els if e['lay'] == 'A3']
res = collections.defaultdict(list)
out = []
for e in a3:
    P = np.vstack(e['parts'])
    r = P[:, 1] - DATUM - H(P[:, 0], P[:, 2])
    k = (e['attr'].get('Kind'), e['attr'].get('RoadType'))
    res[k].append(np.nanmedian(r))
    out.append(dict(id=e['id'], set=e['set'], k=k, r=float(np.nanmedian(r)), rmax=float(np.nanmax(r)), rmin=float(np.nanmin(r)),
                    c=P[:, [0, 2]].mean(0).tolist(), n=len(P), name=e['attr'].get('Remark', '')))
for k, v in sorted(res.items()):
    v = np.array(v); v = v[~np.isnan(v)]
    print(k, len(v), 'p10/50/90', np.round(np.percentile(v, [10, 50, 90]), 1) if len(v) else '-')
pickle.dump(out, open('C:/VeniceWeb/data/seoul/structures-work/a3.pkl', 'wb'))
