# 서울 땅 v3 (terrain-core, 2026-12-14) — TIN + σ 흐림 대신 "자료 제약 + 꺾임선을 지키는 매끈함 최소화" (docs/terrain/PLAN.md §3)
#  5 m 격자 h 에 대한 희소 최소제곱:
#    Σ w_d (bilinear(h, p) − z_d)²            자료: 정밀도로지도 지상 노면(HD) ≫ 표고점 > 등고선 꼭짓점, 자료 먼 곳만 GLO-30(+치우침) 약한 사전값
#  + Σ (1/τ2²) (2차 차분)²  + Σ (1/τ1²) (1차 차분)²   박판(곡률) + 약한 막(장력). 흐림 없음.
#    옹벽(N3L_F0040000)을 가로지르는 1·2차 차분은 지움(땅이 끊김), 법면 상·하단(F0030000)·제방(C0050000)을 가로지르는 2차 차분은 지움(꺾임).
#  HD 링크는 로버스트하게: 둘레 땅과 1 m 넘게 다른 링크(램프·고가 접속·지하차도 경사로)는 빼고 "거리 높이" 땅을 만든다 (도랑·둑은 cuts·구조물 몫).
#  블록: 1 km 칸을 PAD 덧대 풀고 가운데만 씀 → 덧댐 띠에서 이웃 블록과 무게 섞어 한 장의 격자 (경계 턱 0).
#  python -I -X utf8 scripts/seoul/terrain/dtm2.py window <x0> <z0> <x1> <z1> <out.npz>      시험 창 (전후 비교용)
import sys, os, json, math, time
import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(__file__))
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); os.chdir(ROOT)
WORK = 'data/seoul/ground/work'; C5K = f'{WORK}/c5k'
X0, Z0, X1, Z1 = -32000, -30000, 12000, 20000; GSTEP = 10; DATUM = 29.24; STEP = 5.0
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)

# ── 무게 (σ, m) — PLAN §3. 바꾸면 로그에 근거를 적는다
SIG_HD, SIG_SPOT, SIG_CONT = float(os.environ.get('DTM_SHD', 0.05)), float(os.environ.get('DTM_SSPOT', 0.1)), float(os.environ.get('DTM_SCONT', 0.4))     # 표고점 σ = 1:5,000 표고점 정확도 (±0.3 m, 오케스트레이터 2026-12-14) — 0.1 은 점 잡음을 땅에 새김
TAU2, TAU1 = float(os.environ.get('DTM_TAU2', 0.4)), float(os.environ.get('DTM_TAU1', 12.0))           # 2차 차분(5 m 간격) 0.4 m, 1차 차분 12 m (자료 없는 곳은 τ 와 상관없이 곡률 최소 = 물결 없음)
SIG_PRIOR_FAR = 1.5               # 자료(NGII·HD) 200 m 넘게 먼 곳의 GLO-30 사전값
ROAD_LIFT = 0.10                  # 런타임 찻길 = 땅 + 0.10 (INV-6, hdroads dims.json) → 땅은 HD 노면 − 0.10 에 맞춤
HD_LINK_DROP = 1.0                # 둘레 땅과 링크 중앙 잔차가 이보다 크면 뺌 (램프·접속부)

_cache = {}
def pts():
    if 'p' not in _cache:
        P = np.load(f'{WORK}/ngii_pts.npz'); dk = ~np.load(f'{WORK}/ngii_drop.npy')          # prep3: 건물·교량·입체교차 면 안, HD 차로 3 m 안 표고점 빼기
        _cache['p'] = (P['x'][dk].astype(np.float64), P['z'][dk].astype(np.float64), P['h'][dk].astype(np.float64), P['kind'][dk])
        _cache['pt'] = cKDTree(np.c_[_cache['p'][0], _cache['p'][1]])
        H = np.load(f'{WORK}/hdmap_pts.npz'); keep = H['sk'] != 1
        _cache['hd'] = (H['x'][keep].astype(np.float64), H['z'][keep].astype(np.float64), H['h'][keep].astype(np.float64) - ROAD_LIFT, H['lid'][keep])
        _cache['ht'] = cKDTree(np.c_[_cache['hd'][0], _cache['hd'][1]])
        _cache['kerb'] = kerb_pts(H, keep)
        # 덮임 근거: 터널·교량·입체교차 면(비트 1·2·4), 건물 면(비트 8)은 그 차로가 1:5,000 도로 면 밖일 때만 (건물 외곽이 도로에 잘못 겹친 자료 막기)
        if os.path.exists(f'{WORK}/hd_cover_bits.npy'):
            bt = np.load(f'{WORK}/hd_cover_bits.npy'); ir = np.load(f'{WORK}/hd_inroad.npy') if os.path.exists(f'{WORK}/hd_inroad.npy') else np.zeros(len(bt), bool)
            _cache['hdcov'] = (((bt & 7) > 0) | (((bt & 8) > 0) & ~ir))[keep]
            _cache['bits'] = bt[keep]
        else: _cache['hdcov'] = np.load(f'{WORK}/hd_cover.npy')[keep] if os.path.exists(f'{WORK}/hd_cover.npy') else np.zeros(int(keep.sum()), bool)
        _cache['st'] = cKDTree(np.c_[H['x'][~keep], H['z'][~keep]]) if (~keep).any() else None
        _cache['G'] = np.load(f'{WORK}/ground.npy', mmap_mode='r'); _cache['R50'] = np.load(f'{WORK}/ngii_bias50_w.npy' if os.path.exists(f'{WORK}/ngii_bias50_w.npy') else f'{WORK}/ngii_bias50.npy')   # 치우침: ±6 m 로 자르고 NGII 자료 300 m 밖부터 1.5 km 까지 0 으로 (2026-12-14: 방화대교 북쪽 고양 강가에 +21 m 가 밖으로 늘어나 절벽)
        _cache['WD'] = np.load(f'{WORK}/water_drop.npz') if os.path.exists(f'{WORK}/water_drop.npz') else None   # 2026-12-14 waterthin.py: 찻길 위·수위 틀림·좁은 물 마디 뺌 (규칙 A/B/C, refs/terrain/core/water-drop.json)
        _cache['D90'] = np.load(f'{WORK}/dem90_10m.npy') if os.path.exists(f'{WORK}/dem90_10m.npy') and os.environ.get('DTM_DEM90') else None   # (2026-12-14 오케스트레이터) 서울 밖은 GLO 그대로 — DEM90 사전값은 끔 (DTM_DEM90=1 = 시험용), DEM90 은 30 m 넘는 오류 확인용만
        _cache['W'] = np.load(RIVER_WL)                     # 물 = terrain-river 수위 (E0032111 수면 면 ∪ 호소 ∪ …, 한강 HRFCO 관리 수위)
        _cache['pano'] = pano_pts()
    return _cache

