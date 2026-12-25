# 서울 전역 맨땅 높이 (bare earth) → public/seoul-ground/<tx>_<tz>.bin (1 km 타일, 10 m 격자) + index.json
#  python -I scripts/seoul/terrain-bake.py masks    지도 자료(칸 묶음 + 신속 건물) → data/seoul/ground/work/*.npy (10 m 격자)
#  python -I scripts/seoul/terrain-bake.py ground   표면 모델 − 건물·숲 → 맨땅 → data/seoul/ground/work/ground.npy (+ 검사 그림)
#  python -I scripts/seoul/terrain-bake.py tiles <out>   1 km 타일로 (public 에 쓸 때는 render-lock 아래에서)
# 원본: Copernicus DEM GLO-30 (표면 모델, 건물·나무 꼭대기 포함; refs/dem/copernicus, © DLR/Airbus, ESA 무료 라이선스)
# 방법 (ground-bake.py 를 서울 전역으로 넓힘):
#  · 높은 건물(≥ 18 m): 바닥 + 높이에 비례한 둘레(레이더 겹침·30 m 흐림)를 지우고 둘레 땅으로 메움 — 롯데월드타워·하이페리온 밑 가짜 언덕 없음
#  · 낮은 건물·숲: 표면 − α·(건물 높이 × 덮인 비율, 30 m 흐림) − 숲 나무 높이 (α·나무 높이는 자료에서 회귀로 맞춤)
#  · 다리·고가: 지움.  물: Copernicus 가 평평하게 고친 수면 그대로, 둑과 섞지 않음
#  · 남은 혹(가로수·자료 없는 건물): 숲 밖에서 비탈 허용 열림(PMF) 으로 지움 → 메움 → 흐림 (σ 15 m)
#  · 높이 기준: y = 고도 − 양재 복제 땅의 ref (public/backdrop/yangjae.ground.json) → 복제 땅과 같은 기준
import sys, os, json, math, struct, time, gzip
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
os.chdir(ROOT)
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
STEP = 10
X0, Z0, X1, Z1 = -32000, -30000, 12000, 20000          # 지도 범위(칸 묶음 bounds)를 1 km 로 넓힘
NX, NZ = (X1 - X0) // STEP + 1, (Z1 - Z0) // STEP + 1   # 격자 점 (x = X0 + i·STEP)
WORK = 'data/seoul/ground/work'
os.makedirs(WORK, exist_ok=True)
T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)

def to_px(flat):
    return [((flat[k] - X0) / STEP, (flat[k + 1] - Z0) / STEP) for k in range(0, len(flat) - 1, 2)]

def fill_area(m, rings):
    """고리들(첫째 바깥, 나머지 구멍) 안에 가운데가 든 격자 칸을 켬. 칸으로 잘린 면이라 상자가 작음"""
    from skimage.draw import polygon as skpoly
    o = np.asarray(rings[0], np.float64).reshape(-1, 2)
    if len(o) < 3: return False
    E = 1e-3                                           # 칸 경계 위 격자점이 두 칸 모두에서 빠지지 않게 (한쪽에만 들게) 살짝 밈
    cx = (o[:, 0] - X0) / STEP - E; cz = (o[:, 1] - Z0) / STEP - E
    i0, i1 = max(0, int(np.floor(cx.min()))), min(NX - 1, int(np.ceil(cx.max())))
    j0, j1 = max(0, int(np.floor(cz.min()))), min(NZ - 1, int(np.ceil(cz.max())))
    if i1 < i0 or j1 < j0: return False
    loc = np.zeros((j1 - j0 + 1, i1 - i0 + 1), bool)
    rr, cc = skpoly(cz - j0, cx - i0, loc.shape); loc[rr, cc] = True
    for h in rings[1:]:
        hp = np.asarray(h, np.float64).reshape(-1, 2)
        if len(hp) < 3: continue
        rr, cc = skpoly((hp[:, 1] - Z0) / STEP - E - j0, (hp[:, 0] - X0) / STEP - E - i0, loc.shape); loc[rr, cc] = False
    m[j0:j1 + 1, i0:i1 + 1] |= loc
    return bool(loc.any())

