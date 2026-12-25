# terrain-river 최종 굽기 (계약 출력, PLAN §4): base (terrain-core) + 물 바닥 + 한강 v5 단면 창 → river 단계 폴더 + corridor.json
#  python -I -X utf8 scripts/seoul/terrain/river_final.py <base_dir> <out_dir> <water_level.npz> 다리1,다리2,... [앞 판 landscape 폴더]
#  - 물 마디 (수위 npz 값 있음): base 는 물 칸 = 수면 (dtm2 r7+), 그러면 물 면과 땅 그물이 같은 높이 → 바닥 = 수위 − 깊이 (inferred 규칙, 아래)
#      한쪽 폭 (물가까지 거리 최댓값, 반경 100 m) ≥ 100 m (한강 본류급): 물가 0.5 m → 20 m 안쪽부터 4 m
#      ≥ 17.5 m (폭 35 m 넘는 지천·호수): 0.5 → 15 m 부터 2.5 m · 그 밖 지천: 0.3 → 5 m 부터 1.0 m
#  - 한강 v5 단면 창 (sect-<다리>.npz, 공학 단면): 창 안 물 = 단면 바닥, 마른 회랑 C = 단면 땅 (절대값). 창 가장자리 250 m 선형 섞음.
#      마른 회랑은 도로 둘레 (HD 지상 점 12 m, 청크 OSM 도로 폭/2 + 2 m) 와 회랑 경계 10 m 에서 base 로 섞음 (river_compose 와 같은 규칙)
#  - 바뀐 마디 밖은 base 값 그대로 (타일이 안 바뀌면 base 파일 그대로 복사). corridor.json = 바뀐 마디 (행 구간 상자, ±2.5 m)
import sys, os, json, shutil, hashlib, time
import numpy as np
from scipy import ndimage
import shapely
from shapely.geometry import box
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
base, out, wlp, names = sys.argv[1], sys.argv[2], sys.argv[3], [s for s in sys.argv[4].split(',') if s]
EDGE, ROAD_KEEP, ROAD_BLEND = 250.0, 12.0, 10.0
idx = json.load(open(f'{base}/index.json', encoding='utf8'))
WL = np.load(wlp); wkeys = {k for k in WL.files if '_' in k and WL[k].shape == (201, 201)}
os.makedirs(out, exist_ok=True)

def tile_y(k):
    t = dec_tile(f'{base}/{k}.bin'); return (t['base'] + t['v'] * t['q']).astype(np.float64)
def wl(k):
    return WL[k].astype(np.float64) if k in wkeys else np.full((201, 201), np.nan)

# 1) 물 바닥 규칙 (타일마다 3×3 이웃 붙여 거리 계산)
new = {}
for k in sorted(wkeys):
    if k not in idx['tiles']: continue
    tx, tz = map(int, k.split('_'))
    M = np.zeros((603, 603), bool); Lc = wl(k)
    for dz in (-1, 0, 1):
        for dx in (-1, 0, 1):
            kk = f'{tx + dx}_{tz + dz}'
            if kk in wkeys: M[(dz + 1) * 201:(dz + 2) * 201, (dx + 1) * 201:(dx + 2) * 201] = np.isfinite(WL[kk])
    D = ndimage.distance_transform_edt(M) * 5.0 - 2.5          # 물가 마디 ≈ 0 (마디 가운데 기준)
    HW = ndimage.maximum_filter(D, size=41)                      # 반경 100 m 안 최대 = 한쪽 폭
    d = np.maximum(D[201:402, 201:402], 0); hw = HW[201:402, 201:402]
    big, mid = hw >= 100, (hw >= 17.5) & (hw < 100)
    dep = np.where(big, 0.5 + 3.5 * np.clip(d / 20, 0, 1), np.where(mid, 0.5 + 2.0 * np.clip(d / 15, 0, 1), 0.3 + 0.7 * np.clip(d / 5, 0, 1)))
    m = np.isfinite(Lc)
    g = tile_y(k); bed = np.where(m, np.minimum(g, Lc - dep), g)
    new[k] = bed