PANO_AREAS = ('yangjae',)          # 고도가 실제 값인 거리뷰 구역만 (residence 고도는 상수라 뺌)
PANO_OFF = 25.704                  # 지상 파노 고도 − HD 노면 Z 가운데값 (양재 92 곳, IQR 25.48–26.00) — yangjae.json floorAbs.offset
SIG_PANO = 0.35
RIVER_WL = os.environ.get('DTM_WL', 'data/seoul/ground/river/water_level.npz')   # terrain-river 산출 (읽기만): '<tx>_<tz>' 201×201, y = 고도 − 29.24, 물 밖 NaN
def water_window(gx0, gz0, nx, nz, narrow=False):
    """창 격자의 물 수위 (정표고, 물 밖 NaN) — 타일 배열을 마디 번호로 이어 붙임"""
    W = pts()['W']; out = np.full((nz, nx), np.nan)
    if os.environ.get('DTM_NOWATER'): return out   # 실험용: 물 마디 끔
    i0 = int(round(gx0 / STEP)); j0 = int(round(gz0 / STEP)); N = int(1000 / STEP)
    for tz in range(math.floor(gz0 / 1000), math.floor((gz0 + (nz - 1) * STEP) / 1000) + 1):
        for tx in range(math.floor(gx0 / 1000), math.floor((gx0 + (nx - 1) * STEP) / 1000) + 1):
            k = f'{tx}_{tz}'
            if k not in W.files: continue
            a = W[k]; ti = tx * N - i0; tj = tz * N - j0
            WD = pts()['WD']
            if WD is not None and k in WD.files: a = np.where(WD[k], np.nan, a)
            nk = 'narrow' + k   # (2026-12-14 terrain-river 제안·합의) 폭 < 10 m 물: 같음 제약 대신 한쪽 '땅 ≤ 수위 − 0.2'
            if nk in W.files: a = np.where(W[nk], a, np.nan) if narrow else np.where(W[nk], np.nan, a)
            elif narrow: a = np.full_like(a, np.nan)
            si0, sj0 = max(0, -ti), max(0, -tj); si1, sj1 = min(N + 1, nx - ti), min(N + 1, nz - tj)
            if si1 <= si0 or sj1 <= sj0: continue
            out[tj + sj0:tj + sj1, ti + si0:ti + si1] = a[sj0:sj1, si0:si1]
    return out + DATUM

SIG_KERB = float(os.environ.get('DTM_SKERB', 0.12))
def kerb_pts(H, keep):
    """보도 자리 약한 자료 (T3, 2026-12-14 inferred): HD C3 Type 4(지상 연석) 꼭짓점마다 가장 가까운 지상 차로(0.8–8 m) 반대쪽 1.5·3·4.5 m 에
    목표 = 차로 노면 − ROAD_LIFT − 0.02·거리(가로 경사). 런타임 보도 = 땅 + 0.26 이므로 보도 윗면이 차도보다 0.16 m 높게 (보도 설치 및 관리 지침 연석 15–25 cm).
    교량·고가·터널 HD 30 m 안은 뺌. → (x, z, 목표 정표고)"""
    C = H['c3']; k = C[:, 2] == 4; cx, cz = C[k, 0].astype(np.float64), C[k, 1].astype(np.float64)
    hx, hz, hh = H['x'][keep].astype(np.float64), H['z'][keep].astype(np.float64), H['h'][keep].astype(np.float64)
    t = cKDTree(np.c_[hx, hz]); dd, j = t.query(np.c_[cx, cz], distance_upper_bound=8)
    ok = np.isfinite(dd) & (dd > 0.8)
    if (~keep).any():
        ds = cKDTree(np.c_[H['x'][~keep], H['z'][~keep]]).query(np.c_[cx, cz], distance_upper_bound=30)[0]; ok &= ~np.isfinite(ds)
    if (os.environ.get('DTM_KERBDECK') or os.environ.get('DTM_DECKFREE')) and os.path.exists(f'{WORK}/hd_cover_bits.npy'):   # (r7b) 가장 가까운 차로가 교량·고가·터널 면(비트 1·2·4)이면 뺌 — 다리 위 연석이 다리 밑 땅을 노면까지 올리던 것 (deckburied.py)
        cv = (np.load(f'{WORK}/hd_cover_bits.npy')[keep] & 7) > 0; jj = np.where(ok, j, 0); ok &= ~cv[np.minimum(jj, len(cv) - 1)]
    cx, cz, dd, j = cx[ok], cz[ok], dd[ok], j[ok]; ux, uz = (cx - hx[j]) / dd, (cz - hz[j]) / dd
    # (2026-12-14 r6 감사, 오케스트레이터) 연석 차로 높이가 둘레 30 m NGII 자료(등고선·표고점) 범위 ±1.5 m 안일 때만 — 잘못된 HD Z (예 (−212, 2722) 링크 55930…: HD 64–69 m, NGII 16–20 m)
    #  로 보도 약한 자료가 땅을 46 m 들어 올리던 것. 30 m 안에 NGII 가 없으면 HD 를 믿음
    if 'pt' in _cache and not os.environ.get('DTM_KERBOLD'):   # DTM_KERBOLD = 실험용 옛 판
        PX, PZ, PH, _ = _cache['p']; lv = hh[j] - ROAD_LIFT; good = np.ones(len(cx), bool)
        for q, l in enumerate(_cache['pt'].query_ball_point(np.c_[cx, cz], 30.0)):
            if l:
                v = PH[l]
                if lv[q] < v.min() - 1.5 or lv[q] > v.max() + 1.5: good[q] = False
        _cache['kerbRejected'] = int((~good).sum()); cx, cz, dd, j, ux, uz = cx[good], cz[good], dd[good], j[good], ux[good], uz[good]
    X, Z, Y = [], [], []
    for o in (1.5, 3.0, 4.5):
        X.append(cx + ux * o); Z.append(cz + uz * o); Y.append(hh[j] - ROAD_LIFT - 0.02 * dd)
    return np.concatenate(X), np.concatenate(Z), np.concatenate(Y)

def pano_pts():
    """거리뷰 파노 고도 → 노면 정표고 (posefix 적용). 둘레 8 m 안에 HD 가 있으면 안 씀 (HD 가 이김). → (x, z, 땅 높이 = 노면 − ROAD_LIFT)"""
    O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574; X, Z, Y = [], [], []
    for area in PANO_AREAS:
        try: C = json.load(open(f'refs/roadview/{area}/captures.json', encoding='utf8'))
        except FileNotFoundError: continue
        try: pf = json.load(open(f'refs/roadview/{area}/posefix.json', encoding='utf8'))
        except FileNotFoundError: pf = {}
        for e in (C.values() if isinstance(C, dict) else C):
            if not isinstance(e, dict) or not e.get('altitude'): continue
            x = (e['lon'] - O[1]) * KX; z = -(e['lat'] - O[0]) * KZ; k = next((q for q in pf if e['id'].startswith(q)), None)
            if k: x += pf[k].get('dx', 0); z += pf[k].get('dz', 0)
            X.append(x); Z.append(z); Y.append(e['altitude'] - PANO_OFF - ROAD_LIFT)
    return np.array(X), np.array(Z), np.array(Y)

def replica_trenches():
    """복제 구역 명세의 지하차도(터널 + 램프) 발자국 → shapely 면. 그 안의 NGII·HD·파노·옹벽은 안 씀: 땅은 둘레 거리 높이(덮개)로 잇고,
    도랑은 런타임 cuts.ts 가 판다 (ground=3d 에서 바닥 = floorAbs). 명세 점 [x, z, depth, 반폭, floorAbs]."""
    if 'trench' in _cache: return _cache['trench']
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    import glob
    geoms = []
    for f in glob.glob('public/replica/*.json'):
        if f.replace('\\', '/').count('.') > 1: continue                     # 부분 파일(yangjae.roads.json 등)·백업 빼고 본 명세만
        try: spec = json.load(open(f, encoding='utf8'))
        except Exception: continue
        for u in spec.get('underpass', []) or []:
            for line in [u.get('tunnel', [])] + [r.get('line', []) for r in u.get('ramps', [])]:
                if len(line) < 2: continue
                hw = max(float(p[3]) for p in line) + 1.0
                geoms.append(LineString([(p[0], p[1]) for p in line]).buffer(hw, cap_style=2))
    _cache['trench'] = unary_union(geoms) if geoms else None
    return _cache['trench']