def masks():
    idx = json.load(open('data/seoul/region/chunks.idx.json', encoding='utf8'))
    bh = Image.new('I', (NX, NZ), 0); dbh = ImageDraw.Draw(bh)      # 건물 높이 (dm), 높은 것이 이김
    # 면(물·숲·공원)은 칸 경계로 잘린 다각형 — PIL 채우기는 넓이 0 인 조각(칸 경계를 따라 접힌 고리)도 1 칸 선으로 그림 → 격자 가운데 안쪽 판정으로
    amask = {k: np.zeros((NZ, NX), bool) for k in ('water', 'forest', 'park')}
    bridge = Image.new('L', (NX, NZ), 0); dbr = ImageDraw.Draw(bridge)
    road = Image.new('L', (NX, NZ), 0); dro = ImageDraw.Draw(road)
    blds = []
    CAR = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service',
           'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'}
    nb = nr = na = 0
    with open('data/seoul/region/chunks.pack', 'rb') as f:
        for n_, (key, (off, ln)) in enumerate(idx.items()):
            f.seek(off); ch = json.loads(f.read(ln))
            for b in ch.get('b', []):
                if len(b[0]) >= 6: blds.append((float(b[1]), b[0])); nb += 1
            for kind, rings in ch.get('a', []):
                d = amask.get(kind)
                if d is None or not rings: continue
                if fill_area(d, rings): na += 1
            for r in ch.get('r', []):
                kind, w, pts, flags = r[0], float(r[1]), r[2], int(r[3] or 0)
                q = to_px(pts)
                if len(q) < 2: continue
                if flags & 1:                                    # 다리·고가: 폭 + 양쪽 12 m
                    dbr.line(q, fill=1, width=max(1, int(round((w + 24) / STEP))))
                elif kind in CAR:
                    dro.line(q, fill=1, width=max(1, int(round(w / STEP))))
                nr += 1
            if n_ % 10000 == 0: log('chunks', n_, len(idx))
    # 신속 서울 건물 (대장 높이 A16): 칸 건물보다 높이가 정확 → 같은 래스터에 더함 (높은 것이 이김)
    ri = json.load(open('public/seoul-bld/index.json', encoding='utf8'))['tiles']
    nrb = 0
    for key in ri:
        buf = open(f'public/seoul-bld/{key}.bin', 'rb').read()
        if struct.unpack_from('<I', buf, 0)[0] != 0x444c4253: continue
        ox, oz, n, nR, nV, sB = struct.unpack_from('<iiIIII', buf, 8)
        p = 32
        al = lambda v: (v + 3) & ~3
        ringStart = np.frombuffer(buf, np.uint32, n + 1, p); p += (n + 1) * 4
        vertStart = np.frombuffer(buf, np.uint32, nR + 1, p); p += (nR + 1) * 4
        verts = np.frombuffer(buf, np.int16, nV * 2, p).reshape(-1, 2).astype(np.float64) * 0.05; p += al(nV * 4)
        hh = np.frombuffer(buf, np.uint16, n, p) / 10.0
        for b in range(n):
            r0 = ringStart[b]; v0, v1 = vertStart[r0], vertStart[r0 + 1]
            if v1 - v0 < 3: continue
            pts = verts[v0:v1] + [ox, oz]
            blds.append((float(hh[b]), pts.ravel().tolist())); nrb += 1
    log('buildings', nb, 'rapid', nrb, 'areas', na, 'roads', nr)
    blds.sort(key=lambda t: t[0])
    for h, pts in blds:
        q = to_px(pts)
        if len(q) >= 3: dbh.polygon(q, fill=int(round(min(h, 600) * 10)))
    np.save(f'{WORK}/bh.npy', (np.asarray(bh, np.int32) / 10.0).astype(np.float32))
    for nm, im in (('bridge', bridge), ('road', road)):
        np.save(f'{WORK}/{nm}.npy', np.asarray(im, np.uint8) > 0)
    for nm, m in amask.items(): np.save(f'{WORK}/{nm}.npy', m)
    # 표면 모델 → 격자 (쌍선형)
    T = [__import__('tifffile').imread(f'refs/dem/copernicus/Copernicus_DSM_COG_10_N37_00_E{e}_00_DEM.tif').astype(np.float32) for e in (126, 127)]
    H, W = T[1].shape
    dsm = np.concatenate([T[0], T[1]], axis=1)
    xs = X0 + np.arange(NX) * STEP; zs = Z0 + np.arange(NZ) * STEP
    out = np.empty((NZ, NX), np.float32)
    for j0 in range(0, NZ, 500):
        Zs, Xs = np.meshgrid(zs[j0:j0 + 500], xs, indexing='ij')
        lon = ORIGIN[1] + Xs / KX; lat = ORIGIN[0] - Zs / KZ
        row = (38.0 - lat) * H; col = (lon - 126.0) * W
        out[j0:j0 + 500] = ndimage.map_coordinates(dsm, [row - 0.5, col - 0.5], order=1, mode='nearest')
    np.save(f'{WORK}/dsm.npy', out)
    log('dsm', float(out.min()), float(out.max()))