log('water-bed tiles', len(new))

# 1b) 수위 v4 밖 물 칸 (landscape 굽기의 물 칸: 서울 밖 한강·NGII 좁은 물길 등) — 수면은 landscape 가 물가 땅에서 정함 (그대로),
#     바닥만 같은 깊이 규칙으로 (수면과 땅이 같은 높이면 물 판·땅 판 겹침). 5번째 인자 = 앞 판 landscape 폴더
LDIR = sys.argv[5] if len(sys.argv) > 5 else None
if LDIR:
    import gzip, struct
    LT = {}
    for key in json.load(open(f'{LDIR}/index.json')):
        bb = gzip.decompress(open(f'{LDIR}/{key}.bin', 'rb').read()); nn = struct.unpack_from('<4sI', bb)[1]
        for t in range(nn):
            p = 8 + t * 120004; ti, tj = struct.unpack_from('<hh', bb, p)
            LT[(ti, tj)] = (np.frombuffer(bb, '<i2', 40000, p + 4).reshape(200, 200) * 0.05, np.frombuffer(bb, 'i1', 40000, p + 80004).reshape(200, 200) / 2.0)
    def lfull(ti, tj):
        """201×201 마디 (끝 행·열은 이웃 타일 0 행·열) → 수면, 물가까지 거리 (m, 물 안 > 0)"""
        hv = np.full((201, 201), np.nan); dv = np.full((201, 201), -99.0)
        for dj, di in ((0, 0), (0, 1), (1, 0), (1, 1)):
            e = LT.get((ti + di, tj + dj))
            if e is None: continue
            h_, d_ = e; sj = slice(0, 200) if dj == 0 else slice(200, 201); si = slice(0, 200) if di == 0 else slice(200, 201)
            hv[sj, si] = h_[:200 if dj == 0 else 1, :200 if di == 0 else 1]; dv[sj, si] = d_[:200 if dj == 0 else 1, :200 if di == 0 else 1] * 5.0
        return hv, dv
    nb = 0
    for (ti, tj) in list(LT):
        k = f'{ti}_{tj}'
        if k not in idx['tiles']: continue
        hv, dv = lfull(ti, tj); Lc = wl(k); m = (dv > 0) & np.isfinite(hv) & ~np.isfinite(Lc)
        if not m.any(): continue
        d = np.maximum(dv - 2.5, 0); hw = ndimage.maximum_filter(np.where(dv > 0, dv, 0), size=41)
        dep = np.where(hw >= 100, 0.5 + 3.5 * np.clip(d / 20, 0, 1), np.where(hw >= 17.5, 0.5 + 2.0 * np.clip(d / 15, 0, 1), 0.3 + 0.7 * np.clip(d / 5, 0, 1)))
        cur = new.get(k); cur = tile_y(k) if cur is None else cur
        new[k] = np.where(m, np.minimum(cur, hv - dep), cur); nb += int(m.sum())
    log('non-v4 water nodes (landscape)', nb)

# 2) 한강 v5 단면 창 (절대값)
H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
HX, HZ, HY = H['x'].astype(float), H['z'].astype(float), H['h'].astype(float) - DATUM; del H
import importlib.util
spec = importlib.util.spec_from_file_location('rc', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'river_compose.py'))
CC = os.path.join(RWORK, 'chunk-roads')
def chunk_roads(cx, cz):
    f = os.path.join(CC, f'{cx}_{cz}.json')
    if os.path.exists(f): return json.load(open(f, encoding='utf8'))
    import urllib.request
    try: r = json.loads(urllib.request.urlopen(f'http://127.0.0.1:5173/api/seoul/chunk?cx={cx}&cz={cz}', timeout=30).read()).get('r', [])
    except Exception as e: log('chunk fetch fail', cx, cz, e); return []
    json.dump(r, open(f, 'w', encoding='utf8')); return r
