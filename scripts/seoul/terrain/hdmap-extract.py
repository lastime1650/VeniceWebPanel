# 정밀도로지도(정표고) A2_LINK 꼭짓점 Z 를 지도 좌표로 모은다 → data/seoul/ground/work/hdmap_pts.npz (검증용, 작은 파일)
import sys, glob, os, re, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from shp import read_dbf, read_shp
from pyproj import Transformer
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
roots = ['data/seoul/src/ngii/hdmap/x'] + sys.argv[1:]   # 추가 인자: zip 에서 A2/A3/C3 만 풀어 둔 폴더
gus, X, Z, H, G, LT, SK, LID, C3 = [], [], [], [], [], [], [], [], []
seen = set()
for sd in sorted(sum((glob.glob(f'{r}/*/*/HDMap_UTMK_정표고') for r in roots), [])):
    setname = sd.replace('\\', '/').split('/')[-3]
    gu = setname.split('_', 1)[1] if setname.startswith('서울특별시_') else '(' + setname + ')'
    if gu not in gus: gus.append(gu)
    gi = gus.index(gu)
    try:
        _, a3 = read_dbf(f'{sd}/A3_DRIVEWAYSECTION.dbf'); kind = {r['ID']: int(r['Kind'] or 0) for r in a3}
    except FileNotFoundError: kind = {}
    if not os.path.exists(f'{sd}/A2_LINK.dbf'): continue
    _, rows = read_dbf(f'{sd}/A2_LINK.dbf'); _, recs = read_shp(f'{sd}/A2_LINK.shp')
    c3 = []
    try:
        _, c3r = read_dbf(f'{sd}/C3_VEHICLEPROTECTIONSAFETY.dbf'); _, c3g = read_shp(f'{sd}/C3_VEHICLEPROTECTIONSAFETY.shp')
        for r, g in zip(c3r, c3g):
            if g is None: continue
            p = np.concatenate([q for q, _ in g]); c3.append((int(r['Type'] or 0), p))
    except FileNotFoundError: pass
    for r, g in zip(rows, recs):
        if g is None or r['ID'] in seen: continue
        seen.add(r['ID'])
        if any(z is None for _, z in g): continue
        p = np.c_[np.concatenate([q for q, _ in g]), np.concatenate([z for _, z in g])]
        X.append(p[:, 0]); Z.append(p[:, 1]); H.append(p[:, 2])
        n = len(p); G.append(np.full(n, gi, np.int16)); LT.append(np.full(n, int(r['LinkType'] or 0), np.int16))
        SK.append(np.full(n, kind.get(r['SectionID'], -1), np.int16)); LID.append(np.full(n, len(LID), np.int32))
    for t, p in c3: C3.append(np.c_[p, np.full(len(p), t)])
x = np.concatenate(X); y = np.concatenate(Z)
lon, lat = tr.transform(x, y); mx = (np.asarray(lon) - ORIGIN[1]) * KX; mz = -(np.asarray(lat) - ORIGIN[0]) * KZ
c3 = np.concatenate(C3); lon, lat = tr.transform(c3[:, 0], c3[:, 1])
c3m = np.c_[(np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ, c3[:, 2]]
np.savez_compressed('data/seoul/ground/work/hdmap_pts.npz', x=mx.astype(np.float32), z=mz.astype(np.float32), h=np.concatenate(H).astype(np.float32),
    gu=np.concatenate(G), lt=np.concatenate(LT), sk=np.concatenate(SK), lid=np.concatenate(LID), c3=c3m.astype(np.float32), gus=np.array(gus))
print(len(x), 'vertices', len(seen), 'links', len(c3m), 'c3 vertices', len(gus), 'sets')