def nconv(v, w, sigma):
    """가중 흐림 (w = 0 인 곳은 값에 안 섞임)"""
    w = w.astype(np.float32)
    a = ndimage.gaussian_filter(np.where(w > 0, v, 0).astype(np.float32) * w, sigma)
    b = ndimage.gaussian_filter(w, sigma)
    return a / np.maximum(b, 1e-6), b

def pushpull(v, valid):
    """valid 가 아닌 곳을 둘레 값으로 메움 (피라미드: 2배씩 줄여 평균 → 키우며 빈 곳만 채움)"""
    lv = []
    val = np.where(valid, v, 0).astype(np.float32); wt = valid.astype(np.float32)
    while True:
        lv.append((val, wt))
        if min(wt.shape) <= 2 or (wt > 0.999).all(): break
        h, w = wt.shape; h2, w2 = (h + 1) // 2, (w + 1) // 2
        pv = np.zeros((h2 * 2, w2 * 2), np.float32); pw = np.zeros_like(pv)
        pv[:h, :w] = val * wt; pw[:h, :w] = wt
        s = pv.reshape(h2, 2, w2, 2).sum((1, 3)); c = pw.reshape(h2, 2, w2, 2).sum((1, 3))
        val = np.where(c > 0, s / np.maximum(c, 1e-6), 0).astype(np.float32); wt = np.minimum(c, 1).astype(np.float32)
    filled = lv[-1][0]
    for val, wt in reversed(lv[:-1]):
        h, w = wt.shape
        up = ndimage.zoom(filled, 2, order=1, mode='nearest', grid_mode=True)[:h, :w]
        if up.shape != (h, w): up = np.pad(up, ((0, h - up.shape[0]), (0, w - up.shape[1])), mode='edge')
        filled = val * wt + up * (1 - wt)
    return filled

def opening(a, ignore, size):
    """비탈은 그대로 두고 좁게 솟은 것(건물·나무)만 깎음 — ignore(물) 은 빼고"""
    e = ndimage.minimum_filter(np.where(ignore, 1e4, a), size=size)
    e = np.where(e > 5e3, -1e4, e)
    return ndimage.maximum_filter(e, size=size)

def closing(a, ignore, size):
    """좁게 패인 곳(레이더 그늘 구덩이)을 메움 — ignore(물) 은 빼고"""
    d = ndimage.maximum_filter(np.where(ignore, -1e4, a), size=size)
    d = np.where(d < -5e3, 1e4, d)
    return ndimage.minimum_filter(d, size=size)