acc = {}
for nm in names:
    d = np.load(os.path.join(RWORK, f'sect-{nm}.npz')); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    NEW = d['NEW'].astype(np.float64); Cm = d['C'].astype(bool); Wm = d['W'].astype(bool)
    xs, zs = G.xs(), G.zs()
    w0 = np.outer(np.clip(np.minimum(zs - G.z0, G.z1 - zs) / EDGE, 0, 1), np.clip(np.minimum(xs - G.x0, G.x1 - xs) / EDGE, 0, 1))
    # 도로 둘레 (river_compose 와 같은 규칙; 도로 판정 땅 = 이 base)
    Bb = mosaic(base, G).astype(np.float64)
    hm = (HX > G.x0 - 30) & (HX < G.x1 + 30) & (HZ > G.z0 - 30) & (HZ < G.z1 + 30)
    jj, ii = G.ij(HX[hm], HZ[hm]); ok = G.inside(jj, ii); jj, ii, hy = jj[ok], ii[ok], HY[hm][ok]
    atg = np.abs(Bb[jj, ii] - hy) < 2.0; R = np.zeros((G.nz, G.nx), bool); R[jj[atg], ii[atg]] = True
    cj, ci = np.nonzero(Cm[::8, ::8]); cxz = {(int(np.floor((G.x0 + i_ * 40.0) / 200)), int(np.floor((G.z0 + j_ * 40.0) / 200))) for j_, i_ in zip(cj, ci)}
    lines = []
    for cx, cz in sorted(cxz):
        for q in chunk_roads(cx, cz):
            try: wd, co = float(q[1] or 6), q[2]
            except Exception: continue
            if len(co) >= 4: lines.append(shapely.LineString(np.asarray(co, float).reshape(-1, 2)).buffer(wd / 2 + 2.0, cap_style='flat'))
    RO = np.asarray(G.rasterize(shapely.union_all(lines)), bool) if lines else np.zeros_like(R)
    dist = ndimage.distance_transform_edt(~R) * G.S; dosm = ndimage.distance_transform_edt(~RO) * G.S
    dc = ndimage.distance_transform_edt(Cm) * G.S
    wdry = w0 * np.minimum(np.clip((dist - ROAD_KEEP) / ROAD_BLEND, 0, 1), np.clip(dosm / ROAD_BLEND, 0, 1)) * np.clip(dc / 10.0, 0, 1)
    wwet = w0 * Wm
    log(nm, 'dry nodes w>0', int((wdry > 0).sum()), 'wet nodes', int(Wm.sum()), 'road-kept', int(((dist <= ROAD_KEEP) | RO).sum()))
    for tx, tz in G.tiles():
        sj, si = G.tile_slice(tx, tz); k = f'{tx}_{tz}'
        a = acc.setdefault(k, [np.zeros((201, 201)), np.zeros((201, 201)), np.zeros((201, 201)), np.zeros((201, 201))])
        a[0] += (wdry * NEW)[sj, si]; a[1] += wdry[sj, si]; a[2] += (wwet * NEW)[sj, si]; a[3] += wwet[sj, si]
for k, (sd, sw, wd_, ww) in acc.items():
    if k not in idx['tiles']: continue
    g0 = tile_y(k); cur = new.get(k, g0.copy()); Lc = wl(k); wet = np.isfinite(Lc)
    td = np.where(sw > 0, sd / np.maximum(sw, 1e-9), 0); tw = np.where(ww > 0, wd_ / np.maximum(ww, 1e-9), 0)
    a_d = np.minimum(sw, 1.0) * (~wet); a_w = np.minimum(ww, 1.0) * wet
    cur = cur + a_d * (td - cur)
    cur = np.where(wet, np.minimum(cur + a_w * (np.minimum(tw, Lc - 0.3) - cur), Lc - 0.3), cur)   # 창 안 물 바닥도 수면 0.3 m 아래 이상
    new[k] = cur

