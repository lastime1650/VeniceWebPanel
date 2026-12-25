# 서울 땅 높이 기준 = 국토지리정보원 1:5,000 연속수치지도 등고선(N3L_F0010000, CONT) + 표고점(N3P_F0020000, NUME) → 5 m DTM 타일
#  python -I scripts/seoul/terrain/dtm.py prep            SHP(EPSG:5179) → 지도 좌표 점 data/seoul/ground/work/ngii_pts.npz + GLO-30 치우침 격자
#  python -I scripts/seoul/terrain/dtm.py tiles <out>     1 km 타일마다: 둘레 300 m 점으로 TIN(선형) → 5 m 격자, σ 7.5 m 흐림
#                                                         자료 없는 곳(서울 밖) = GLO-30 맨땅(terrain-bake.py ground.npy) + 등고선과의 치우침(200 m 흐림, 밖으로 늘림)
#                                                         물 = GLO-30 수면 + 치우침, 호수 둘레 20→40 m 이음 (terrain-bake 와 같음)
# 원천을 갈아 끼우려면 source_at() 만 바꾸면 됨 (다른 DTM 래스터 등). 원본(NGII)은 이 PC 에만 — public 에는 가공한 높이 타일만.
# 중간물은 타일마다 메모리에서만 (디스크에 서울 전체 고해상도 래스터를 남기지 않음).
# 서울 전역 일괄 (prep, tiles, hdfit — 몇 분 넘게 돌거나 1 GB 넘게 씀) 은 RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm.py … 로 (2026-12-12 공용 규칙). riverbed(≈40 초)·publish 는 해당 없음 (publish 는 RENDER_LANE=public).
import sys, os, json, math, struct, gzip, time, hashlib
import numpy as np
from scipy import ndimage
from scipy.spatial import Delaunay, cKDTree
sys.path.insert(0, os.path.dirname(__file__))
from shp import read_dbf, read_shp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
os.chdir(ROOT)
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
WORK = 'data/seoul/ground/work'
SRC = 'data/seoul/src/ngii/contin5000'
X0, Z0, X1, Z1 = -32000, -30000, 12000, 20000      # terrain-bake.py 와 같은 범위 (10 m 격자 ground.npy 의 원점)
GSTEP = 10                                          # ground.npy 간격
DATUM_FIXED = 29.24                                 # y = 고도 − datum. 2026-12-11 메인 승인으로 고정 (그날 양재 핵심 밑 땅 가운데값) — 다시 굽어도 다시 계산하지 않음
STEP = 5                                            # 타일 격자
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)