def breaklines():
    """→ (walls, kinks): 지도 좌표 선분 배열 (M,4) [x0 z0 x1 z1]. 옹벽 = 끊김, 법면·제방 = 꺾임. 캐시 work/breaklines.npz"""
    f = f'{WORK}/breaklines.npz'
    if os.path.exists(f):
        B = np.load(f)
        if 'wall2' in B.files: _cache['wall2'] = B['wall2']          # 양쪽에 자료가 있는 옹벽만 끊음 (prep3)
        return B['walls'], B['kinks']
    from shp import read_shp
    from pyproj import Transformer
    tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
    ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
    def segs(code):
        _, recs = read_shp(f'{C5K}/{code}.shp'); out = []
        for rec in recs:
            if not rec: continue
            for P, _ in rec:
                if len(P) < 2: continue
                lon, lat = tr.transform(P[:, 0], P[:, 1]); q = np.c_[(np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ]
                out.append(np.c_[q[:-1], q[1:]])
        return np.concatenate(out).astype(np.float32)
    walls = segs('N3L_F0040000'); kinks = np.concatenate([segs('N3L_F0030000'), segs('N3L_C0050000')])
    np.savez(f, walls=walls, kinks=kinks); log('breaklines walls', len(walls), 'kinks', len(kinks)); return walls, kinks

def cut_edges(seg, gx0, gz0, nx, nz):
    """선분이 가로지르는 격자 이음 표시: cx[j,i] = 마디 (i,j)-(i+1,j) 사이가 끊김, cz[j,i] = (i,j)-(i,j+1)"""
    cx = np.zeros((nz, nx), bool); cz = np.zeros((nz, nx), bool)
    if not len(seg): return cx, cz
    a = (seg[:, :2] - [gx0, gz0]) / STEP; b = (seg[:, 2:] - [gx0, gz0]) / STEP
    m = ((np.minimum(a[:, 0], b[:, 0]) < nx) & (np.maximum(a[:, 0], b[:, 0]) > -1) & (np.minimum(a[:, 1], b[:, 1]) < nz) & (np.maximum(a[:, 1], b[:, 1]) > -1))
    a, b = a[m], b[m]
    for (ax, az), (bx, bz) in zip(a, b):
        # 수평 격자선 z = k 가로지름 → x 방향 이음 (floor(x), k) 끊김
        if az != bz:
            for k in range(int(math.ceil(min(az, bz))), int(math.floor(max(az, bz))) + 1):
                if not (0 <= k < nz): continue
                t = (k - az) / (bz - az); x = ax + (bx - ax) * t; i = int(math.floor(x))
                if 0 <= i < nx - 1: cx[k, i] = True
        if ax != bx:
            for k in range(int(math.ceil(min(ax, bx))), int(math.floor(max(ax, bx))) + 1):
                if not (0 <= k < nx): continue
                t = (k - ax) / (bx - ax); z = az + (bz - az) * t; j = int(math.floor(z))
                if 0 <= j < nz - 1: cz[j, k] = True
    return cx, cz

def bilinear_rows(px, pz, gx0, gz0, nx, nz):
    fx = (px - gx0) / STEP; fz = (pz - gz0) / STEP
    i = np.clip(np.floor(fx).astype(np.int64), 0, nx - 2); j = np.clip(np.floor(fz).astype(np.int64), 0, nz - 2); u = fx - i; v = fz - j
    r = np.repeat(np.arange(len(px)), 4)
    c = np.stack([j * nx + i, j * nx + i + 1, (j + 1) * nx + i, (j + 1) * nx + i + 1], 1).ravel()
    w = np.stack([(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], 1).ravel()
    return sparse.csr_matrix((w, (r, c)), shape=(len(px), nx * nz))

WALL_KEEP = float(os.environ.get('DTM_WALL', 0.03))                 # 옹벽을 가로지르는 이음은 끊지 않고 이만큼만 남김 (옹벽에 둘러싸인 마당이 자료 없이 떠돌지 않게)
KINK_KEEP = 0.05                  # 법면·제방 선을 가로지르는 2차 차분

def reg_matrix(nx, nz, wcx, wcz, kcx, kcz):
    """정규화 행렬 Rᵀ R (박판 + 막). 옹벽·꺾임선을 가로지르는 차분은 무게를 줄임"""
    N = nx * nz; idx = np.arange(N).reshape(nz, nx); rows = []
    def op(cols_w, wt, scale):
        wt = wt.ravel(); n = len(wt)
        r = np.repeat(np.arange(n), len(cols_w)); c = np.stack([ci.ravel() for ci, _ in cols_w], 1).ravel()
        w = (np.array([cw for _, cw in cols_w])[None, :] * (wt * scale)[:, None]).ravel()
        rows.append(sparse.csr_matrix((w, (r, c)), shape=(n, N)))
    K = lambda m, keep: np.where(m, keep, 1.0)
    # 1차 (막): 옹벽만
    op([(idx[:, :-1], -1), (idx[:, 1:], 1)], K(wcx[:, :-1], WALL_KEEP), 1 / TAU1)
    op([(idx[:-1, :], -1), (idx[1:, :], 1)], K(wcz[:-1, :], WALL_KEEP), 1 / TAU1)
    # 2차 (박판): xx, zz, xz(×√2) — 옹벽은 WALL_KEEP, 법면·제방은 KINK_KEEP (작은 쪽)
    def w2(wm, km): return np.minimum(K(wm, WALL_KEEP), K(km, KINK_KEEP))
    op([(idx[:, :-2], 1), (idx[:, 1:-1], -2), (idx[:, 2:], 1)], w2(wcx[:, :-2] | wcx[:, 1:-1], kcx[:, :-2] | kcx[:, 1:-1]), 1 / TAU2)
    op([(idx[:-2, :], 1), (idx[1:-1, :], -2), (idx[2:, :], 1)], w2(wcz[:-2, :] | wcz[1:-1, :], kcz[:-2, :] | kcz[1:-1, :]), 1 / TAU2)
    op([(idx[:-1, :-1], 1), (idx[:-1, 1:], -1), (idx[1:, :-1], -1), (idx[1:, 1:], 1)],
       w2(wcx[:-1, :-1] | wcx[1:, :-1] | wcz[:-1, :-1] | wcz[:-1, 1:], kcx[:-1, :-1] | kcx[1:, :-1] | kcz[:-1, :-1] | kcz[:-1, 1:]), math.sqrt(2) / TAU2)
    R = sparse.vstack(rows).tocsr()
    return (R.T @ R).tocsc()

def glo_prior(X, Z):
    c = pts(); G = c['G']; R50 = c['R50']
    g = ndimage.map_coordinates(np.asarray(G[max(0, int((Z.min() - Z0) / GSTEP) - 2):int((Z.max() - Z0) / GSTEP) + 3, max(0, int((X.min() - X0) / GSTEP) - 2):int((X.max() - X0) / GSTEP) + 3]),
                                [(Z - Z0) / GSTEP - max(0, int((Z.min() - Z0) / GSTEP) - 2), (X - X0) / GSTEP - max(0, int((X.min() - X0) / GSTEP) - 2)], order=1, mode='nearest')
    p = g + ndimage.map_coordinates(R50, [(Z - Z0) / 50, (X - X0) / 50], order=1, mode='nearest')
    D90 = c.get('D90')
    if D90 is not None:   # (2026-12-14 오케스트레이터) GLO(+치우침)가 NGII 90 m DEM 보다 5 m 넘게 낮은 곳은 DEM90 을 약한 사전값으로 (서울 경계 밖 GLO 구덩이)
        d = ndimage.map_coordinates(D90, [(Z - Z0) / GSTEP, (X - X0) / GSTEP], order=1, mode='nearest', cval=np.nan)
        p = np.where(np.isfinite(d) & (p < d - 5), d, p)
    return p

def amg_solve(M, b, x0, tol=1e-10):
    """대칭 양정치 M h = b: pyamg 매끈 집적(SA) 다중격자를 앞처리로 한 켤레 기울기 (직접 풀이보다 수십 배 빠름). 상대 잔차 tol"""
    import pyamg
    ml = pyamg.smoothed_aggregation_solver(M, symmetry='symmetric', strength=('symmetric', {'theta': 0.0}), max_coarse=2000,
                                           presmoother=('gauss_seidel', {'sweep': 'symmetric', 'iterations': 2}), postsmoother=('gauss_seidel', {'sweep': 'symmetric', 'iterations': 2}))
    res = []
    x = ml.solve(b, x0=x0, tol=tol, accel='cg', maxiter=400, residuals=res)
    STATS.append(len(res))
    return x
STATS = []

def solve_window(gx0, gz0, nx, nz, report=None):
    """격자 원점 (gx0, gz0), nx×nz 마디 (STEP) 를 풀어 고도(정표고) 격자를 돌려줌"""
    c = pts(); px, pz, ph, pk = c['p']; hx, hz, hh, hl = c['hd']
    x1 = gx0 + (nx - 1) * STEP; z1 = gz0 + (nz - 1) * STEP
    sel = np.asarray(c['pt'].query_ball_point([(gx0 + x1) / 2, (gz0 + z1) / 2], r=math.hypot(x1 - gx0, z1 - gz0) / 2 + 5), dtype=np.int64)
    sel = sel[(px[sel] >= gx0) & (px[sel] <= x1) & (pz[sel] >= gz0) & (pz[sel] <= z1)]
    hs = np.asarray(c['ht'].query_ball_point([(gx0 + x1) / 2, (gz0 + z1) / 2], r=math.hypot(x1 - gx0, z1 - gz0) / 2 + 5), dtype=np.int64)
    hs = hs[(hx[hs] >= gx0) & (hx[hs] <= x1) & (hz[hs] >= gz0) & (hz[hs] <= z1)]
    TR = replica_trenches()
    if TR is not None and TR.intersects(__import__('shapely').geometry.box(gx0, gz0, x1, z1)):
        import shapely
        sel = sel[~shapely.contains_xy(TR, px[sel], pz[sel])]; hs = hs[~shapely.contains_xy(TR, hx[hs], hz[hs])]
    X, Z = np.meshgrid(gx0 + np.arange(nx) * STEP, gz0 + np.arange(nz) * STEP)
    # 물: 등고선·HD 없음, 사전값(GLO 수면+치우침)을 조금 세게 (최종 모양은 terrain-river)
    wl = water_window(gx0, gz0, nx, nz); wet = np.isfinite(wl)
    prior = np.where(wet, wl, glo_prior(X, Z))
    # 사전값 무게: 자료(NGII·HD) 까지 거리 60 → 200 m 에서 0 → 1/σ²
    allp = np.r_[np.c_[px[sel], pz[sel]], np.c_[hx[hs], hz[hs]]]
    dist = cKDTree(allp).query(np.c_[X.ravel(), Z.ravel()], distance_upper_bound=400)[0].reshape(X.shape) if len(allp) else np.full(X.shape, np.inf)
    t = np.clip((dist - 60) / 140, 0, 1); t = t * t * (3 - 2 * t)
    wp = (t / SIG_PRIOR_FAR ** 2 + 1e-4) * (~wet) + wet * (1 / 0.1 ** 2)          # 물 마디 = 수면 (바닥은 terrain-river)
    walls, kinks = breaklines()
    walls = walls[_cache['wall2']] if 'wall2' in _cache else walls
    if TR is not None and len(walls):
        import shapely
        bw = shapely.box(gx0, gz0, x1, z1)
        if TR.intersects(bw):
            mid = (walls[:, :2] + walls[:, 2:]) / 2; walls = walls[~shapely.contains_xy(TR.buffer(1.0), mid[:, 0], mid[:, 1])]
    wcx, wcz = cut_edges(walls, gx0, gz0, nx, nz); kcx, kcz = cut_edges(kinks, gx0, gz0, nx, nz)
    Rg = reg_matrix(nx, nz, wcx, wcz, kcx, kcz)
    An = bilinear_rows(px[sel], pz[sel], gx0, gz0, nx, nz); wn = np.where(pk[sel] == 1, 1 / SIG_SPOT ** 2, 1 / SIG_CONT ** 2)
    zn = ph[sel]
    # 물 위 NGII 점은 안 씀 (둑 사이를 잇지 않게)
    nw = ~wet[np.clip(np.round((pz[sel] - gz0) / STEP).astype(int), 0, nz - 1), np.clip(np.round((px[sel] - gx0) / STEP).astype(int), 0, nx - 1)]
    wn = wn * nw
    Ah = bilinear_rows(hx[hs], hz[hs], gx0, gz0, nx, nz); lid = hl[hs]
    qx, qz, qy = c['pano']; qs = np.flatnonzero((qx >= gx0) & (qx <= x1) & (qz >= gz0) & (qz <= z1))
    if len(qs):
        dq = c['ht'].query(np.c_[qx[qs], qz[qs]], distance_upper_bound=8)[0]; qs = qs[~np.isfinite(dq)]
    if len(qs) and TR is not None:
        import shapely; qs = qs[~shapely.contains_xy(TR, qx[qs], qz[qs])]
    Aq = bilinear_rows(qx[qs], qz[qs], gx0, gz0, nx, nz) if len(qs) else None; wq = np.full(len(qs), 1 / SIG_PANO ** 2)
    base = Rg + sparse.diags(wp.ravel())
    rhs0 = wp.ravel() * prior.ravel()
    kx, kz, ky = c['kerb']; ks = np.flatnonzero((kx >= gx0) & (kx <= x1) & (kz >= gz0) & (kz <= z1))
    if TR is not None and len(ks):
        import shapely; ks = ks[~shapely.contains_xy(TR, kx[ks], kz[ks])]
    KK = [None, None, bool(os.environ.get('DTM_KERBOLD'))]   # 보도 약한 자료 항 (행렬, 오른쪽, 켬) — (2026-12-14) HD 링크 판정(1차 풀이) 뒤에 켬: 1차에 넣으면 잘못된 HD Z 를 따라 땅이 들려 그 링크가 안 걸러짐
    if len(ks):
        Ak = bilinear_rows(kx[ks], kz[ks], gx0, gz0, nx, nz); wk = np.full(len(ks), 1 / SIG_KERB ** 2)
        KK[0] = Ak.T @ sparse.diags(wk) @ Ak; KK[1] = Ak.T @ (wk * ky[ks])
    x_prev = [prior.ravel().copy()]; wq_ = [None]          # 파노: 1차(NGII 만)에는 안 씀, 지하 파노(1차보다 2.5 m 넘게 낮음) 뺌
    def solve(wh, wnn, tol=1e-10):
        M = base + An.T @ sparse.diags(wnn) @ An + Ah.T @ sparse.diags(wh) @ Ah
        b = rhs0 + An.T @ (wnn * zn) + Ah.T @ (wh * hh[hs])
        if KK[2] and KK[0] is not None: M = M + KK[0]; b = b + KK[1]
        if Aq is not None and wq_[0] is not None:
            M = M + Aq.T @ sparse.diags(wq_[0]) @ Aq; b = b + Aq.T @ (wq_[0] * qy[qs])
        M = M.tocsr()
        x = amg_solve(M, b, x_prev[0], tol); x_prev[0] = x; return x
    # 1) NGII 만 → HD 링크 판정 (거리 높이에서 1 m 넘게 벗어난 링크 = 램프·접속부)
    h1 = solve(np.zeros(len(hs)), wn, 1e-5)
    r1 = Ah @ h1 - hh[hs]
    ok = np.ones(len(hs), bool); ul, inv = np.unique(lid, return_inverse=True)
    med = gmedian(r1, inv, len(ul)) if len(ul) else np.zeros(0)
    # 링크 중앙 잔차의 둘레(150 m) 가운데값 기준으로 — NGII 자체 치우침(±1 m)을 빼고 봄
    lc = np.c_[np.bincount(inv, hx[hs]) / np.bincount(inv), np.bincount(inv, hz[hs]) / np.bincount(inv)] if len(ul) else np.zeros((0, 2))
    if len(ul):
        lt = cKDTree(lc); nbm = np.array([np.median(med[lt.query_ball_point(p, 150)]) for p in lc])
        bad = (np.abs(med - nbm) > 2.5) | (np.abs(med) > 10.0)   # (2026-12-14) NGII 와 10 m 넘게 어긋난 링크는 둘레와 같이 틀려도 뺌 (−212, 2722: 6 링크가 함께 +46 m)
        ok = ~bad[inv]
    # (r7b, DTM_DECKFREE) 교량·고가·터널 면(덮임 비트 1·2·4) 안 HD 는 같음 자료로 쓰지 않음 — 다리 밑 땅이 노면까지 올라오던 것 (deckburied.py: r2 11,089점 / 194칸, 최대 +31.7 m).
    #   한쪽 제약(땅 ≤ 노면 − 0.10)만 남음 (아래 3) 의 vv)
    freeD = (c['bits'][hs] & 7) > 0 if (os.environ.get('DTM_DECKFREE') and 'bits' in c) else np.zeros(len(hs), bool)
    ok = ok & ~freeD
    freeB = freeD & ((c['bits'][hs] & 1) == 0) & ((c['bits'][hs] & 6) > 0) if freeD.any() else freeD
    wh = np.where(ok, 1 / SIG_HD ** 2, 0.0)
    if Aq is not None: wq_[0] = np.where(np.abs(Aq @ h1 - qy[qs]) < 2.5, wq, 0.0)
    KK[2] = True
    h2 = solve(wh, wn, 1e-6)
    # 2) HD 넣은 결과로 다시: 링크 중앙 잔차 > HD_LINK_DROP 이면 뺌, NGII 점은 Huber(3σ)
    r2 = Ah @ h2 - hh[hs]
    if len(ul):
        med2 = gmedian(r2, inv, len(ul)); bad2 = (np.abs(med2) > HD_LINK_DROP) | bad
        wh = np.where(~bad2[inv] & ~freeD, 1 / SIG_HD ** 2, 0.0)
    rn = An @ h2 - zn; sg = np.where(pk[sel] == 1, SIG_SPOT, SIG_CONT)
    hub = np.where(np.abs(rn) > 3 * sg, 3 * sg / np.maximum(np.abs(rn), 1e-9), 1.0)
    hub = np.where(pk[sel] == 1, np.where(np.abs(rn) > 2 * SIG_SPOT, 2 * SIG_SPOT / np.maximum(np.abs(rn), 1e-9), 1.0), hub)     # 표고점 Huber 2σ
    if not os.environ.get('DTM_HUB'): hub = np.where(pk[sel] == 1, 1.0, hub)   # (2026-12-14 오케스트레이터 승인) 표고점 Huber 없음 — 창 시험: 비탈 p95 5.7·6.0·2.6 → 0.9·0.8·0.3 (DTM_HUB=1 = 옛 판)
    if Aq is not None:
        rq = Aq @ h2 - qy[qs]; wq_[0] = np.where(np.abs(rq) > 1.0, 0.0, wq_[0])          # 1 m 넘게 어긋나는 파노(고도 오차·지하) 뺌
    h3 = solve(wh, wn * hub)
    # 3) 한쪽 제약: 땅은 지상 HD 노면(− 0.10) 위로 솟지 않는다. 뺀 링크(제방·접속 램프)의 점도 포함. 2.5 m 넘게 낮은 점은 터널·지하차도라 그대로
    #    후보는 제약 전 풀이 기준으로 고정 (반복하며 지하차도 램프를 따라 점점 파 들어가 위 거리까지 낮추던 것 막음),
    #    6 m 안 다른 링크가 1 m 넘게 높으면(그 밑으로 내려가는 차로 = 겹친 층) 빼서 땅은 위 거리 높이를 따름
    #    열린 램프 (오케스트레이터 2026-12-14): 2.5 m 넘게 낮아도 덮인 근거(겹친 층, NGII 터널·교량·입체교차·건물 면, HD 교량·터널 6 m 안)가 없으면
    #    땅이 램프를 따라 내려감 (땅 ≤ HD − 0.10) + 램프 차로 양옆 2.2 m 에 U 형 옹벽 꺾임선 (이음 끊음) → 실제 땅 모양이 홈
    nclamp = 0; nopen = 0; nwallU = 0
    ra0 = Ah @ h3 - hh[hs]
    stack = np.zeros(len(hs), bool); covd = np.zeros(len(hs), bool)
    if len(hs):
        th_ = cKDTree(np.c_[hx[hs], hz[hs]]); cand = np.flatnonzero(ra0 > 0.03)
        for a_ in cand:
            nb = th_.query_ball_point([hx[hs][a_], hz[hs][a_]], 6.0)
            if nb:
                nb = np.asarray(nb); nb = nb[lid[nb] != lid[a_]]
                if len(nb) and hh[hs][nb].max() > hh[hs][a_] + 1.0: stack[a_] = True
        covd = c['hdcov'][hs] | stack
        if c['st'] is not None and cand.size:
            dS = c['st'].query(np.c_[hx[hs][cand], hz[hs][cand]], distance_upper_bound=6)[0]; covd[cand[np.isfinite(dS)]] = True
    openr = (ra0 > 2.5) & ~covd; nopen = int(openr.sum())
    vv = ((ra0 > 0.03) & (ra0 <= 2.5) & ~stack) | openr | (freeB & (ra0 > 0.03) & ~stack)   # (r7c, 교량·입체교차 비트 2·4 만, 터널 빼고) 다리 노면 위로는 깊이와 상관없이 못 감 (자료 없는 다리 밑에서 얇은판이 5 m 넘게 솟던 것)
    r1s = Ah @ h1 - hh[hs]                                                       # 등고선만 땅(거리 높이) 대비 HD 깊이
    ramp_pts = np.flatnonzero((r1s > 1.0) & ~covd & (wh > 0) | ((ra0 > 1.0) & ~covd))   # 둘레보다 1 m 넘게 낮은 차로 = 홈 안 (덮인 곳 빼고)
    need_resolve = False
    if len(ramp_pts) >= 2:
        from shapely.geometry import LineString
        from shapely.ops import unary_union
        segs = []
        for L_ in np.unique(lid[ramp_pts]):
            q = ramp_pts[lid[ramp_pts] == L_]
            if len(q) < 2: continue
            P_ = np.c_[hx[hs][q], hz[hs][q]]; br = np.flatnonzero(np.hypot(*np.diff(P_, axis=0).T) > 4) + 1
            for part in np.split(P_, br):
                if len(part) >= 2: segs.append(LineString(part).buffer(2.2, cap_style=2))
        if segs:
            U = unary_union(segs); bd = U.boundary; lines = list(getattr(bd, 'geoms', [bd]))
            add = []
            for ln in lines:
                C_ = np.asarray(ln.coords)
                if len(C_) >= 2: add.append(np.c_[C_[:-1], C_[1:]])
            if add:
                Wadd = np.concatenate(add); nwallU = len(Wadd)
                ax, az = cut_edges(Wadd, gx0, gz0, nx, nz); wcx2, wcz2 = wcx | ax, wcz | az
                Rg2 = reg_matrix(nx, nz, wcx2, wcz2, kcx, kcz); base = base - Rg + Rg2; Rg = Rg2; need_resolve = True
    if need_resolve and not vv.any(): h3 = solve(wh, wn * hub)
    for _ in range(2):
        if not vv.any(): break
        wh = np.where(vv, 1 / SIG_HD ** 2, wh); nclamp = int(vv.sum())
        h3 = solve(wh, wn * hub)
        ra = Ah @ h3 - hh[hs]; vv = (ra > 0.03) & (((ra0 <= 2.5) & ~stack) | openr | (freeB & ~stack)) & (wh == 0)          # 둘째 번: 처음 후보 중 남은 것만
    # 4) 등고선 괄호 (2026-12-14): 80 m 안 자료(NGII·HD) 최고 + 4.8 위로, 최저 − 4.8 아래로 못 감 — 닫힌 등고선 안 혹·웅덩이가 다음 등고선(5 m)을 넘으면 그 등고선이 자료에 있었어야 함
    hsd = hs[~freeD]   # (r7b) 다리 노면은 괄호·옹벽 골 막기 자료에서도 뺌
    ndat = np.r_[np.c_[px[sel], pz[sel], ph[sel]], np.c_[hx[hsd], hz[hsd], hh[hsd]]] if len(hsd) else np.c_[px[sel], pz[sel], ph[sel]]
    nbr = 0
    if len(ndat) > 10:
        gi = np.clip(np.round((ndat[:, 0] - gx0) / STEP).astype(int), 0, nx - 1); gj = np.clip(np.round((ndat[:, 1] - gz0) / STEP).astype(int), 0, nz - 1)
        dmax = np.full((nz, nx), -np.inf); dmin = np.full((nz, nx), np.inf)
        np.maximum.at(dmax, (gj, gi), ndat[:, 2]); np.minimum.at(dmin, (gj, gi), ndat[:, 2])
        r16 = int(80 / STEP); yy, xx = np.mgrid[-r16:r16 + 1, -r16:r16 + 1]; disc = np.hypot(xx, yy) <= r16
        hmax = ndimage.maximum_filter(dmax, footprint=disc, mode='constant', cval=-np.inf); hmin = ndimage.minimum_filter(dmin, footprint=disc, mode='constant', cval=np.inf)
        for _ in range(2):
            H3 = h3.reshape(nz, nx); up = np.isfinite(hmax) & (H3 > hmax + 4.8) & ~wet; dn = np.isfinite(hmin) & (H3 < hmin - 4.8) & ~wet
            if not (up.any() or dn.any()): break
            nbr = int(up.sum() + dn.sum())
            tgt = np.where(up, hmax + 4.5, np.where(dn, hmin - 4.5, 0.0)); wb = np.where(up | dn, 1 / 0.2 ** 2, 0.0).ravel()
            base = base + sparse.diags(wb); rhs0 = rhs0 + wb * tgt.ravel()
            h3 = solve(wh, wn * hub)
    # 4b) 옹벽 끊김선 골 막기 (2026-12-14 오케스트레이터: r6 구덩이 표본 4/20 이 끊김선을 따라 난 골) — 끊은 옹벽 10 m 안 마디는
    #     12 m 안 자료(NGII·HD) 최솟값 − 0.3 아래로 못 감 (양쪽 최솟값: 진짜 옹벽 아래쪽은 그쪽 자료가 최솟값이라 그대로, 골만 막음)
    nwg = 0
    if len(walls) and len(ndat) > 10 and not os.environ.get('DTM_NOWALLG'):
        WM = np.zeros((nz, nx), bool)
        for x0_, z0_, x1_, z1_ in walls:
            L_ = math.hypot(x1_ - x0_, z1_ - z0_); m_ = max(2, int(L_ / 1.0) + 1); tt = np.linspace(0, 1, m_)
            ii_ = np.round((x0_ + (x1_ - x0_) * tt - gx0) / STEP).astype(int); jj_ = np.round((z0_ + (z1_ - z0_) * tt - gz0) / STEP).astype(int)
            ok_ = (ii_ >= 0) & (jj_ >= 0) & (ii_ < nx) & (jj_ < nz); WM[jj_[ok_], ii_[ok_]] = True
        if WM.any():
            near = ndimage.distance_transform_edt(~WM) * STEP <= 10.0
            yy2, xx2 = np.mgrid[-3:4, -3:4]; d12 = ndimage.minimum_filter(dmin, footprint=np.hypot(xx2, yy2) * STEP <= 12.0, mode='constant', cval=np.inf)
            for _ in range(2):
                H3 = h3.reshape(nz, nx); low = near & np.isfinite(d12) & (H3 < d12 - 0.3) & ~wet
                if not low.any(): break
                nwg = int(low.sum()); wb = np.where(low, 1 / 0.05 ** 2, 0.0).ravel()
                base = base + sparse.diags(wb); rhs0 = rhs0 + wb * np.where(low, d12 - 0.25, 0.0).ravel()
                h3 = solve(wh, wn * hub)
    # 5) 좁은 물 (narrow 마디): 땅 ≤ 수위 − 0.2 한쪽만 (땅이 이미 낮으면 그대로)
    nl = water_window(gx0, gz0, nx, nz, narrow=True); nnar = 0
    if np.isfinite(nl).any():
        for _ in range(2):
            H3 = h3.reshape(nz, nx); over = np.isfinite(nl) & (H3 > nl - 0.2)
            if not over.any(): break
            nnar = int(over.sum()); wb = np.where(over, 1 / 0.05 ** 2, 0.0).ravel()
            base = base + sparse.diags(wb); rhs0 = rhs0 + wb * np.where(over, nl - 0.25, 0.0).ravel()
            h3 = solve(wh, wn * hub)
    if report is not None:
        report['clampPts'] = nclamp; report['bracketNodes'] = nbr; report['narrowClamp'] = nnar; report['wallGroove'] = nwg; report['kerbPts'] = int(len(ks)); report['deckFree'] = int(freeD.sum()); report['clampStacked'] = int(stack.sum()); report['openRampPts'] = nopen; report['rampPts'] = int(len(ramp_pts)); report['uWallSegs'] = nwallU
    if report is not None:
        r3 = An @ h3 - zn; rh = Ah @ h3 - hh[hs]
        report.update({'iters': STATS[-3:], 'ngii': int(len(sel)), 'hd': int(len(hs)), 'hdLinks': int(len(ul)), 'hdLinksDropped': int(bad2.sum()) if len(ul) else 0,
                       'spotRes': pct(r3[(pk[sel] == 1) & nw]), 'contRes': pct(r3[(pk[sel] == 0) & nw]), 'hdRes': pct(rh[wh > 0]),
                       'pano': (pct(Aq @ h3 - qy[qs]) if Aq is not None else {'n': 0}) | {'used': int((wq_[0] > 0).sum()) if Aq is not None else 0}, 'wallEdges': int(wcx.sum() + wcz.sum()), 'kinkEdges': int(kcx.sum() + kcz.sum())})
    return h3.reshape(nz, nx)

def gmedian(v, inv, n):
    """무리(inv 0..n-1)마다 가운데값"""
    o = np.lexsort((v, inv)); vi = inv[o]; vs = v[o]
    cnt = np.bincount(inv, minlength=n); st = np.r_[0, np.cumsum(cnt)[:-1]]
    lo = st + (cnt - 1) // 2; hi = st + cnt // 2
    return np.where(cnt > 0, (vs[np.minimum(lo, len(vs) - 1)] + vs[np.minimum(hi, len(vs) - 1)]) / 2, np.nan)

def pct(a):
    a = np.abs(np.asarray(a))
    return {'n': int(len(a)), 'p50': round(float(np.median(a)), 3), 'p95': round(float(np.percentile(a, 95)), 3), 'max': round(float(a.max()), 2)} if len(a) else {'n': 0}

def window(x0, z0, x1, z1, out):
    PAD = 250
    nx = int(round((x1 - x0) / STEP)) + 1; nz = int(round((z1 - z0) / STEP)) + 1; p = int(PAD / STEP)
    rep = {}
    h = solve_window(x0 - PAD, z0 - PAD, nx + 2 * p, nz + 2 * p, rep)[p:p + nz, p:p + nx]
    np.savez(out, h=(h - DATUM).astype(np.float32), x0=x0, z0=z0, step=STEP)
    log('window', out, json.dumps(rep, ensure_ascii=False))

def free_gb():
    import ctypes
    class MS(ctypes.Structure):
        _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong), ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                    ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong), ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong), ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
    m = MS(); m.dwLength = ctypes.sizeof(MS); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)); return m.ullAvailPhys / 2 ** 30