# 3) 쓰기 + corridor (바뀐 마디)
polys = []; changed = 0; written = 0
for k, ent in idx['tiles'].items():
    if k in new:
        g0 = tile_y(k); a = new[k]; ch = np.abs(a - g0) > 1e-6
        if ch.any():
            tx, tz = map(int, k.split('_'))
            open(f'{out}/{k}.bin', 'wb').write(enc_tile(tx, tz, a.astype(np.float32))); written += 1; changed += int(ch.sum())
            bx = []
            for j in np.nonzero(ch.any(1))[0]:
                r = ch[j].astype(np.int8); e = np.flatnonzero(np.diff(np.r_[0, r, 0]))
                for i0, i1 in zip(e[::2], e[1::2]):
                    bx.append(box(tx * 1000 + i0 * 5 - 2.5, tz * 1000 + j * 5 - 2.5, tx * 1000 + (i1 - 1) * 5 + 2.5, tz * 1000 + j * 5 + 2.5))
            U = shapely.union_all(bx)
            for p in getattr(U, 'geoms', [U]):
                if p.area > 0: polys.append([[list(map(lambda c: round(c, 2), xy)) for xy in p.exterior.coords]] + [[list(map(lambda c: round(c, 2), xy)) for xy in h.coords] for h in p.interiors])
            continue
    shutil.copyfile(f'{base}/{k}.bin', f'{out}/{k}.bin')
def mm(k, v):
    t = dec_tile(f'{out}/{k}.bin'); g = t['base'] + t['v'] * t['q']; return [round(float(g.min()), 1), round(float(g.max()), 1)]
tiles = {k: [os.path.getsize(f'{out}/{k}.bin'), hashlib.md5(open(f'{out}/{k}.bin', 'rb').read()).hexdigest()[:8]] + (mm(k, v) if k in new else list(v[2:4])) for k, v in idx['tiles'].items()}
json.dump({'polygons': polys}, open(f'{out}/corridor.json', 'w', encoding='utf8'))
md5 = hashlib.md5(open(wlp, 'rb').read()).hexdigest()
ix = dict(idx); ix['tiles'] = tiles; ix['inputBaseHash'] = idx.get('baseHash'); ix['builtAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
ix['src'] = f'terrain-river: 물 바닥 (수위 {os.path.basename(wlp)} md5 {md5[:8]}) + 한강 v5 공학 단면 창 {len(names)} 개 ({", ".join(names)})'
ix['inferred'] = [{'what': '수위 v4 밖 물 칸 바닥 (inferred)', 'rule': 'landscape 물 칸 (수면 = 물가 땅 규칙) 바닥 = 수면 − 같은 깊이 규칙', 'src': str(LDIR)}] * bool(LDIR) + [{'what': '물 바닥 (inferred)', 'rule': '물 마디 = 수위 − 깊이; 한쪽 폭 ≥ 100 m: 물가 0.5 → 20 m 안쪽 4 m, ≥ 17.5 m: 0.5 → 15 m 2.5 m, 그 밖 0.3 → 5 m 1.0 m; 한강 단면 창 안은 v5 공학 단면 (수면 0.3 m 아래 이상)', 'src': 'river_final.py'},
                  {'what': '한강 v5 둔치 단면 (inferred)', 'rule': 'v5 공학 단면 절대값, 창 가장자리 250 m · 도로 둘레 (HD 지상 12 m, OSM 폭/2 + 2 m) · 회랑 경계 10 m 에서 base 로 선형 섞음', 'windows': names}]
ix['corridor'] = {'polygons': len(polys), 'nodesChanged': changed}
json.dump(ix, open(f'{out}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
log('done: tiles written', written, 'copied', len(tiles) - written, 'nodes changed', changed, 'polygons', len(polys))