def prep():
    from pyproj import Transformer
    tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
    _, rows = read_dbf(f'{SRC}/x_N3L_F0010000/N3L_F0010000.dbf'); _, recs = read_shp(f'{SRC}/x_N3L_F0010000/N3L_F0010000.shp')
    xs, ys, hs = [], [], []
    for r, rec in zip(rows, recs):
        h = r.get('CONT')
        if rec is None or h is None: continue
        for pts, _ in rec:
            # 등고선 꼭짓점을 ≤ 4 m 간격으로 (긴 곧은 구간 사이도 채움)
            d = np.hypot(*np.diff(pts, axis=0).T)
            k = np.maximum(1, np.ceil(d / 4).astype(int))
            seg = [pts[:1]]
            for i in range(len(d)):
                t = (np.arange(1, k[i] + 1) / k[i])[:, None]
                seg.append(pts[i] + (pts[i + 1] - pts[i]) * t)
            p = np.concatenate(seg)
            xs.append(p[:, 0]); ys.append(p[:, 1]); hs.append(np.full(len(p), h))
    cx, cy, ch = np.concatenate(xs), np.concatenate(ys), np.concatenate(hs)
    _, prow = read_dbf(f'{SRC}/x_N3P_F0020000/N3P_F0020000.dbf'); _, precs = read_shp(f'{SRC}/x_N3P_F0020000/N3P_F0020000.shp')
    sp = np.array([(rec[0], rec[1], r['NUME']) for r, rec in zip(prow, precs) if rec and r.get('NUME') is not None and r['NUME'] > -50], np.float64)
    log('contour pts', len(cx), 'spot', len(sp), 'contour h', ch.min(), ch.max())
    def loc(x, y):
        lon, lat = tr.transform(x, y)
        return (np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ
    ax, az = loc(cx, cy); sx, sz = loc(sp[:, 0], sp[:, 1])
    # 표고점 이상치: 둘레 120 m 안 다른 점(등고선·표고점) 가운데값과 4 m 넘게 다르고, 둘레가 평평(사분위 폭 < 3 m)하면 뺌 — 지하차도·구덩이에 찍힌 점
    ct = cKDTree(np.stack([ax[::3], az[::3]], 1)); st = cKDTree(np.stack([sx, sz], 1))
    keep = np.ones(len(sx), bool)
    allh = np.concatenate([ch[::3], sp[:, 2]])
    for i in range(len(sx)):
        nb = ct.query_ball_point([sx[i], sz[i]], 120) + [len(ax[::3]) + k for k in st.query_ball_point([sx[i], sz[i]], 120) if k != i]
        if len(nb) < 4: continue
        v = allh[nb]; m = np.median(v); iqr = np.percentile(v, 75) - np.percentile(v, 25)
        if abs(sp[i, 2] - m) > 4 and iqr < 3: keep[i] = False
    log('spot outliers dropped', int((~keep).sum()))
    sx, sz, sp = sx[keep], sz[keep], sp[keep]
    x = np.concatenate([ax, sx]).astype(np.float32); z = np.concatenate([az, sz]).astype(np.float32)
    h = np.concatenate([ch, sp[:, 2]]).astype(np.float32); kind = np.concatenate([np.zeros(len(ax), np.uint8), np.ones(len(sx), np.uint8)])
    keep = contour_filter(x, z, h); log('contour/spot value outliers dropped', int((~keep).sum()))
    x, z, h, kind = x[keep], z[keep], h[keep], kind[keep]
    np.savez(f'{WORK}/ngii_pts.npz', x=x, z=z, h=h, kind=kind)
    log('bounds x', float(x.min()), float(x.max()), 'z', float(z.min()), float(z.max()))
    bias(x, z, h, kind)
    lake_levels(x, z, h)

def contour_filter(x, z, h):
    """값이 틀린 등고선 (예: 45·70 m 사이를 지나는 15 m 선 — 해방촌, 30 m 도랑) 빼기:
    60 m 안 가까운 48 점 중 높이가 다른 점들의 [최소 − 10.1, 최대 + 10.1] 밖이면 버림 (등고선 간격 5 m 의 두 칸 넘게 벗어남)."""
    tr = cKDTree(np.stack([x, z], 1))
    keep = np.ones(len(x), bool)
    for a in range(0, len(x), 1_000_000):
        b = min(len(x), a + 1_000_000)
        d, i = tr.query(np.stack([x[a:b], z[a:b]], 1), k=48, distance_upper_bound=60)
        v = np.isfinite(d); hn = h[np.where(v, i, 0)]; df = v & (np.abs(hn - h[a:b, None]) > 0.01)
        lo = np.where(df, hn, np.inf).min(1); hi = np.where(df, hn, -np.inf).max(1)
        keep[a:b] = ~(df.any(1) & ((h[a:b] < lo - 10.1) | (h[a:b] > hi + 10.1)))
    return keep

def cfilter():
    P = np.load(f'{WORK}/ngii_pts.npz'); x, z, h, kind = P['x'], P['z'], P['h'], P['kind']
    keep = contour_filter(x, z, h)
    log('contour/spot value outliers dropped', int((~keep).sum()), '(contour', int((~keep & (kind == 0)).sum()), ')')
    x, z, h, kind = x[keep], z[keep], h[keep], kind[keep]
    np.savez(f'{WORK}/ngii_pts.npz', x=x, z=z, h=h, kind=kind)
    bias(x, z, h, kind); lake_levels(x, z, h)

def lake_levels(x, z, h):
    """호수마다 수면 = 둘레 10~40 m 안 NGII 점 높이의 20 번째 백분위 − 0.5 m (점 없으면 GLO-30 그대로) → work/ngii_lakes.npy (호수 번호 → 높이, NaN = 없음)"""
    Wt, lakes, lab = lake_prep(labels=True)
    ring = ndimage.binary_dilation(lakes, iterations=4) & ~ndimage.binary_dilation(lakes, iterations=1)
    near = ndimage.grey_dilation(np.where(lakes, lab, 0), size=9)
    i = np.clip(((x - X0) / GSTEP).round().astype(int), 0, Wt.shape[1] - 1); j = np.clip(((z - Z0) / GSTEP).round().astype(int), 0, Wt.shape[0] - 1)
    on = ring[j, i]; lid = near[j, i][on]; hh = h[on]
    tab = np.full(lab.max() + 1, np.nan, np.float32)
    for k in np.unique(lid):
        v = hh[lid == k]
        if len(v) >= 3: tab[k] = np.percentile(v, 20) - 0.5
    np.save(f'{WORK}/ngii_lakes.npy', tab)
    log('lake levels from NGII', int(np.isfinite(tab).sum()), 'of', int(len(np.unique(lab[lakes]))))

def gsample(G, x, z):
    return ndimage.map_coordinates(G, [(np.asarray(z) - Z0) / GSTEP, (np.asarray(x) - X0) / GSTEP], order=1, mode='nearest')

def bias(x, z, h, kind):
    """GLO-30 맨땅의 치우침 R = NGII − GLO30 (50 m 칸 평균 → 메움 → 200 m 흐림). 표고점에서 검증 수치도"""
    G = np.load(f'{WORK}/ground.npy', mmap_mode='r'); G = np.asarray(G)
    r = h - gsample(G, x, z)
    sp = kind == 1
    q = lambda e: f'median {np.median(e):+.2f} m, MAD {np.median(np.abs(e - np.median(e))):.2f}, p5 {np.percentile(e, 5):+.1f}, p95 {np.percentile(e, 95):+.1f}'
    log('GLO-30 bare earth vs NGII spot heights (NGII − GLO30):', q(r[sp]))
    log('                 vs NGII contour vertices          :', q(r[~sp][::50]))
    C = 50; nx, nz = (X1 - X0) // C + 1, (Z1 - Z0) // C + 1
    i = np.clip(((x - X0) / C).astype(int), 0, nx - 1); j = np.clip(((z - Z0) / C).astype(int), 0, nz - 1)
    # 칸마다 가운데값에 가깝게: 먼저 평균, 표고점은 무게 20 (등고선 꼭짓점보다 드묾)
    w = np.where(sp, 20.0, 1.0)
    s = np.zeros((nz, nx)); c = np.zeros((nz, nx))
    np.add.at(s, (j, i), r * w); np.add.at(c, (j, i), w)
    import importlib.util
    spec = importlib.util.spec_from_file_location('tb', 'scripts/seoul/terrain-bake.py'); tb = importlib.util.module_from_spec(spec); spec.loader.exec_module(tb)
    valid = c > 0
    R = tb.pushpull(np.where(valid, s / np.maximum(c, 1e-9), 0).astype(np.float32), valid)
    R = ndimage.gaussian_filter(R, 4)
    np.save(f'{WORK}/ngii_bias50.npy', R.astype(np.float32))
    log('bias grid', R.shape, 'range', float(R.min()), float(R.max()))

def lake_prep(labels=False):
    """호수(이어진 물 < 2 km²) (10 m) — terrain-bake.py ground 와 같은 규칙"""
    Wt = np.load(f'{WORK}/water.npy')
    lab, nl = ndimage.label(Wt, structure=np.ones((3, 3)))
    sz = ndimage.sum(Wt, lab, range(1, nl + 1))
    small = np.zeros(nl + 1, bool); small[1:] = sz * GSTEP * GSTEP < 2e6
    return (Wt, small[lab], np.where(small[lab], lab, 0)) if labels else (Wt, small[lab])

def tiles(outdir):
    P = np.load(f'{WORK}/ngii_pts.npz'); px, pz, ph, pk = P['x'], P['z'], P['h'], P['kind']
    tree = cKDTree(np.stack([px, pz], 1))
    G = np.asarray(np.load(f'{WORK}/ground.npy', mmap_mode='r'))
    R50 = np.load(f'{WORK}/ngii_bias50.npy')
    Wt, lakes, llab = lake_prep(labels=True)
    ltab = np.load(f'{WORK}/ngii_lakes.npy')
    os.makedirs(outdir, exist_ok=True)
    N = 1000 // STEP + 1; PAD = 60; M = 300
    gi = np.arange(-PAD, 1000 + PAD + 1, STEP, dtype=np.float64)
    NN = len(gi); c0 = PAD // STEP
    out_tiles = {}
    cover_n = 0
    def tile_grid(tx, tz):
        ox, oz = tx * 1000, tz * 1000
        X, Z = np.meshgrid(ox + gi, oz + gi)
        # 1) GLO-30 맨땅 + 치우침
        g = gsample(G, X, Z) + ndimage.map_coordinates(R50, [(Z - Z0) / 50, (X - X0) / 50], order=1, mode='nearest')
        # 2) 등고선·표고점 TIN
        sel = tree.query_ball_point([ox + 500, oz + 500], r=(500 + PAD + M) * 1.42)
        sel = np.asarray(sel)
        w = np.zeros_like(g)
        if len(sel) > 50:
            sx, sz_ = px[sel], pz[sel]
            inb = (sx > ox - PAD - M) & (sx < ox + 1000 + PAD + M) & (sz_ > oz - PAD - M) & (sz_ < oz + 1000 + PAD + M)
            sel = sel[inb]
        if len(sel) > 50:
            pts = np.stack([px[sel], pz[sel]], 1).astype(np.float64)
            pts += np.random.default_rng(abs(tx * 7919 + tz * 104729)).normal(0, 1e-3, pts.shape)   # 같은 자리 점 (등고선 겹침) 풀기
            tri = Delaunay(pts)
            q = np.stack([X.ravel(), Z.ravel()], 1)
            s = tri.find_simplex(q)
            # 250 m 넘는 변을 가진 삼각형(자료 가장자리·빈 곳을 가로지르는 부채꼴)은 안 씀
            P3 = pts[tri.simplices]
            longe = np.max(np.stack([np.hypot(*(P3[:, a] - P3[:, b]).T) for a, b in ((0, 1), (1, 2), (2, 0))], 1), 1) > 250
            s = np.where((s >= 0) & ~longe[np.maximum(s, 0)], s, -1)
            ok = s >= 0
            T = tri.transform[s[ok]]
            bc = np.einsum('ijk,ik->ij', T[:, :2], q[ok] - T[:, 2])
            bary = np.c_[bc, 1 - bc.sum(1)]
            v = (ph[sel][tri.simplices[s[ok]]] * bary).sum(1)
            d = np.full(len(q), np.inf); d[ok] = 0
            # 자료 둘레 거리: 가장 가까운 점까지 (150 m 안 = 믿음, 450 m 에서 0)
            dist, _ = cKDTree(pts).query(q, distance_upper_bound=600)
            wt = np.clip((450 - dist) / 300, 0, 1); wt[~ok] = 0
            wt = (wt * wt * (3 - 2 * wt)).reshape(X.shape)
            dtm = np.full(len(q), np.nan); dtm[ok] = v; dtm = dtm.reshape(X.shape)
            dtm = np.where(np.isnan(dtm), g, dtm)
            dtm = ndimage.gaussian_filter(dtm, 1.5)          # σ 7.5 m: TIN 면 꺾임만 무디게
            w = wt
            g = g + (dtm - g) * w
        # 3) 물: GLO-30 수면 + 치우침 (등고선은 물 위에 없음 — TIN 이 둑 사이를 잇지 않게)
        wi = np.clip(np.round((Z - Z0) / GSTEP).astype(int), 0, Wt.shape[0] - 1); wj = np.clip(np.round((X - X0) / GSTEP).astype(int), 0, Wt.shape[1] - 1)
        wm = Wt[wi, wj]; lk = lakes[wi, wj]; lid = llab[wi, wj]
        lvl = gsample(G, X, Z) + ndimage.map_coordinates(R50, [(Z - Z0) / 50, (X - X0) / 50], order=1, mode='nearest')
        tl = ltab[lid]; lvl = np.where(lk & np.isfinite(tl), tl, lvl)          # 호수: NGII 물가 높이로 (둘레 땅보다 깊이 패지 않게)
        if wm.any():
            # 물 칸의 수면은 물끼리 평균 (경계 칸 쌍선형이 둑을 섞지 않게), 강·내 물가는 한 칸 부드럽게
            a = ndimage.gaussian_filter(np.where(wm, lvl, 0), 2); b = ndimage.gaussian_filter(wm.astype(float), 2)
            lw = np.where(b > 1e-3, a / np.maximum(b, 1e-6), lvl)
            soft = np.where(lk, wm.astype(float), np.maximum(wm, ndimage.gaussian_filter(wm.astype(float), 1.0)))
            g = g + (lw - g) * soft
            if lk.any():
                dl = ndimage.distance_transform_edt(~lk) * STEP
                ring = (dl > 0) & (dl < 40) & ~wm
                la = ndimage.gaussian_filter(np.where(lk, lw, 0), 4); lb = ndimage.gaussian_filter(lk.astype(float), 4)
                lr = np.where(lb > 1e-4, la / np.maximum(lb, 1e-6), g)
                t = np.clip((dl - 20) / 20, 0, 1); t = t * t * (3 - 2 * t)
                g = np.where(ring, lr + (g - lr) * t, g)
        return g[c0:c0 + N, c0:c0 + N], float(w[c0:c0 + N, c0:c0 + N].mean())
    tl = [(tx, tz) for tz in range(Z0 // 1000, Z1 // 1000) for tx in range(X0 // 1000, X1 // 1000)]
    grids = {}
    # 높이 기준: 양재 복제 핵심 밑 땅 가운데값 (terrain-bake.py tiles 와 같은 핵심 찾기)
    from PIL import Image
    gm = json.load(open('public/backdrop/yangjae.ground.json', encoding='utf8'))
    a8 = np.asarray(Image.open('public/backdrop/yangjae.ground.png').convert('RGB')).astype(np.int32)
    Rr = (a8[..., 0] * 256 + a8[..., 1]) / 10 - 100
    zz = np.abs(Rr) < 0.05
    core = ndimage.binary_dilation(ndimage.binary_erosion(zz)) & zz
    lab, nl = ndimage.label(core); szc = ndimage.sum(core, lab, range(1, nl + 1)); core = np.isin(lab, 1 + np.where(szc >= 20)[0])
    cj, ci = np.nonzero(core); cxs = gm['x0'] + ci * gm['step']; czs = gm['z0'] + cj * gm['step']
    need = sorted({(int(math.floor(x / 1000)), int(math.floor(z / 1000))) for x, z in zip(cxs, czs)})
    for t in need: grids[t] = tile_grid(*t)[0]
    vals = [grids[(int(math.floor(x / 1000)), int(math.floor(z / 1000)))][int(round((z - math.floor(z / 1000) * 1000) / STEP)), int(round((x - math.floor(x / 1000) * 1000) / STEP))] for x, z in zip(cxs, czs)]
    med = float(np.median(vals)); datum = DATUM_FIXED
    log('datum fixed', datum, '(yangjae core median now', round(med, 3), ') core spread p10/p90', round(float(np.percentile(vals, 10) - med), 2), round(float(np.percentile(vals, 90) - med), 2))
    Q = 0.02; total = 0
    for n_, (tx, tz) in enumerate(tl):
        if (tx, tz) in grids: a = grids.pop((tx, tz)); cov = 1.0
        else: a, cov = tile_grid(tx, tz)
        cover_n += cov > 0.5
        a = a.astype(np.float64) - datum
        base = float(np.float32(math.floor(a.min() / Q) * Q))
        v = np.round((a - base) / Q).astype(np.int64)
        assert v.min() >= 0 and v.max() < 32767, (tx, tz, v.max())
        d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
        raw = struct.pack('<IHHfiiffI', 0x44524753, 1, N, float(STEP), tx * 1000, tz * 1000, base, Q, 0) + d.astype('<i2').tobytes()
        gz = gzip.compress(raw, 9, mtime=0)
        key = f'{tx}_{tz}'
        with open(f'{outdir}/{key}.bin', 'wb') as f: f.write(gz)
        out_tiles[key] = [len(gz), hashlib.md5(gz).hexdigest()[:8], round(float(a.min()), 1), round(float(a.max()), 1)]
        total += len(gz)
        if n_ % 200 == 0: log('tile', n_, len(tl))
    json.dump({'version': 2, 'builtAt': time.strftime('%Y-%m-%dT%H:%M:%S'), 'datum': round(datum, 3),
               'datumFrom': 'fixed 2026-12-11 (= median ground under the yangjae replica core that day); y = elevation − datum', 'datumFixed': True,
               'tile': 1000, 'step': STEP, 'n': N, 'q': Q, 'bounds': [X0, Z0, X1, Z1], 'replicas': [{'area': 'yangjae', 'off': 0.0}],
               'src': '국토지리정보원 1:5,000 연속수치지도 등고선·표고점 (서울, 5 m TIN) · 서울 밖·물: Copernicus DEM GLO-30 (© DLR e.V., © Airbus — ESA·EU Copernicus) − 건물·숲, 등고선에 맞춰 치우침 보정 — scripts/seoul/terrain/dtm.py',
               'contourTiles': int(cover_n), 'tiles': out_tiles}, open(f'{outdir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('tiles', len(out_tiles), 'contour-covered', cover_n, 'MB', round(total / 1048576, 1))

def hdfit(indir, outdir):
    """정밀도로지도 노면 Z(cm 급)로 도로 밑 땅을 맞춘다. 등고선 DTM 타일(indir)에 보정을 더해 outdir 에 쓴다 (datum 그대로).
    쓰는 점: A2_LINK 꼭짓점 중 A3 Kind 1(교량·고가·터널·지하차도) 아닌 것, 링크 중앙 잔차가 전체 중앙에서 8 m 안인 링크.
    10 m 칸 중앙값 → 칸 안 p10..p90 퍼짐 > 2 m 인 칸(겹친 층) 버림 → σ 15 m 가중 평균 → 거리 8 m 까지 전부, 40 m 에서 0 → |보정| ≤ 4 m."""
    sys.path.insert(0, os.path.dirname(__file__))
    from tileread import read_tile
    idx = json.load(open(f'{indir}/index.json', encoding='utf8')); datum = idx['datum']
    P = np.load(f'{WORK}/hdmap_pts.npz'); x, z, h = P['x'].astype(np.float64), P['z'].astype(np.float64), P['h'].astype(np.float64)
    def samp(xs, zs):
        out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
        for key in set(zip(tx.tolist(), tz.tolist())):
            m = (tx == key[0]) & (tz == key[1])
            try: ox, oz, n, st, g = read_tile(f'{indir}/{key[0]}_{key[1]}.bin')
            except FileNotFoundError: continue
            fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st
            i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
            out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
        return out + datum
    r = samp(x, z) - h
    keep = np.isfinite(r) & (P['sk'] != 1)
    lid = P['lid']; med = np.full(lid.max() + 1, np.nan)
    o = np.argsort(lid, kind='stable'); ls = lid[o]; rs = r[o]; cut = np.flatnonzero(np.diff(ls)) + 1
    for a, b in zip(np.r_[0, cut], np.r_[cut, len(ls)]):
        q = rs[a:b]; q = q[np.isfinite(q)]
        if len(q): med[ls[a]] = np.median(q)
    m0 = np.nanmedian(med[lid[keep]]); keep &= np.abs(med[lid] - m0) < 8
    log('hdfit points', int(keep.sum()), 'of', len(r), 'median r', round(float(np.median(r[keep])), 2))
    B = 10; nx = (X1 - X0) // B; nz = (Z1 - Z0) // B
    bi = np.floor((z[keep] - Z0) / B).astype(np.int64); bj = np.floor((x[keep] - X0) / B).astype(np.int64); rk = r[keep]
    ok = (bi >= 0) & (bi < nz) & (bj >= 0) & (bj < nx); bi, bj, rk = bi[ok], bj[ok], rk[ok]
    key = bi * nx + bj; o = np.argsort(key, kind='stable'); key, rk = key[o], rk[o]
    cut = np.flatnonzero(np.diff(key)) + 1; st = np.r_[0, cut]; en = np.r_[cut, len(key)]
    S = np.zeros(nz * nx, np.float32); W = np.zeros(nz * nx, np.float32); drop = 0
    for a, b in zip(st, en):
        q = rk[a:b]
        if len(q) > 2 and np.percentile(q, 90) - np.percentile(q, 10) > 2.0: drop += 1; continue   # 겹친 층(고가 밑·옆 길)
        S[key[a]] = np.median(q); W[key[a]] = 1
    S = S.reshape(nz, nx); W = W.reshape(nz, nx)
    log('hdfit bins', int(W.sum()), 'dropped (layered)', drop)
    Sg = ndimage.gaussian_filter(S, 1.5); Wg = ndimage.gaussian_filter(W, 1.5)
    C = np.where(Wg > 1e-3, -Sg / np.maximum(Wg, 1e-6), 0)
    dist = ndimage.distance_transform_edt(W < 0.5) * B
    f = np.clip((40 - dist) / 32, 0, 1); f = f * f * (3 - 2 * f)
    C = np.clip(C, -4, 4) * f
    C = ndimage.gaussian_filter(C, 0.8).astype(np.float32); del S, W, Sg, Wg, dist, f
    Wt = np.load(f'{WORK}/water.npy') > 0
    os.makedirs(outdir, exist_ok=True); out_tiles = {}; total = 0; Q = idx['q']
    for k_, key in enumerate(idx['tiles']):
        ox, oz, n, stp, g = read_tile(f'{indir}/{key}.bin')
        gx = ox + np.arange(n) * stp; gz = oz + np.arange(n) * stp; Xg, Zg = np.meshgrid(gx, gz)
        c = ndimage.map_coordinates(C, [(Zg - Z0) / B - 0.5, (Xg - X0) / B - 0.5], order=1, mode='nearest')
        wi = np.clip(np.round((Zg - Z0) / GSTEP).astype(int), 0, Wt.shape[0] - 1); wj = np.clip(np.round((Xg - X0) / GSTEP).astype(int), 0, Wt.shape[1] - 1)
        c = np.where(Wt[wi, wj], 0, c)                               # 물 위는 안 건드림
        a = g + c
        base = float(np.float32(math.floor(a.min() / Q) * Q))
        v = np.round((a - base) / Q).astype(np.int64)
        d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
        raw = struct.pack('<IHHfiiffI', 0x44524753, 1, n, float(stp), ox, oz, base, Q, 0) + d.astype('<i2').tobytes()
        gz_ = gzip.compress(raw, 9, mtime=0)
        with open(f'{outdir}/{key}.bin', 'wb') as fh: fh.write(gz_)
        out_tiles[key] = [len(gz_), hashlib.md5(gz_).hexdigest()[:8], round(float(a.min()), 1), round(float(a.max()), 1)]; total += len(gz_)
        if k_ % 400 == 0: log('hdfit tile', k_, len(idx['tiles']))
    idx['tiles'] = out_tiles; idx['builtAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
    idx['src'] += ' · 도로 밑: 국토지리정보원 정밀도로지도 노면 Z (정표고, 교량·고가·터널·지하차도 제외, 40 m 안에서만) — dtm.py hdfit'
    json.dump(idx, open(f'{outdir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('hdfit tiles', len(out_tiles), 'MB', round(total / 1048576, 1))

def wet_me(medir='data/seoul/src/me/x', codes=('711', '712')):
    """환경부 세분류 토지피복 (EPSG:5186) 의 711 하천·712 호소 면 → 지도 좌표 shapely 면 (도엽 전부 합침)"""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    from pyproj import Transformer
    tr = Transformer.from_crs('EPSG:5186', 'EPSG:4326', always_xy=True)
    out = []
    for f in sorted(os.listdir(medir)):
        if not f.endswith('.shp'): continue
        _, rows = read_dbf(f'{medir}/{f[:-4]}.dbf'); _, recs = read_shp(f'{medir}/{f}')
        for r, rec in zip(rows, recs):
            if not rec or str(r.get('L3_CODE', '')).strip() not in codes: continue
            outer, holes = [], []
            for P, _ in rec:
                if len(P) < 4: continue
                ar = 0.5 * np.sum(P[:-1, 0] * P[1:, 1] - P[1:, 0] * P[:-1, 1])        # shp: 바깥 고리 시계 방향 (원래 좌표에서)
                lon, lat = tr.transform(P[:, 0], P[:, 1])
                Q = np.c_[(np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ]
                (outer if ar < 0 else holes).append(Polygon(Q).buffer(0))
            if not outer: continue
            g = unary_union(outer)
            if holes: g = g.difference(unary_union(holes))
            if not g.is_empty: out.append(g)
    U = unary_union(out); log('wet (ME 711/712) polygons', len(out), 'km2', round(U.area / 1e6, 2)); return U

def river_geoms(polyshp='data/seoul/structures-work/c5k/N3A_E0010001.shp', medir='data/seoul/src/me/x', hanline='data/seoul/structures-work/c5k/N3L_E0020000.shp'):
    """→ (U 실폭하천 합, R 젖은 물길 = U ∩ 토지피복 711·712, HANP 한강 조각 합, loc) — riverbed·dunchi 공용"""
    import shapely
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    from pyproj import Transformer
    tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
    def loc(P):
        lon, lat = tr.transform(P[:, 0], P[:, 1]); return np.c_[(np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ]
    _, recs = read_shp(polyshp); polys = []
    for rec in recs:
        if not rec: continue
        rings = [loc(P) for P, _ in rec]
        g = Polygon(rings[0], rings[1:]).buffer(0)          # 구조물 waterlevel.py 와 같은 읽기 (첫 고리 = 바깥)
        if not g.is_empty and g.area > 20: polys.append(g)
    U = unary_union(polys).buffer(0.05).buffer(-0.05)      # 붙은 조각 사이 이음선은 둑이 아님
    hdb, hrows = read_dbf(hanline[:-4] + '.dbf'); _, hrec = read_shp(hanline)
    from shapely.geometry import LineString
    from shapely.strtree import STRtree
    from collections import defaultdict
    named = [(LineString(loc(P)), str(r_.get('NAME', '')).strip()) for r_, rec in zip(hrows, hrec) if rec and str(r_.get('NAME', '')).strip() for P, _ in rec if len(P) >= 2]
    lt = STRtree([l_ for l_, _ in named]); own = []
    for p_ in polys:                                         # 조각마다 안을 지나는 이름 있는 중심선 이름들
        own.append({named[i_][1] for i_ in lt.query(p_) if named[i_][0].intersects(p_)})
    han = ['한강' in o for o in own]; pt = STRtree(polys)
    while True:                                              # 이름 없는 조각이 한강 조각에 붙어 있으면 한강 (밤섬 북쪽 물길 등)
        add = [i_ for i_, p_ in enumerate(polys) if not han[i_] and not own[i_] and any(han[j_] for j_ in pt.query(p_.buffer(1.0)))]
        if not add: break
        for i_ in add: han[i_] = True
    log('han pieces', sum(han), 'of', len(polys), '(crossed by 한강 line', sum('한강' in o for o in own), ')')
    HANP = unary_union([p_ for p_, h_ in zip(polys, han) if h_]).buffer(0.05).buffer(-0.05); shapely.prepare(HANP)
    log('han polygon km2', round(HANP.area / 1e6, 2))
    WM = wet_me(medir).buffer(0.05).buffer(-0.05)
    # 토지피복은 다리 상판 밑을 교통시설로 칠함 → 1:5,000 교량 면(A007) 안에서만 폭 ≤ 56 m 틈을 메움 (구조물 wet.py 와 같음)
    _, brec = read_shp(os.path.join(os.path.dirname(polyshp), 'N3A_A0070000.shp'))
    BR = unary_union([Polygon(rr[0], rr[1:]).buffer(0) for rr in ([loc(P) for P, _ in rec] for rec in brec if rec)])
    fill = WM.buffer(28, join_style=2).buffer(-28, join_style=2).intersection(BR)
    log('bridge-gap fill km2', round(fill.difference(WM).area / 1e6, 3))
    R = U.intersection(WM.union(fill))
    R = unary_union([g_ for g_ in shapely.get_parts(R) if g_.geom_type == 'Polygon' and g_.area > 1])   # 선·점 조각 버림 (경계가 None 이 되지 않게)
    return U, R, HANP, loc

def riverbed(indir, outdir, wl='data/seoul/structures-work/water_level.npz', polyshp='data/seoul/structures-work/c5k/N3A_E0010001.shp', medir='data/seoul/src/me/x', maxdrop=3.0, hanline='data/seoul/structures-work/c5k/N3L_E0020000.shp', osmisl='data/seoul/ground/work/osm-islands.json', hanjson='data/seoul/structures-work/han-levels.json'):
    """하천 바닥 (inferred; 2026-12-12 메인 승인, 같은 날 좁힘):
    젖은 물길 R = 1:5,000 실폭하천 면(E001) ∩ 환경부 세분류 토지피복 711 하천·712 호소 면. R 안 마디만: 바닥 = min(땅, 수면 − 0.5).
    R 가장자리 안쪽 3 m 는 둑(가장 가까운 R 가장자리 점의 땅 높이)에서 바닥까지 곧은 경사, 땅보다 높이지 않음.
    안전장치: 원래 땅보다 maxdrop(3 m) 넘게 낮출 마디는 그대로 두고 목록에 낸다 (수위 오류 후보).
    한강 본류 (2026-12-12 메인 승인): 실폭하천 조각 중 이름 '한강' 실폭 중심선(N3L_E0020000)이 지나는 것 (구조물 waterlevel.py 의 한강 묶음과 같음).
      그 R 안은 기존 DTM 을 버리고 표준 단면 (inferred): 가장자리 수위 − 0.5 → 안쪽 20 m 까지 매끈하게 수위 − 4 → 그 안 수위 − 4. 안전장치·3 m 경사는 안 씀.
    R 밖 마디는 정수값 그대로. 수면 = 구조물 세션 water_level.npz — 수위만 바뀌면 같은 indir(낮추기 전 타일)로 다시 돈다.
      python -I -X utf8 scripts/seoul/terrain/dtm.py riverbed data/seoul/ground/work/base-hdfit <out>  → publish <out>"""
    import shapely
    from shapely.geometry import Polygon, box
    from shapely.ops import unary_union
    from pyproj import Transformer
    from tileread import read_tile
    maxdrop = float(maxdrop)
    idx = json.load(open(f'{indir}/index.json', encoding='utf8')); datum = idx['datum']; Q = idx['q']
    assert not any(i.get('what', '').startswith('하천 바닥') for i in idx.get('inferred', [])), 'indir 가 이미 하천 바닥을 낮춘 타일 — 낮추기 전 타일(base-hdfit)을 써라'
    W = np.load(wl); assert abs(float(W['datum']) - datum) < 1e-3 and int(W['n']) == idx['n'] and float(W['step']) == idx['step'], 'water_level 격자·datum 이 타일과 다름'
    wmd5 = hashlib.md5(open(wl, 'rb').read()).hexdigest()[:8]
    U, R, HANP, loc = river_geoms(polyshp, medir, hanline)
    shapely.prepare(R); B = R.boundary
    log('riverbed: river polygons km2', round(U.area / 1e6, 2), '→ wet channel R km2', round(R.area / 1e6, 2))
    # 한강 둔치·제방 (2026-12-12 메인 승인): DUN = 한강 조각 − 젖은 물길. 섬(다리 띠 지운 덩이 둘레 60 % 넘게 물 + OSM place=island/islet 겹침)은 제외
    from shapely.geometry import Polygon as _Pg
    DUN = HANP.difference(R)
    osm = json.load(open(osmisl, encoding='utf8')) if osmisl and os.path.exists(osmisl) else []
    OI = unary_union([_Pg(r_).buffer(0) for o in osm for r_ in o['rings'] if len(r_) >= 4]); shapely.prepare(OI)
    op = DUN.buffer(-15).buffer(15); Rb = R.buffer(3); isl = []; isl_rep = []
    for p_ in getattr(op, 'geoms', [op]):
        if p_.area < 500: continue
        share = p_.exterior.intersection(Rb).length / max(p_.exterior.length, 1)
        if share <= 0.6: continue
        ov = p_.intersection(OI).area / p_.area if not OI.is_empty else 0.0
        c_ = p_.representative_point()
        nm = ','.join(sorted({o['name'] for o in osm if o['name'] and any(_Pg(r_).buffer(0).intersects(p_) for r_ in o['rings'] if len(r_) >= 4)}))
        isl_rep.append({'lat': round(ORIGIN[0] - c_.y / KZ, 5), 'lon': round(ORIGIN[1] + c_.x / KX, 5), 'area_m2': round(p_.area), 'osmOverlap': round(ov, 2), 'osm': nm, 'island': ov > 0.3})
        if ov > 0.3: isl.append(p_.buffer(16).intersection(DUN))
    ISL = unary_union(isl) if isl else _Pg(); DT = DUN.difference(ISL); shapely.prepare(DT)
    isl_rep.sort(key=lambda d: -d['area_m2'])
    log('dunchi km2', round(DUN.area / 1e6, 2), 'islands kept', len(isl), 'share-rule pieces', len(isl_rep))
    Qp = np.load(f'{WORK}/ngii_pts.npz'); bx_ = DUN.bounds
    qb = (Qp['x'] > bx_[0] - 80) & (Qp['x'] < bx_[2] + 80) & (Qp['z'] > bx_[1] - 80) & (Qp['z'] < bx_[3] + 80)
    QX, QZ, QY = Qp['x'][qb].astype(float), Qp['z'][qb].astype(float), Qp['h'][qb].astype(float) - datum; QT = cKDTree(np.c_[QX, QZ]); del Qp
    try:
        hj = json.load(open(hanjson, encoding='utf8')); ST = [(-25500, 2.96), (-11300, 3.10), (-9900, 3.11), (-3300, 3.22)]
        ST = [(x_, next((s_['el'] for s_ in hj['stations'] if s_['name'] == nm_), el_)) for (x_, el_), nm_ in zip(ST, ['행주대교', '한강대교', '잠수교', '청담대교'])]
        up = next((s_['el'] for s_ in hj['stations'] if s_['name'] == '광진교'), 6.52)
    except Exception: ST = [(-25500, 2.96), (-11300, 3.10), (-9900, 3.11), (-3300, 3.22)]; up = 6.52
    def hlev(x): return np.where(x > -2028, up, np.interp(x, [a_ for a_, _ in ST], [b_ for _, b_ in ST])) - datum
    dcnt = {'dunchi': 0, 'islandKept': 0, 'ngiiSupportedKept': 0, 'plausibleKept': 0, 'ngiiIdw': 0, 'stdPlate6': 0, 'revetment12': 0}
    dE0, dE1, dS0, dS1 = [], [], [], []
    def dec(path):
        raw = gzip.decompress(open(path, 'rb').read())
        magic, ver, n, st, ox, oz, base, q, _ = struct.unpack_from('<IHHfiiffI', raw, 0)
        d = np.frombuffer(raw, '<i2', n * n, 32).reshape(n, n).astype(np.int64)
        return (ox, oz, n, st, base, q), np.cumsum(np.c_[np.cumsum(d[:, 0])[:, None], d[:, 1:]], axis=1)
    cache = {}
    def gat(xs, zs):                                         # 낮추기 전 땅 (쌍선형, 이웃 타일까지)
        out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
        for k in set(zip(tx.tolist(), tz.tolist())):
            m = (tx == k[0]) & (tz == k[1]); key = f'{k[0]}_{k[1]}'
            if key not in cache:
                try: cache[key] = read_tile(f'{indir}/{key}.bin')
                except FileNotFoundError: cache[key] = None
            if cache[key] is None: continue
            ox, oz, n, st, g = cache[key]
            fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st
            i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
            out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
        return out
    hlv = []
    import shutil
    os.makedirs(outdir, exist_ok=True); st_han = 0; han_above = 0; out_tiles = {}; total = 0
    st_n = st_in = st_out_bad = st_poly_in = 0; drops = []; edge_dh = []; ntile = 0; maxdec = 0.0; guard = []
    for k_, key in enumerate(idx['tiles']):
        src = f'{indir}/{key}.bin'
        tx_, tz_ = map(int, key.split('_'))
        hasd = DUN.intersects(box(tx_ * 1000 - 5, tz_ * 1000 - 5, tx_ * 1000 + 1005, tz_ * 1000 + 1005))
        if key not in W.files and not hasd:
            shutil.copyfile(src, f'{outdir}/{key}.bin'); out_tiles[key] = idx['tiles'][key]; total += idx['tiles'][key][0]; continue
        (ox, oz, n, stp, base, q), v0 = dec(src)
        g = base + v0 * q
        w = W[key].astype(np.float64) if key in W.files else np.full((n, n), np.nan); inpoly = np.isfinite(w); st_poly_in += int(inpoly.sum())
        X, Z = np.meshgrid(ox + np.arange(n) * stp, oz + np.arange(n) * stp)
        inside = inpoly.copy()
        if inside.any(): inside[inpoly] = shapely.contains_xy(R, X[inpoly], Z[inpoly])
        bed = np.where(inside, np.minimum(g, w - 0.5), g)
        cand = inside & ~ndimage.binary_erosion(inside, np.ones((5, 5), bool), border_value=0)
        ci, cj = np.nonzero(cand)
        if len(ci):
            px = X[ci, cj]; pz = Z[ci, cj]
            Bt = B.intersection(box(ox - 20, oz - 20, ox + 1000 + 20, oz + 1000 + 20))
            pts = shapely.points(px, pz)
            d = shapely.distance(Bt, pts) if not Bt.is_empty else np.full(len(px), np.inf)
            near = d < 3.0
            if near.any():
                ln = shapely.shortest_line(Bt, pts[near]); bp = np.array([np.asarray(l.coords)[0] for l in ln])
                bank = gat(bp[:, 0], bp[:, 1]); a, b = ci[near], cj[near]
                bank = np.where(np.isfinite(bank), bank, g[a, b])
                bed[a, b] = np.minimum(g[a, b], bank + (bed[a, b] - bank) * (d[near] / 3.0))
        # 한강 본류: 표준 단면 (기존 DTM 버림)
        hanm = inside.copy()
        if hanm.any(): hanm[inside] = shapely.contains_xy(HANP, X[inside], Z[inside])
        hanm &= w <= up - datum + 0.05                        # 한강 조각 안 지류 어귀 (수위가 보 위 한강보다 높음) 는 지류 규칙 (낮추기만, 3 m)
        if hanm.any():
            hlv.append(w[hanm])
            hi, hj = np.nonzero(hanm); dh = np.full(len(hi), 25.0)
            hc = hanm & ~ndimage.binary_erosion(inside, np.ones((11, 11), bool), border_value=0)
            sel = hc[hi, hj]
            if sel.any():
                Bt = B.intersection(box(ox - 40, oz - 40, ox + 1000 + 40, oz + 1000 + 40))
                if not Bt.is_empty: dh[sel] = shapely.distance(Bt, shapely.points(X[hi[sel], hj[sel]], Z[hi[sel], hj[sel]]))
            t = np.clip(dh / 20.0, 0, 1); t = t * t * (3 - 2 * t)
            bed[hi, hj] = w[hi, hj] - 0.5 - 3.5 * t
        # 안전장치: maxdrop 넘게 낮출 마디는 그대로 + 목록 (한강 본류 빼고)
        over = inside & ~hanm & (g - bed > maxdrop + 1e-6)
        if over.any():
            for a, b in zip(*np.nonzero(over)): guard.append((float(X[a, b]), float(Z[a, b]), float(g[a, b]), float(w[a, b]), float(g[a, b] - bed[a, b])))
            bed = np.where(over, g, bed)
        dmod = np.zeros_like(inside); dm = np.zeros_like(inside)
        if hasd:
            dm = shapely.contains_xy(DUN, X, Z) & ~inside
            if dm.any():
                dt = dm & shapely.contains_xy(DT, X, Z); im = dm & ~dt
                L = hlev(X)
                if np.isfinite(w).any():                       # 수면 = 가장 가까운 젖은 물길 마디 값 (없으면 관측소 보간)
                    _, (ii, jj) = ndimage.distance_transform_edt(~np.isfinite(w), return_indices=True); L = np.where(np.isfinite(w[ii, jj]), w[ii, jj], L)
                d1, _ = QT.query(np.c_[X[dm], Z[dm]], distance_upper_bound=15); sup = np.zeros_like(dm); sup[dm] = np.isfinite(d1)
                E = g - L; fx_ = dt & ~sup & (E > 9)
                dcnt['dunchi'] += int(dm.sum()); dcnt['islandKept'] += int(im.sum()); dcnt['ngiiSupportedKept'] += int((dt & sup).sum()); dcnt['plausibleKept'] += int((dt & ~sup & (E <= 9)).sum())
                nb_ = g.copy()
                if fx_.any():
                    fi, fj = np.nonzero(fx_); dk, ik = QT.query(np.c_[X[fi, fj], Z[fi, fj]], k=8, distance_upper_bound=60)
                    for a, b_, dd, ii_ in zip(fi, fj, dk, ik):
                        ok = np.isfinite(dd)
                        if ok.sum() >= 3: ww = 1 / np.maximum(dd[ok], 1) ** 2; nb_[a, b_] = min(np.sum(ww * QY[ii_[ok]]) / ww.sum(), g[a, b_]); dcnt['ngiiIdw'] += 1
                        else: nb_[a, b_] = min(L[a, b_] + 6.0, g[a, b_]); dcnt['stdPlate6'] += 1
                dR = ndimage.distance_transform_edt(~inside) * stp
                cap = L + 0.5 * dR; hc = dt & ~sup & (dR <= 10.01) & (nb_ > cap)
                dcnt['revetment12'] += int(hc.sum()); nb_ = np.where(hc, cap, nb_)
                dmod = dt & (nb_ < g - 1e-6); bed = np.where(dmod, nb_, bed)
                dE0.append((g - L)[dt]); dE1.append((nb_ - L)[dt])
        newv = np.where(inside | dmod, np.floor((bed - base) / q + 1e-9).astype(np.int64), v0)
        newv = np.where(hanm, newv, np.minimum(newv, v0))      # 낮추기만 (한강 본류 표준 단면은 그대로)
        ch = newv != v0
        st_han += int((ch & hanm).sum()); han_above += int((hanm & (base + newv * q > w + 1e-6)).sum())
        st_n += int(ch.sum()); st_in += int(inside.sum()); st_out_bad += int((ch & ~inside & ~dm).sum())
        if ch.any(): drops.append(((v0 - newv)[ch] * q)); ntile += 1
        sh = max(0, -int(newv.min())); nb = float(np.float32(base - sh * q)); vv = newv + sh
        assert vv.max() < 32767, key
        dec_ = (nb + vv * q) - (base + v0 * q)
        if (~(inside | dm)).any(): maxdec = max(maxdec, float(np.abs(dec_[~(inside | dm)]).max()))
        av = nb + vv * q
        if dm.any():
            for ax in (0, 1):
                p1 = np.diff(inside.astype(int), axis=ax) != 0
                sl = [slice(None)] * 2; sl[ax] = slice(0, -1); s0 = tuple(sl); sl[ax] = slice(1, None); s1 = tuple(sl)
                pm = p1 & (dm[s0] | dm[s1])
                if pm.any():
                    gp0 = np.where(inside, bed, g)              # 전 = 물길만 낮춘 땅
                    dS0.append(np.abs(gp0[s1] - gp0[s0])[pm]); dS1.append(np.abs(av[s1] - av[s0])[pm])
        for ax in (0, 1):                                     # 둑 칸: R 경계를 가로지르는 4 이웃 마디 높이차
            p1 = np.diff(inside.astype(int), axis=ax) != 0
            if p1.any():
                sl = [slice(None)] * 2; sl[ax] = slice(0, -1); s0 = tuple(sl); sl[ax] = slice(1, None); s1 = tuple(sl)
                edge_dh.append(np.abs(av[s1] - av[s0])[p1])
        dd = vv.copy(); dd[:, 1:] = vv[:, 1:] - vv[:, :-1]; dd[1:, 0] = vv[1:, 0] - vv[:-1, 0]
        raw = struct.pack('<IHHfiiffI', 0x44524753, 1, n, float(stp), ox, oz, nb, Q, 0) + dd.astype('<i2').tobytes()
        gz_ = gzip.compress(raw, 9, mtime=0)
        with open(f'{outdir}/{key}.bin', 'wb') as fh: fh.write(gz_)
        out_tiles[key] = [len(gz_), hashlib.md5(gz_).hexdigest()[:8], round(float(av.min()), 1), round(float(av.max()), 1)]; total += len(gz_)
        if k_ % 400 == 0: log('riverbed tile', k_, len(idx['tiles']))
    dr = np.concatenate(drops) if drops else np.zeros(1); eh = np.concatenate(edge_dh) if edge_dh else np.zeros(1)
    # 안전장치 마디를 무리로 (8 m 이음)
    gl = []
    if guard:
        G = np.array(guard); t = cKDTree(G[:, :2]); pr = t.query_pairs(8, output_type='ndarray')
        import scipy.sparse as sp, scipy.sparse.csgraph as cg
        A = sp.coo_matrix((np.ones(len(pr)), (pr[:, 0], pr[:, 1])) if len(pr) else ([], ([], [])), shape=(len(G), len(G)))
        nc, lab = cg.connected_components(A, directed=False)
        for c in range(nc):
            q_ = G[lab == c]; i = int(np.argmax(q_[:, 4]))
            gl.append({'nodes': int(len(q_)), 'maxWouldDrop_m': round(float(q_[i, 4]), 1), 'lat': round(ORIGIN[0] - q_[i, 1] / KZ, 5), 'lon': round(ORIGIN[1] + q_[i, 0] / KX, 5),
                       'x': round(float(q_[i, 0])), 'z': round(float(q_[i, 1])), 'ground_y': round(float(q_[i, 2]), 2), 'water_y': round(float(q_[i, 3]), 2)})
        gl.sort(key=lambda c: -c['nodes'])
    # 한강 R 의 섬 (R 구멍) 목록
    from shapely.geometry import Polygon as _P
    isl = []
    for part in getattr(R, 'geoms', [R]):
        if part.area < 1e6: continue
        for ring in part.interiors:
            h = _P(ring)
            if h.area < 2000: continue
            c = h.representative_point(); gy = gat(np.array([c.x]), np.array([c.y]))[0]
            isl.append({'lat': round(ORIGIN[0] - c.y / KZ, 5), 'lon': round(ORIGIN[1] + c.x / KX, 5), 'area_m2': round(h.area), 'ground_y': round(float(gy), 2)})
    isl.sort(key=lambda d: -d['area_m2'])
    hl_ = np.concatenate(hlv) if hlv else np.zeros(1)
    cat = lambda L_: np.concatenate(L_) if L_ else np.zeros(1)
    e0, e1, s0_, s1_ = cat(dE0), cat(dE1), cat(dS0), cat(dS1)
    fE = lambda a: {'p50': round(float(np.median(a)), 2), 'p90': round(float(np.percentile(a, 90)), 2), 'max': round(float(a.max()), 1), 'gt9': int((a > 9).sum()), 'gt12': int((a > 12).sum())}
    fS = lambda a: {'p50': round(float(np.median(a)), 2), 'p90': round(float(np.percentile(a, 90)), 2), 'max': round(float(a.max()), 1), 'gt6': int((a > 6).sum()), 'n': int(len(a))}
    rep_d = {'counts': dcnt, 'dunchiMinusWater_before': fE(e0), 'dunchiMinusWater_after': fE(e1), 'waterEdgeStep_before': fS(s0_), 'waterEdgeStep_after': fS(s1_), 'shareRulePieces': isl_rep}
    rep = {'dunchi': rep_d, 'hanLevel_y': [round(float(hl_.min()), 3), round(float(hl_.max()), 3)], 'hanNodesChanged': st_han, 'hanWetNodesAboveWater': han_above, 'islands': isl, 'riverPolygonNodes': st_poly_in, 'wetChannelNodes': st_in, 'tilesChanged': ntile, 'nodesChanged': st_n, 'nodesChangedOutsideTarget': st_out_bad, 'maxAbsChangeOutside_m': round(maxdec, 6),
           'drop_m': {'p50': round(float(np.median(dr)), 2), 'p90': round(float(np.percentile(dr, 90)), 2), 'max': round(float(dr.max()), 2)},
           'bankStep5m_m': {'p50': round(float(np.median(eh)), 2), 'p90': round(float(np.percentile(eh, 90)), 2), 'max': round(float(eh.max()), 2)},
           'guardNodes': len(guard), 'guardClusters': len(gl), 'guard': gl, 'water': wl, 'waterMd5': wmd5}
    idx['tiles'] = out_tiles; idx['builtAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
    idx['src'] += ' · 하천 바닥: inferred — 1:5,000 실폭하천 면 ∩ 환경부 토지피복 711·712 (젖은 물길) 안 min(땅, 수면 − 0.5), 가장자리 3 m 경사, 3 m 넘게는 안 낮춤 · 한강 본류: 표준 단면 (가장자리 수위 − 0.5, 20 m 안쪽부터 수위 − 4) (수면: 구조물 세션 water_level.npz) — dtm.py riverbed'
    idx.setdefault('inferred', []).append({'what': '하천 바닥 (inferred)', 'rule': 'inside NGII 1:5,000 E001 river polygons ∩ ME land cover 711/712 only: bed = min(ground, water − 0.5); 3 m inner edge ramp from bank ground; nodes that would drop > 3 m left as is; outside untouched',
                                           'water': wl, 'waterMd5': wmd5, 'nodes': st_n, 'tiles': sorted(k for k in out_tiles if k in W.files)})
    idx['inferred'].append({'what': '한강 바닥 표준 단면 (inferred)', 'rule': 'Han main channel (fixed public pool levels) inside R: existing DTM discarded; bed = level − 0.5 at the edge, smooth to level − 4 by 20 m inward, level − 4 inside',
                            'level_y': rep['hanLevel_y'], 'nodes': st_han})
    idx['inferred'].append({'what': '한강 둔치·호안 (inferred)', 'rule': 'Han floodplain (Han polygons − wet channel, OSM islands kept): nodes > water + 9 m with no NGII point within 15 m → IDW of NGII points (≥3 within 60 m) or water + 6 m; unsupported nodes within 10 m of water capped at 1:2 revetment; lower only',
                            'counts': dcnt})
    idx['src'] += ' · 한강 둔치: NGII 없는 터무니 마디만 보간·표준 판, 물가 1:2 호안 (inferred)'
    json.dump(idx, open(f'{outdir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    json.dump(rep, open(f'{outdir}/riverbed-report.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    log('riverbed', json.dumps({k: v for k, v in rep.items() if k not in ('guard', 'islands', 'dunchi')}, ensure_ascii=False), 'MB', round(total / 1048576, 1))

def publish(src, dst='public/seoul-ground'):
    """새 잠금 규칙 (2026-12-11): 타일 파일마다 원자적으로 덮고, index.json 을 맨 끝에, 새 목록에 없는 타일만 마지막에 지움.
    실행: RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm.py publish <src>"""
    sys.path.insert(0, 'scripts/render'); from atomic_write import atomic_copy
    idx = json.load(open(f'{src}/index.json', encoding='utf8')); keys = set(idx['tiles'])
    for k in sorted(keys): atomic_copy(f'{src}/{k}.bin', f'{dst}/{k}.bin')
    atomic_copy(f'{src}/index.json', f'{dst}/index.json')
    stale = [f for f in os.listdir(dst) if f.endswith('.bin') and f[:-4] not in keys]
    for f in stale: os.remove(f'{dst}/{f}')
    log('published', len(keys), 'tiles + index, removed stale', len(stale))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'prep': prep()
    elif cmd == 'tiles': tiles(sys.argv[2])
    elif cmd == 'cfilter': cfilter()
    elif cmd == 'publish': publish(sys.argv[2])
    elif cmd == 'hdfit': hdfit(sys.argv[2], sys.argv[3])
    elif cmd == 'riverbed': riverbed(sys.argv[2], sys.argv[3], *sys.argv[4:])