BLK, BPAD, BLEND = 2000, 300, 100          # 블록 2 km, 덧댐 300 m, 이웃과 섞는 띠 ±100 m
BDIR = f'{WORK}/v3blocks'
def blocks(only=None, min_free=1.0):
    """블록마다 풀어 work/v3blocks/<bx>_<bz>.npz (덧댄 창 전체, 정표고 float32) — 있으면 건너뜀 (재개). 빈 RAM < min_free GB 면 블록 경계에서 멈춤 (종료 코드 3)"""
    os.makedirs(BDIR, exist_ok=True)
    todo = [(bx, bz) for bz in range(Z0, Z1, BLK) for bx in range(X0, X1, BLK)]
    if only: todo = [t for t in todo if f'{t[0]}_{t[1]}' in only]
    n = (BLK + 2 * BPAD) / STEP + 1; n = int(n); done = 0
    for bx, bz in todo:
        f = f'{BDIR}/{bx}_{bz}.npz'
        if os.path.exists(f): continue
        if free_gb() < min_free: log('low RAM', round(free_gb(), 2), 'GB — stop at block boundary, resume later'); sys.exit(3)
        rep = {}; t = time.time()
        h = solve_window(bx - BPAD, bz - BPAD, n, n, rep)
        rep['sec'] = round(time.time() - t, 1)
        np.savez(f + '.tmp.npz', h=h.astype(np.float32), gx0=bx - BPAD, gz0=bz - BPAD, rep=json.dumps(rep, ensure_ascii=False)); os.replace(f + '.tmp.npz', f)
        done += 1; log('block', bx, bz, rep['sec'], 's', json.dumps({k: rep.get(k) for k in ('spotRes', 'hdRes', 'hdLinksDropped')}, ensure_ascii=False), f'({done} new)')
    log('blocks done', done)

