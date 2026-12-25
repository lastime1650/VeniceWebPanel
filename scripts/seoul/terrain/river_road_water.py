# 올린 물 칸 (river_dry_water: 수면 = 땅 + 0.1) 가운데 길 판과 겹치는 칸은 올리지 않음 → 수면 = 땅 − 0.3 (물 판 숨김) (오케스트레이터 2026-12-15)
#  길 판 = HD 지상 차로 점 (sk≠1, 땅과 2 m 안) 둘레 5 m + 청크 OSM 도로 폭/2 + 2 m (보도) — 데이터로만. 물 판은 4 칸 쌍선형이라 1 칸 더 넓힘
#  python -I -X utf8 scripts/seoul/terrain/river_road_water.py <ground_dir> <landscape_before_raise> <landscape_raised> <out_dir>
import sys, os, json, gzip, struct, urllib.request, numpy as np, shapely
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import dec_tile, log, RWORK, ROOT, DATUM
G, L0, L1, O = sys.argv[1:5]
def land(d):
    T = {}
    for key in json.load(open(f'{d}/index.json')):
        b = gzip.decompress(open(f'{d}/{key}.bin', 'rb').read()); n = struct.unpack_from('<4sI', b)[1]
        for t in range(n):
            p = 8 + t * 120004; ti, tj = struct.unpack_from('<hh', b, p)
            T[(ti, tj)] = (key, np.frombuffer(b, '<i2', 40000, p + 4).reshape(200, 200).astype(np.int32), np.frombuffer(b, 'i1', 40000, p + 80004).reshape(200, 200))
    return T
A, B = land(L0), land(L1)
H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz')); gsel = H['sk'] != 1
HX, HZ, HY = H['x'][gsel].astype(float), H['z'][gsel].astype(float), H['h'][gsel].astype(float) - DATUM; del H
CC = os.path.join(RWORK, 'chunk-roads'); os.makedirs(CC, exist_ok=True)
def chunk_roads(cx, cz):
    f = os.path.join(CC, f'{cx}_{cz}.json')
    if os.path.exists(f): return json.load(open(f, encoding='utf8'))
    try: r = json.loads(urllib.request.urlopen(f'http://127.0.0.1:5173/api/seoul/chunk?cx={cx}&cz={cz}', timeout=30).read()).get('r', [])
    except Exception as e: log('chunk fetch fail', cx, cz, e); return None
    json.dump(r, open(f, 'w', encoding='utf8')); return r
raised = over = over1 = fails = 0; out = {}
for (ti, tj), (key, h1, d) in B.items():
    h0 = A[(ti, tj)][1]; up = h1 > h0
    if not up.any(): out[(ti, tj)] = h1; continue
    raised += int(up.sum())
    t = dec_tile(f'{G}/{ti}_{tj}.bin'); g = (t['base'] + t['v'] * t['q'])[:200, :200]
    x0, z0 = ti * 1000, tj * 1000
    R = np.zeros((200, 200), bool)
    m = (HX >= x0 - 10) & (HX < x0 + 1010) & (HZ >= z0 - 10) & (HZ < z0 + 1010)
    ii = np.round((HX[m] - x0) / 5).astype(int); jj = np.round((HZ[m] - z0) / 5).astype(int); ok = (ii >= 0) & (ii < 200) & (jj >= 0) & (jj < 200)
    ii, jj, hy = ii[ok], jj[ok], HY[m][ok]; at = np.abs(g[jj, ii] - hy) < 2.0; R[jj[at], ii[at]] = True
    R = ndimage.binary_dilation(R, iterations=1)
    jj, ii = np.nonzero(up); cs = {(int(np.floor((x0 + i * 5) / 200)), int(np.floor((z0 + j * 5) / 200))) for j, i in zip(jj, ii)}
    polys = []
    for cx, cz in cs:
        rr = chunk_roads(cx, cz)
        if rr is None: fails += 1; continue
        for q in rr:
            try: wd, co = float(q[1] or 6), q[2]
            except Exception: continue
            if len(co) >= 4: polys.append(shapely.LineString(np.asarray(co, float).reshape(-1, 2)).buffer(wd / 2 + 2.0, cap_style='flat'))
    if polys:
        U = shapely.union_all(polys); shapely.prepare(U)
        R[jj, ii] |= shapely.contains_xy(U, x0 + ii * 5.0, z0 + jj * 5.0)
    hit = up & R; over += int(hit.sum()); hit1 = up & ndimage.binary_dilation(R, iterations=1); over1 += int(hit1.sum())
    out[(ti, tj)] = np.where(hit1, np.minimum(h0, np.floor((g - 0.3) / 0.05).astype(np.int32)), h1)
log('raised', raised, 'on road plate', over, 'with 1-cell margin', over1, 'chunk fetch fails', fails)
os.makedirs(O, exist_ok=True); groups = {}
for (ti, tj), (key, h, d) in sorted(B.items(), key=lambda kv: kv[1][0]):
    groups.setdefault(key, []).append(struct.pack('<hh', ti, tj) + np.clip(out[(ti, tj)], -32767, 32767).astype('<i2').tobytes() + d.astype('i1').tobytes())
# 타일 순서는 원본 그대로
for key in groups:
    b = gzip.decompress(open(f'{L1}/{key}.bin', 'rb').read()); n = struct.unpack_from('<4sI', b)[1]; buf = bytearray()
    for t in range(n):
        p = 8 + t * 120004; ti, tj = struct.unpack_from('<hh', b, p); d = B[(ti, tj)][2]
        buf += struct.pack('<hh', ti, tj) + np.clip(out[(ti, tj)], -32767, 32767).astype('<i2').tobytes() + d.astype('i1').tobytes()
    open(f'{O}/{key}.bin', 'wb').write(gzip.compress(struct.pack('<4sI', b'SW03', n) + bytes(buf), compresslevel=6, mtime=0))
import shutil
for f in os.listdir(L1):
    if not os.path.exists(f'{O}/{f}'): shutil.copyfile(f'{L1}/{f}', f'{O}/{f}')
dc = os.path.join(RWORK, 'dry-channels.json'); j = json.load(open(dc, encoding='utf8')); j['roadNotRaised'] = over1; j['roadRule'] = 'HD 지상 점 둘레 5 m + OSM 도로 폭/2 + 2 m, 1 칸 여유 → 올리지 않음 (수면 = 땅 − 0.3)'
json.dump(j, open(dc, 'w', encoding='utf8'), ensure_ascii=False)
log('written', len(groups))