def ground():
    D = np.load(f'{WORK}/dsm.npy'); bh = np.load(f'{WORK}/bh.npy')
    F = np.load(f'{WORK}/forest.npy'); P = np.load(f'{WORK}/park.npy') & ~F
    Wt = np.load(f'{WORK}/water.npy'); Br = np.load(f'{WORK}/bridge.npy') & ~Wt
    land = ~Wt
    log('loaded')
    TALL = 18.0
    LB = ndimage.gaussian_filter(np.where(bh < TALL, bh, 0), 1.5)          # 낮은 건물: 높이 × 덮인 비율 (30 m 흐림)
    TB = ndimage.gaussian_filter(np.where(bh >= TALL, np.minimum(bh, 150), 0), 1.5)
    FF = ndimage.gaussian_filter(F.astype(np.float32), 1.5)
    PF = ndimage.gaussian_filter(P.astype(np.float32), 1.5)
    # 회귀: 짧은 파장(80 m 흐림을 뺀 것)에서 표면 = α·낮은건물 + αt·높은건물 + γ·숲 + γp·공원 → 낮은 건물 α 만 씀
    #  (숲·공원 γ 는 비탈과 얽혀 부풀므로 아래 '평지 경계 턱'으로 잼)
    hp = lambda v: v - nconv(v, land, 8)[0]
    sel = land & ~Br
    sel[::3, :] = False; sel[:, ::2] = False
    y = hp(D)[sel]
    Xm = np.stack([hp(LB)[sel], hp(TB)[sel], hp(FF)[sel], hp(PF)[sel]], 1)
    coef, *_ = np.linalg.lstsq(Xm, y, rcond=None)
    log('regression α_low, α_tall, γ_forest(m), γ_park(m) =', [round(float(c), 3) for c in coef])
    del Xm, y, sel
    # 숲·공원 나무 높이 = 평지(큰 비탈 < 4%)에서 경계 안 20~40 m 와 밖 20~40 m 표면 차 (150 m 창마다 짝, 가운데값)
    big = ndimage.gaussian_filter(D, 15); gy, gx = np.gradient(big, STEP); flat = np.hypot(gx, gy) < 0.04; del big, gx, gy
    nb = ndimage.maximum_filter(bh, 7) > 0
    def edge_step(Mk):
        din = ndimage.distance_transform_edt(Mk) * STEP; dout = ndimage.distance_transform_edt(~Mk) * STEP
        ins = Mk & (din >= 20) & (din <= 40) & flat & ~nb & land; out = ~Mk & (dout >= 20) & (dout <= 40) & flat & ~nb & land
        si = ndimage.uniform_filter(np.where(ins, D, 0), 15); ci = ndimage.uniform_filter(ins.astype(np.float32), 15)
        so = ndimage.uniform_filter(np.where(out, D, 0), 15); co = ndimage.uniform_filter(out.astype(np.float32), 15)
        ok = (ci > 0.05) & (co > 0.05)
        return float(np.median((si / np.maximum(ci, 1e-6) - so / np.maximum(co, 1e-6))[ok]))
    g_for = float(np.clip(edge_step(F), 0, 16)); g_park = float(np.clip(edge_step(P), 0, 8))
    a_low = float(np.clip(coef[0], 0.0, 1.0))
    del flat, nb
    log(f'used: α_low {a_low:.3f}, forest canopy {g_for:.2f} m, park {g_park:.2f} m')
    g1 = D - a_low * LB - g_for * FF - g_park * PF
    del LB, TB, PF
    # 표면 모델이 건물에서 얼마나 솟나 (평지, 건물에서 30 m 넘게 떨어진 맨땅으로 메운 막과 비교): 바닥 가운데값 0.1~1.3 m,
    #  80 m 넘는 탑도 0.2 m (Copernicus 가 도시 건물을 거의 담지 않음) — 그래서 큰 둘레를 지우지 않고(언덕 위 단지의 언덕이 사라짐)
    #  다리·고가와 80 m 넘는 탑 바닥(+15 m)만 지우고, 남은 덩어리 혹은 평지에서만 열림(PMF, 310 m 창까지)으로 찾음
    M = Br | (ndimage.distance_transform_edt(bh < 80) * STEP <= 15)
    nearb = ndimage.distance_transform_edt(bh <= 0) * STEP <= 50      # 혹·구덩이 찾기는 건물 둘레 50 m 안만 — 토성·고분·동산 같은 진짜 땅은 그대로
    del bh
    #  언덕인지는 310 m 열림(덩어리 건물이 깎인 땅)의 비탈로 — 건물 덩어리 자기 벽이 '언덕'으로 잡히지 않게
    o31 = ndimage.gaussian_filter(opening(g1, ~land | M, 31), 5)
    gy, gx = np.gradient(o31, STEP); slope = np.hypot(gx, gy); hill = ndimage.maximum_filter(slope, 15); del o31, gy, gx
    NG = np.zeros_like(M)
    cand0 = land & ~M & (FF < 0.05) & nearb
    for w, smax in ((3, 0.12), (5, 0.12), (9, 0.10), (15, 0.06), (31, 0.04)):
        o = opening(g1, ~land | M, w)
        dh = 1.5 + 0.5 * slope * w * STEP
        NG |= cand0 & (hill < smax) & (g1 - o > dh)
        c = closing(g1, ~land | M, w)                  # 평지 큰 교차로·고층 사이의 구덩이 (잠실역 사거리 −5 m 등)
        NG |= cand0 & (hill < smax) & (c - g1 > dh)
        del o, c
    log('pmf non-ground', int(NG.sum()), 'masked', int(M.sum()), 'of land', int(land.sum()))
    del slope, hill, nearb
    valid = land & ~M & ~NG
    valid &= ndimage.uniform_filter(valid.astype(np.float32), 5) > 0.3   # 지운 곳 한가운데 홀로 남은 칸은 믿지 않음 (메울 때 뾰족한 원뿔)
    g = np.where(valid, g1, pushpull(g1, valid))     # 지운 곳·혹: 둘레 참땅으로 메움 (평지·좁은 곳뿐이라 막으로 충분)
    g = np.where(land, g, np.nan)
    log('filled')
    # 흐림 고르기용 비탈: 건물 혹을 메운 땅을 40 m 흐려서 (310 m 열림 비탈은 좁은 봉우리를 평지로 봄 — 쓰지 않음)
    gy, gx = np.gradient(ndimage.gaussian_filter(np.where(land, g, np.nan_to_num(g1)), 4), STEP); sl3 = np.hypot(gx, gy); del gy, gx
    sl3 = ndimage.maximum_filter(sl3, 5)
    steep = np.clip((sl3 - 0.08) / 0.12, 0, 1)        # 비탈 8% → 20%: 도시 흐림 → 산 흐림
    # 평지(잠실·목동·여의도): 150 m 흐린 땅의 비탈 < 1~3% 이고 150 m 안 높낮이 < 12 m 인 곳은 50 m 흐림 — 레이더 얼룩(±3 m/100 m 패임·솟음)을 지움
    #  (높낮이 12 m 넘는 토성·동산은 그대로)
    gf = np.where(land, g, np.nan_to_num(g1))
    gy, gx = np.gradient(ndimage.gaussian_filter(gf, 15), STEP); slr = np.hypot(gx, gy); del gy, gx
    relief = ndimage.maximum_filter(gf, 15) - ndimage.minimum_filter(np.where(land, gf, 1e4), 15)
    flatw = np.clip((0.03 - slr) / 0.02, 0, 1) * np.clip((12 - relief) / 4, 0, 1)
    flatw = ndimage.gaussian_filter(flatw, 3)
    del sl3, slr, relief, gf
    # 땅 흐림: 도시 σ 20 m, 숲·가파른 곳(산) σ 12 m — 물과 섞지 않음
    gs_city = nconv(np.nan_to_num(g), land, 2.0)[0]
    gs_flat = nconv(np.nan_to_num(g), land, 5.0)[0]
    gl = gs_city + (gs_flat - gs_city) * flatw
    del gs_flat, flatw
    gs_for = nconv(np.nan_to_num(g), land, 1.2)[0]
    gl = gl + (gs_for - gl) * np.maximum(np.clip(FF * 1.5, 0, 1), steep)
    del steep
    del gs_city, gs_for
    # 수면: 물끼리만. 호수·연못(이어진 물 < 2 km²)은 한 높이(가운데값) — 맵의 물 면이 땅을 따라 그려져도 평평. 강·내(한강·중랑천…)는 물끼리 100 m 흐림 (흐르는 기울기는 남김)
    lvl = nconv(D, Wt, 10.0)[0]
    lab, nl = ndimage.label(Wt, structure=np.ones((3, 3)))
    sz = ndimage.sum(Wt, lab, range(1, nl + 1))
    med = ndimage.median(D, lab, range(1, nl + 1))
    small = np.zeros(nl + 1, bool); small[1:] = sz * STEP * STEP < 2e6
    lk = np.zeros(nl + 1, np.float32); lk[1:] = med
    lvl = np.where(small[lab], lk[lab], lvl)
    lakes = small[lab]
    del lab
    out = np.where(Wt, lvl, gl)
    # 호수·연못 둘레: 물가 20 m 는 수면 높이, 20→40 m 동안 땅으로 — 공원 면이 호수까지 덮은 곳(석촌호수)에서 물가 삼각형이 물 위로 솟아 물을 가리지 않게
    #  (강·내는 하지 않음: 청계천처럼 벽으로 둘린 내 옆 길이 내려앉지 않게)
    if lakes.any():
        dl = ndimage.distance_transform_edt(~lakes) * STEP
        ring = (dl > 0) & (dl < 40) & land
        lr = nconv(np.where(lakes, lvl, 0), lakes, 2.0)[0]
        t = np.clip((dl - 20) / 20, 0, 1); t = t * t * (3 - 2 * t)
        out = np.where(ring, lr + (gl - lr) * t, out)
        del dl, ring, lr, t
    out = out.astype(np.float32)
    np.save(f'{WORK}/ground.npy', out)
    np.save(f'{WORK}/mask_info.npy', (M.astype(np.uint8) | (NG.astype(np.uint8) << 1)))
    json.dump({'a_low': a_low, 'g_forest': g_for, 'g_park': g_park, 'coef': [float(c) for c in coef]}, open(f'{WORK}/params.json', 'w'))
    log('ground', float(out.min()), float(out.max()))
    check()