def assemble(out=f'{WORK}/v3-global.f32'):
    """블록들을 이음 띠에서 사다리꼴 무게로 섞어 서울 한 장의 5 m 격자(정표고) → 메모리 맵 파일 (nz, nx) = ((Z1−Z0)/5+1, (X1−X0)/5+1)"""
    NX = int((X1 - X0) / STEP) + 1; NZ = int((Z1 - Z0) / STEP) + 1
    acc = np.lib.format.open_memmap(out + '.acc.npy', 'w+', np.float64, (NZ, NX)); ws = np.lib.format.open_memmap(out + '.w.npy', 'w+', np.float32, (NZ, NX))
    def ramp(c, lo, hi): return np.clip((c - (lo - BLEND)) / (2 * BLEND), 0, 1) * np.clip(((hi + BLEND) - c) / (2 * BLEND), 0, 1)
    for bz in range(Z0, Z1, BLK):
        for bx in range(X0, X1, BLK):
            B = np.load(f'{BDIR}/{bx}_{bz}.npz'); h = B['h']; gx0, gz0 = float(B['gx0']), float(B['gz0']); n = h.shape[0]
            xs = gx0 + np.arange(n) * STEP; zs = gz0 + np.arange(n) * STEP
            wx = ramp(xs, bx, bx + BLK); wz = ramp(zs, bz, bz + BLK)
            if bx == X0: wx = np.where(xs < bx, 1, wx)
            if bx + BLK >= X1: wx = np.where(xs > bx + BLK, 1, wx)
            if bz == Z0: wz = np.where(zs < bz, 1, wz)
            if bz + BLK >= Z1: wz = np.where(zs > bz + BLK, 1, wz)
            mi = (xs >= X0) & (xs <= X1) & (wx > 0); mj = (zs >= Z0) & (zs <= Z1) & (wz > 0)
            gi = np.round((xs[mi] - X0) / STEP).astype(int); gj = np.round((zs[mj] - Z0) / STEP).astype(int)
            w = wz[mj][:, None] * wx[mi][None, :]
            acc[gj[0]:gj[-1] + 1, gi[0]:gi[-1] + 1] += w * h[np.ix_(np.flatnonzero(mj), np.flatnonzero(mi))]
            ws[gj[0]:gj[-1] + 1, gi[0]:gi[-1] + 1] += w
        log('assemble row', bz)
    G = np.lib.format.open_memmap(out + '.npy', 'w+', np.float32, (NZ, NX))
    for j in range(0, NZ, 500): G[j:j + 500] = (acc[j:j + 500] / np.maximum(ws[j:j + 500], 1e-9)).astype(np.float32)
    log('assembled', out + '.npy', 'weight min', float(ws[::7, ::7].min()), 'max', float(ws[::7, ::7].max()))
    G.flush(); del acc, ws
    os.remove(out + '.acc.npy'); os.remove(out + '.w.npy')

