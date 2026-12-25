# 두 수위 판의 바뀐 물 마디 목록 (terrain-core 블록 다시 풀기용): 타일, 마디 (j, i), 옛·새 수위 (EL). |Δ| > 0.05 또는 물 ↔ 물 아님.
#  python -I -X utf8 scripts/seoul/terrain/river_level_diff.py <old.npz> <new.npz> <out.json>
import sys, json, hashlib
import numpy as np
op, np_, out = sys.argv[1:4]; O = np.load(op); N = np.load(np_); D = 29.24
def md5(p): return hashlib.md5(open(p, 'rb').read()).hexdigest()
keys = sorted(set(k for k in list(O.files) + list(N.files) if '_' in k and not k.startswith(('cls', 'gov', 'meta', 'narrow'))))
tiles = {}; tot = 0; mx = 0.0
for k in keys:
    a = O[k].astype(float) if k in O.files else np.full((201, 201), np.nan); b = N[k].astype(float) if k in N.files else np.full((201, 201), np.nan)
    ch = (np.isfinite(a) != np.isfinite(b)) | (np.isfinite(a) & np.isfinite(b) & (np.abs(a - b) > 0.05))
    if not ch.any(): continue
    j, i = np.nonzero(ch); tot += len(j)
    d_ = np.abs(a[j, i] - b[j, i]); d_ = d_[np.isfinite(d_)]; mx = max(mx, float(d_.max()) if len(d_) else 0)
    tiles[k] = dict(n=int(len(j)), j=j.tolist(), i=i.tolist(), oldEL=[None if not np.isfinite(v) else round(v + D, 2) for v in a[j, i]], newEL=[None if not np.isfinite(v) else round(v + D, 2) for v in b[j, i]])
json.dump(dict(old=op, oldMd5=md5(op), new=np_, newMd5=md5(np_), nodes=tot, tiles=len(tiles), maxAbsChange=round(mx, 2), byTile=tiles), open(out, 'w'), separators=(',', ':'))
print(json.dumps(dict(nodes=tot, tiles=len(tiles), maxAbsChange=round(mx, 2), newMd5=md5(np_))))