def check():
    out = np.load(f'{WORK}/ground.npy', mmap_mode='r'); D = np.load(f'{WORK}/dsm.npy', mmap_mode='r')
    F = np.load(f'{WORK}/forest.npy', mmap_mode='r')
    def at(a, x, z): return float(ndimage.map_coordinates(np.asarray(a[int((z - Z0) / STEP) - 2:int((z - Z0) / STEP) + 3, int((x - X0) / STEP) - 2:int((x - X0) / STEP) + 3], np.float32), [[(z - Z0) / STEP - int((z - Z0) / STEP) + 2], [(x - X0) / STEP - int((x - X0) / STEP) + 2]], order=1)[0])
    pk = [p for p in json.load(open('data/seoul/ground/peaks.json', encoding='utf8')) if p['kind'] in ('peak', 'hill') and X0 < p['x'] < X1 and Z0 < p['z'] < Z1]
    eg = np.array([at(out, p['x'], p['z']) - p['ele'] for p in pk]); ed = np.array([at(D, p['x'], p['z']) - p['ele'] for p in pk])
    fo = np.array([bool(F[int((p['z'] - Z0) / STEP), int((p['x'] - X0) / STEP)]) for p in pk])
    q = lambda e: f'median {np.median(e):+.1f} m, mean abs {np.mean(np.abs(e)):.1f}, p10 {np.percentile(e, 10):+.1f}, p90 {np.percentile(e, 90):+.1f}'
    print(f'peaks n={len(pk)} (forest {int(fo.sum())})  ground−ele: {q(eg)}')
    print(f'                     dsm−ele:    {q(ed)}')
    if fo.any(): print(f'   forest peaks ground−ele: {q(eg[fo])}   open peaks: {q(eg[~fo])}')
    for nm, (la, lo), R in (('LWT', (37.5126, 127.1025), 250), ('Hyperion', (37.5269, 126.8747), 200), ('Yangjae st', (37.4842, 127.0345), 200)):
        x, z = (lo - ORIGIN[1]) * KX, -(la - ORIGIN[0]) * KZ
        i, j = int((x - X0) / STEP), int((z - Z0) / STEP); k = R // STEP
        p = np.asarray(out[j - k:j + k + 1, i - k:i + k + 1]); d = np.asarray(D[j - k:j + k + 1, i - k:i + k + 1])
        print(f'{nm}: ground at tower {out[j, i]:.1f} m, within {R} m range {p.min():.1f}..{p.max():.1f} (dsm {d.min():.1f}..{d.max():.1f})')