def write_tiles(outdir, src=f'{WORK}/v3-global.f32.npy'):
    """한 장 격자 → 1 km 타일 (v2 와 같은 형식: SGRD, n 201, step 5, q 0.02, datum 29.24 고정). 이웃 타일은 같은 행을 공유 → 경계 턱 0"""
    import gzip, struct, hashlib
    G = np.load(src, mmap_mode='r'); os.makedirs(outdir, exist_ok=True)
    N = int(1000 / STEP) + 1; Q = 0.02; out = {}; total = 0
    P = np.load(f'{WORK}/ngii_pts.npz'); H = np.load(f'{WORK}/hdmap_pts.npz')
    dt = cKDTree(np.r_[np.c_[P['x'][::2], P['z'][::2]], np.c_[H['x'][::4], H['z'][::4]]])
    infer = {}
    for tz in range(Z0 // 1000, Z1 // 1000):
        for tx in range(X0 // 1000, X1 // 1000):
            j0 = int((tz * 1000 - Z0) / STEP); i0 = int((tx * 1000 - X0) / STEP)
            a = np.asarray(G[j0:j0 + N, i0:i0 + N], np.float64) - DATUM
            kq = np.round(a / Q).astype(np.int64); kb = int(kq.min())            # 전역 같은 눈금으로 양자화 → 이웃 타일 공유 행이 같은 정수 (경계 턱 0)
            base = float(np.float32(kb * Q)); v = kq - kb
            assert v.min() >= 0 and v.max() < 32767, (tx, tz)
            d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
            raw = struct.pack('<IHHfiiffI', 0x44524753, 1, N, float(STEP), tx * 1000, tz * 1000, base, Q, 0) + d.astype('<i2').tobytes()
            gz = gzip.compress(raw, 9, mtime=0); key = f'{tx}_{tz}'
            with open(f'{outdir}/{key}.bin', 'wb') as fh: fh.write(gz)
            out[key] = [len(gz), hashlib.md5(gz).hexdigest()[:8], round(float(a.min()), 1), round(float(a.max()), 1)]; total += len(gz)
            xs, zs = np.meshgrid(tx * 1000 + np.arange(0, 1001, 25.0), tz * 1000 + np.arange(0, 1001, 25.0))
            far = dt.query(np.c_[xs.ravel(), zs.ravel()], distance_upper_bound=60)[0]
            fr = float(np.mean(~np.isfinite(far)))
            if fr > 0.02: infer[key] = round(fr, 3)
    import hashlib as hl
    bh = hl.md5(''.join(f'{k}:{out[k][1]}\n' for k in sorted(out)).encode()).hexdigest()[:12]
    idx = {'version': 3, 'builtAt': time.strftime('%Y-%m-%dT%H:%M:%S'), 'datum': DATUM, 'datumFrom': 'fixed 2026-12-11 (= median ground under the yangjae replica core that day); y = elevation − datum', 'datumFixed': True,
           'tile': 1000, 'step': STEP, 'n': N, 'q': Q, 'bounds': [X0, Z0, X1, Z1], 'replicas': [{'area': 'yangjae', 'off': 0.0}], 'baseHash': bh,
           'src': '국토지리정보원 정밀도로지도 지상 노면 Z (교량·고가·터널·지하차도·접속 램프 제외) + 1:5,000 연속수치지도 표고점·등고선, 옹벽·법면·제방 꺾임선 — 5 m 격자 박판 최소제곱 (흐림 없음) · 자료 먼 곳(서울 밖·물): Copernicus DEM GLO-30 (© DLR e.V., © Airbus — ESA·EU Copernicus) − 건물·숲 + 등고선 치우침 보정 — scripts/seoul/terrain/dtm2.py',
           'method': {'sigma': {'hd': SIG_HD, 'spot': SIG_SPOT, 'contour': SIG_CONT, 'priorFar': SIG_PRIOR_FAR}, 'tau2': TAU2, 'tau1': TAU1, 'wallKeep': WALL_KEEP, 'kinkKeep': KINK_KEEP, 'block': BLK, 'pad': BPAD, 'blend': BLEND},
           'inferred': [{'what': '자료 먼 마디 (inferred)', 'rule': 'nodes farther than 60 m from any NGII contour/spot or ground-level HD lane vertex: minimum-curvature interpolation between data, GLO-30 bare-earth prior beyond 200 m; per-tile share (sampled 25 m) listed where > 2 %', 'tiles': infer}],
           'tiles': out}
    json.dump(idx, open(f'{outdir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('tiles', len(out), 'MB', round(total / 1048576, 1), 'baseHash', bh)

def merge(base='data/seoul/ground/stage/base-latest', river='data/seoul/ground/stage/river-latest', out='data/seoul/ground/stage/final-new'):
    """단계 계약 (PLAN §4): base 타일 + river 타일의 회랑 마스크 안 값 → 최종본. river index.json 의 inputBaseHash 가 base baseHash 와 같아야 함.
    회랑: river-latest/corridor.json {"polygons": [[[x, z], …바깥 고리], [구멍…]], …]} (지도 좌표). 마스크 밖 river 마디가 base 와 q/2 넘게 다르면 멈춤."""
    import gzip, struct, hashlib, shapely
    from shapely.geometry import Polygon
    from tileread import read_tile
    bi = json.load(open(f'{base}/index.json', encoding='utf8')); ri = json.load(open(f'{river}/index.json', encoding='utf8'))
    assert ri.get('inputBaseHash') == bi.get('baseHash'), ('river 가 지금 base 위에서 만들어지지 않음', ri.get('inputBaseHash'), bi.get('baseHash'))
    cj = json.load(open(f'{river}/corridor.json', encoding='utf8'))
    C = shapely.union_all([Polygon(p[0], p[1:]).buffer(0) for p in cj['polygons']]); shapely.prepare(C)
    os.makedirs(out, exist_ok=True); tiles = {}; Q = bi['q']; changed = 0; bad = 0
    for key, ent in bi['tiles'].items():
        ox, oz, n, st, g = read_tile(f'{base}/{key}.bin')
        if key in ri['tiles'] and os.path.exists(f'{river}/{key}.bin'):
            _, _, _, _, r = read_tile(f'{river}/{key}.bin')
            X, Z = np.meshgrid(ox + np.arange(n) * st, oz + np.arange(n) * st); m = shapely.contains_xy(C, X, Z)
            off = np.abs(r - g)[~m]; bad += int((off > Q / 2 + 1e-6).sum())
            a = np.where(m, r, g); changed += int((m & (np.abs(r - g) > 1e-6)).sum())
        else: a = g
        base_ = float(np.float32(math.floor(a.min() / Q) * Q)); v = np.round((a - base_) / Q).astype(np.int64)
        d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
        raw = struct.pack('<IHHfiiffI', 0x44524753, 1, n, float(st), ox, oz, base_, Q, 0) + d.astype('<i2').tobytes()
        gz = gzip.compress(raw, 9, mtime=0); open(f'{out}/{key}.bin', 'wb').write(gz)
        tiles[key] = [len(gz), hashlib.md5(gz).hexdigest()[:8], round(float(a.min()), 1), round(float(a.max()), 1)]
    assert bad == 0, f'river 가 회랑 밖 {bad} 마디를 바꿈 — 계약 위반'
    idx = dict(bi); idx['tiles'] = tiles; idx['builtAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
    idx['river'] = {'inputBaseHash': ri.get('inputBaseHash'), 'src': ri.get('src'), 'nodesChanged': changed}
    idx['src'] = bi['src'] + ' · 수변 회랑(한강·지천·호수): terrain-river — ' + str(ri.get('src', ''))
    idx['inferred'] = list(bi.get('inferred', [])) + list(ri.get('inferred', []))
    json.dump(idx, open(f'{out}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('merged', len(tiles), 'tiles, river nodes', changed)

def publish(src, dst):
    """원자 공개 (public 레인): 타일마다 atomic_copy → index.json 맨 끝 → 새 목록에 없는 타일만 지움.
    RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm2.py publish <src> <dst>
    dst: public/seoul-ground-core (공용 미리보기 ?groundv=core — 자료 기준 통과 판만) · public/seoul-ground-core-exp (실험판 ?groundv=core-exp) · public/seoul-ground (최종, 오케스트레이터 합격 뒤만)"""
    assert dst.replace('\\', '/').rstrip('/').split('/')[-1] in ('seoul-ground', 'seoul-ground-core', 'seoul-ground-core-exp'), dst
    sys.path.insert(0, 'scripts/render'); from atomic_write import atomic_copy
    idx = json.load(open(f'{src}/index.json', encoding='utf8')); keys = set(idx['tiles']); os.makedirs(dst, exist_ok=True)
    for k in sorted(keys): atomic_copy(f'{src}/{k}.bin', f'{dst}/{k}.bin')
    atomic_copy(f'{src}/index.json', f'{dst}/index.json')
    stale = [f for f in os.listdir(dst) if f.endswith('.bin') and f[:-4] not in keys]
    for f in stale: os.remove(f'{dst}/{f}')
    log('published', src, '→', dst, len(keys), 'tiles + index, removed stale', len(stale))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'window': window(*map(float, sys.argv[2:6]), sys.argv[6])
    elif cmd == 'breaklines': breaklines()
    elif cmd == 'blocks': blocks(sys.argv[2].split(',') if len(sys.argv) > 2 and sys.argv[2] != '-' else None, float(sys.argv[3]) if len(sys.argv) > 3 else 1.0)
    elif cmd == 'assemble': assemble()
    elif cmd == 'tiles': write_tiles(sys.argv[2])
    elif cmd == 'publish': publish(sys.argv[2], sys.argv[3])
    elif cmd == 'merge': merge(*sys.argv[2:5])