def tiles(outdir):
    """1 km 타일: 101×101 격자점(10 m, 이웃 타일과 가장자리 공유), y = 고도 − datum(양재 복제 땅 ref), 2 cm 단위
    파일 = gzip( 머리 32 B: 'SGRD' u32, 판 u16, n u16, step f32, ox i32, oz i32, base f32, q f32, 0 u32  +  int16[n·n] 차분
      (첫 칸 = 값, 첫 열 = 위 칸과 차, 나머지 = 왼쪽 칸과 차; 값 = round((y − base)/q)) )  — 브라우저는 DecompressionStream('gzip')"""
    import hashlib
    G = np.load(f'{WORK}/ground.npy', mmap_mode='r')
    assert not np.isnan(np.asarray(G[::7, ::7])).any()
    # 높이 기준(datum): 양재 복제 구역 핵심(복제 땅 격자가 정확히 0 인 덩어리) 밑 맨땅의 가운데값 → 복제 핵심 y=0 과 이 땅이 턱 없이 만남.
    #  (yangjae.ground.json 의 ref 27.5 m 는 예전 굽기의 건물 메움이 실패해(건물 칸 = 고도 0 m) 4.9 m 낮게 잡힌 값 — 쓰지 않음)
    reps = []
    for area in ('yangjae',):
        gm = json.load(open(f'public/backdrop/{area}.ground.json', encoding='utf8'))
        a8 = np.asarray(Image.open(f'public/backdrop/{area}.ground.png').convert('RGB')).astype(np.int32)
        R = (a8[..., 0] * 256 + a8[..., 1]) / 10 - 100
        z = np.abs(R) < 0.05
        core = ndimage.binary_dilation(ndimage.binary_erosion(z)) & z
        lab, nl = ndimage.label(core); sz = ndimage.sum(core, lab, range(1, nl + 1))
        core = np.isin(lab, 1 + np.where(sz >= 20)[0])
        i0 = (gm['x0'] - X0) // STEP; j0 = (gm['z0'] - Z0) // STEP
        sub = np.asarray(G[j0:j0 + gm['n'], i0:i0 + gm['n']])
        reps.append({'area': area, 'coreElev': float(np.median(sub[core])), 'coreCells': int(core.sum())})
    datum = reps[0]['coreElev']
    for r in reps: r['off'] = round(r['coreElev'] - datum, 2)     # 복제 핵심 높이 (이 기준 y) — 양재 = 0
    os.makedirs(outdir, exist_ok=True)
    N, Q = 1000 // STEP + 1, 0.02
    index, total = {}, 0
    for tz in range(Z0 // 1000, Z1 // 1000):
        for tx in range(X0 // 1000, X1 // 1000):
            i0 = (tx * 1000 - X0) // STEP; j0 = (tz * 1000 - Z0) // STEP
            a = np.asarray(G[j0:j0 + N, i0:i0 + N], np.float64) - datum
            base = float(np.float32(math.floor(a.min() / Q) * Q))
            v = np.round((a - base) / Q).astype(np.int64)
            assert v.min() >= 0 and v.max() < 32767, (tx, tz, v.max())
            d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
            raw = struct.pack('<IHHfiiffI', 0x44524753, 1, N, float(STEP), tx * 1000, tz * 1000, base, Q, 0) + d.astype('<i2').tobytes()
            gz = gzip.compress(raw, 9, mtime=0)
            key = f'{tx}_{tz}'
            with open(f'{outdir}/{key}.bin', 'wb') as f: f.write(gz)
            index[key] = [len(gz), hashlib.md5(gz).hexdigest()[:8], round(float(a.min()), 1), round(float(a.max()), 1)]
            total += len(gz)
    prm = json.load(open(f'{WORK}/params.json', encoding='utf8'))
    json.dump({'version': 1, 'builtAt': time.strftime('%Y-%m-%dT%H:%M:%S'), 'datum': round(datum, 3), 'datumFrom': 'median bare earth under the yangjae replica core (y = elevation − datum)',
               'tile': 1000, 'step': STEP, 'n': N, 'q': Q, 'bounds': [X0, Z0, X1, Z1], 'replicas': reps,
               'src': 'Copernicus DEM GLO-30 (© DLR e.V. 2010-2014, © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the EU and ESA) − 건물·숲 (브이월드 GIS건물통합정보, © OpenStreetMap contributors) — scripts/seoul/terrain-bake.py',
               'params': prm, 'tiles': index}, open(f'{outdir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('tiles', len(index), 'MB', round(total / 1048576, 1))

if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'masks': masks()
    elif cmd == 'ground': ground()
    elif cmd == 'check': check()
    elif cmd == 'tiles': tiles(sys.argv[2])
