# 한강 회랑 마스크 (terrain-river, 2026-12-14)
#  회랑 = 한강 수면(NGII E0032111 하천 수면 면 중 한강 실폭 조각에 든 것)에서 물길 밖으로 퍼진 땅 중
#    - 지상 차로(정밀도로지도 A2 링크, A3 Kind 1 교량·고가·터널 빼고, 땅과 2.5 m 안) 를 넘지 않고
#    - 땅 < 수면 + HCAP 이고, 물에서 DMAX 안인 마디. = 제외지(둔치·호안·제방 물쪽 비탈)
#  둑마루 = 회랑 경계의 지상 차로 (올림픽대로·강변북로 등). 그 노면 높이는 base(hdfit) 에 이미 맞춰져 있다.
#  python -I -X utf8 scripts/seoul/terrain/river_corridor.py han [base_dir]   → data/seoul/ground/river/han_corridor.npz
import sys, os, json, pickle
import numpy as np
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *

HCAP = 10.0      # 수면 위 (m): 둔치(수면 + 2–9) 까지만 퍼짐. 제방 비탈 윗부분은 아래 slope 단계에서 붙임
DMAX = 900.0     # 물에서 (m)
NAMED = ('올림픽대로', '강변북로', '동부간선도로', '내부순환도로', '북부간선도로', '서부간선도로', '노들로', '자유로', '김포한강로', '경인고속도로', '분당수서간고속화도로', '강남순환로')


def ngii_barrier_lines(G, HW, kinds=('road', 'levee')):
    """NGII 도로 중심선 중 간선(3 차로 이상·국도·지방도·고속국도·이름 있는 도시고속도로) + 제방 상단(C005 BKU001) + 법면 상단(F003 SJU001). 한강 다리 면(물에 닿는 A007) 안은 뺌"""
    import shapely
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    box = shapely.box(G.x0, G.z0, G.x1, G.z1)
    br = [p for k, g, a in c5k('N3A_A0070000') for p in [poly_from_rings(g)] if p is not None and p.intersects(HW)]
    BR = unary_union(br).buffer(6); shapely.prepare(BR)
    out = []
    def add(P):
        l = LineString(P)
        if not l.intersects(box): return
        if BR.intersects(l): l = l.difference(BR)
        for q in shapely.get_parts(l):
            if q.length > 1: out.append(np.asarray(q.coords))
    for k, g, r in (c5k('N3L_A0020000') if 'road' in kinds else []):
        nm = (r.get('NAME', '') or '').strip()
        try: ln = int(str(r.get('RDLN', '0')).strip() or 0)
        except ValueError: ln = 0
        if ln >= 3 or r.get('SCLS') in ('A0023211', 'A0023212', 'A0023213') or any(n in nm for n in NAMED):
            for P in g:
                if len(P) >= 2: add(P)
    for k, g, r in (c5k('N3L_C0050000') if 'levee' in kinds else []):
        if r.get('UDDI') == 'BKU001':
            for P in g:
                if len(P) >= 2: add(P)
    for k, g, r in (c5k('N3L_F0030000') if 'levee' in kinds else []):
        if r.get('UDDI') == 'SJU001':
            for P in g:
                if len(P) >= 2: add(P)
    return out


def _disk(r):
    y, x = np.mgrid[-r:r + 1, -r:r + 1]; return (x * x + y * y) <= r * r


def abutment_mask(G, B, L, HW, BAR=None):
    """한강 다리 면(+20 m) 안에서 땅이 수면 + 6 m 이상이고 막는 선(길·제방) 40 m 안인 마디 = 교대·접속부·둑 위 (구조물 모형이 그 땅에 맞춰 있음) → 회랑에서 뺌.
    둔치 가운데의 다리 밑은 남김"""
    from shapely.ops import unary_union
    br = [p for k, g, a in c5k('N3A_A0070000') for p in [poly_from_rings(g)] if p is not None and p.intersects(HW)]
    M = G.rasterize(unary_union(br).buffer(20))
    out = M & np.isfinite(B) & ((B - L) >= 6.0)
    if BAR is not None and out.any():
        near = ndimage.binary_dilation(BAR, structure=_disk(8))       # 40 m
        out &= near
    return out


def han_water():
    import shapely, dtm
    from shapely.ops import unary_union
    cp = os.path.join(RWORK, 'han_geom.pkl')
    if os.path.exists(cp): return pickle.load(open(cp, 'rb'))
    U, R, HANP, loc = dtm.river_geoms()
    E3 = [p for k, g, a in c5k('N3A_E0032111') for p in [poly_from_rings(g)] if p is not None]
    E3U = unary_union(E3)
    parts = [p for p in shapely.get_parts(E3U) if p.intersection(HANP).area > 0.3 * p.area]
    HW = unary_union(parts)
    out = dict(HW=HW, HANP=HANP, E3=E3U, E1=U, R=R)
    pickle.dump(out, open(cp, 'wb'))
    return out


def han_level(x):
    """한강 관리 수위 y (2026-12-12 한강홍수통제소 값, dtm.py riverbed 의 hlev 와 같음) — R1 에서 근거 갱신 예정"""
    hj = json.load(open(os.path.join(ROOT, 'data/seoul/structures-work/han-levels.json'), encoding='utf8'))
    ST = [(-25500, '행주대교'), (-11300, '한강대교'), (-9900, '잠수교'), (-3300, '청담대교')]
    el = {s['name']: s['el'] for s in hj['stations']}
    xs = [a for a, _ in ST]; ys = [el[n] for _, n in ST]
    up = el.get('광진교', 6.52)
    return np.where(np.asarray(x) > -2028, up, np.interp(x, xs, ys)) - DATUM


def build(base_dir):
    g = han_water(); HW = g['HW']
    b = HW.intersection(g['HANP'].buffer(40)).bounds              # 한강 본류 물 범위로 (지천 물까지 넣으면 격자가 2.5 배)
    G = Grid(b[0] - 1200, b[1] - 1200, b[2] + 1200, b[3] + 1200)
    log('grid', G.nx, G.nz, G.x0, G.z0)
    B = mosaic(base_dir, G)
    # 한강 본류 물만 (한강 실폭 조각 + 40 m). 같은 NGII 수면 면이 중랑천·청계천·탄천 등으로 이어져 있으므로 그 지천 물은 막는 것으로 (지천 회랑은 수위 모형 뒤 따로)
    import shapely
    HM = HW.intersection(g['HANP'].buffer(40))
    W = G.rasterize(HM)
    TRIB = G.rasterize(HW) & ~W
    log('Han main water km2', round(W.sum() * G.S ** 2 / 1e6, 2), 'tributary water (barrier) km2', round(TRIB.sum() * G.S ** 2 / 1e6, 2))
    D = ndimage.distance_transform_edt(~W) * G.S
    X = G.xs()[None, :]; L = han_level(np.broadcast_to(X, (1, G.nx)))[0][None, :]
    # 지상 차로 (막는 선)
    H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
    hx, hz, hh, sk, lid = H['x'], H['z'], H['h'] - DATUM, H['sk'], H['lid']
    m = (hx > G.x0) & (hx < G.x1) & (hz > G.z0) & (hz < G.z1)
    hx, hz, hh, sk, lid = hx[m], hz[m], hh[m], sk[m], lid[m]
    gb = G.sample(np.nan_to_num(B, nan=-99), hx, hz)
    ok = (sk != 1) & (np.abs(hh - gb) < 2.5)
    lines = []
    order = np.argsort(lid, kind='stable')
    hx, hz, ok, lid = hx[order], hz[order], ok[order], lid[order]
    cut = np.nonzero(np.diff(lid) != 0)[0] + 1
    for a, c in zip(np.r_[0, cut], np.r_[cut, len(lid)]):
        o = ok[a:c]
        # 연속된 지상 구간만 선으로
        seg = np.split(np.arange(a, c), np.nonzero(np.diff(o.astype(int)) != 0)[0] + 1)
        for s_ in seg:
            if len(s_) >= 2 and ok[s_[0]]: lines.append(np.c_[hx[s_], hz[s_]])
    BAR = G.draw_lines(lines, width_px=3)
    NB = G.draw_lines(ngii_barrier_lines(G, HW, ('road',)), width_px=2)
    NL = G.draw_lines(ngii_barrier_lines(G, HW, ('levee',)), width_px=2)
    log('ngii barrier nodes road', int(NB.sum()), 'levee/slope tops', int(NL.sum()))
    BAR = BAR | NB
    # 큰 건물 (≥ 400 m², 10 m 둘레) — 둔치 안 건물은 매점·화장실 크기. 물재생센터 같은 강가 시설을 막음
    import shapely
    big = []
    box = shapely.box(G.x0, G.z0, G.x1, G.z1)
    for k, g, a in c5k('N3A_B0010000'):
        P0 = g[0]
        if P0[:, 0].max() < G.x0 or P0[:, 0].min() > G.x1 or P0[:, 1].max() < G.z0 or P0[:, 1].min() > G.z1: continue
        if abs(sarea(P0)) < 400: continue
        p = poly_from_rings(g)
        if p is not None and p.area >= 400: big.append(p.buffer(10))
    BB = G.rasterize(shapely.union_all(big)) if big else np.zeros_like(BAR)
    log('big-building barrier nodes', int(BB.sum()), 'buildings', len(big))
    BAR = BAR | BB
    # 막는 선 틈 메우기: 60 m 안 틈(물길 밑 통로·램프 사이) 은 닫음 — 강서 개화천 통로로 서남물재생센터가 회랑에 들던 것
    BAR = BAR | ndimage.binary_closing(BAR, structure=_disk(6)) | NL      # 도로·건물 틈만 닫고, 제방·법면 상단 선은 닫지 않고 더함 (물가 호안 상단과 도로가 붙지 않게)
    log('barrier lines', len(lines), 'nodes', int(BAR.sum()))
    E = B - L
    # 서울 경계 (NGII G001) 안만: 밖은 1:5,000 자료가 없음 (GLO-30 땅, terrain-core 몫)
    import shapely
    seoul = [p for k, g, a in c5k('N3A_G0010000') if a.get('NAME', '').strip() == '서울특별시' for p in [poly_from_rings(g)] if p is not None]
    SE = G.rasterize(seoul[0].buffer(-20))
    ABUT = abutment_mask(G, B, L, HW, BAR); log('abutment nodes', int(ABUT.sum()))
    pas = (~BAR) & ~ABUT & ~TRIB & (E < HCAP) & (D <= DMAX) & np.isfinite(B) & SE
    lab, n = ndimage.label(pas | W)
    keep = np.unique(lab[W]); keep = keep[keep > 0]
    C = np.isin(lab, keep) & ~W
    # 회랑 안 작은 구멍 (< 3 ha: 공원 안 건물·시설 자리) 은 메움 → 판으로
    holes = ndimage.binary_fill_holes(C | W) & ~(C | W)
    hl, hn = ndimage.label(holes)
    if hn:
        hs = ndimage.sum(holes, hl, range(1, hn + 1)) * G.S ** 2
        small = np.isin(hl, 1 + np.nonzero(hs < 3e4)[0])
        C |= small & SE & ~TRIB & ~ABUT
        log('filled holes', int(small.sum()), 'of', hn)
    log('corridor land nodes', int(C.sum()), 'km2', round(C.sum() * G.S ** 2 / 1e6, 2), 'water km2', round(W.sum() * G.S ** 2 / 1e6, 2))
    np.savez_compressed(os.path.join(RWORK, 'han_corridor.npz'), C=C, SE=SE, W=W, BAR=BAR, D=D.astype(np.float32), B=B, L=np.broadcast_to(L, B.shape).astype(np.float32),
                        x0=G.x0, z0=G.z0, x1=G.x1, z1=G.z1, S=G.S)
    return G


def level_mosaic(G, path=os.path.join(RWORK, 'water_level.npz'), with_class=False):
    Z = np.load(path); L = np.full((G.nz, G.nx), np.nan, np.float32)
    K = np.zeros((G.nz, G.nx), np.int8)
    for k in Z.files:
        if '_' not in k: continue
        if k.startswith('cls'):
            tx, tz = map(int, k[3:].split('_'))
            if not (G.x0 <= tx * 1000 and (tx + 1) * 1000 <= G.x1 and G.z0 <= tz * 1000 and (tz + 1) * 1000 <= G.z1): continue
            sj, si = G.tile_slice(tx, tz); t = Z[k]; m = t > 0
            blk = K[sj, si]; blk[m] = t[m]
            continue
        tx, tz = map(int, k.split('_'))
        if not (G.x0 <= tx * 1000 and (tx + 1) * 1000 <= G.x1 and G.z0 <= tz * 1000 and (tz + 1) * 1000 <= G.z1): continue
        sj, si = G.tile_slice(tx, tz); t = Z[k]; m = np.isfinite(t)
        blk = L[sj, si]; blk[m] = t[m]
    return (L, K) if with_class else L


def build_all(base_dir, bounds=None, out='all_corridor.npz'):
    """서울 모든 물 (한강 본류·지천·호수): 물 = 수위 격자(river_levels.py) 가 있는 마디. 회랑 = 물에서 퍼진 땅 (막는 선 같음).
    한계: 한강 본류 마디에 가까우면 HCAP 10 m·900 m, 그 밖 6 m·250 m (지천 둑마루는 수면 + 4–8 m)."""
    import shapely
    g = han_water()
    seoul = [p for k, gg, a in c5k('N3A_G0010000') if a.get('NAME', '').strip() == '서울특별시' for p in [poly_from_rings(gg)] if p is not None][0]
    b = bounds or seoul.bounds
    G = Grid(b[0] - 300, b[1] - 300, b[2] + 300, b[3] + 300)
    log('grid', G.nx, G.nz)
    L, K = level_mosaic(G, with_class=True)
    L[K == 0] = np.nan                                             # 종류 없는 물(수위 못 정함) 은 물로 안 씀
    W = np.isfinite(L)
    HM = G.rasterize(g['HW'].intersection(g['HANP'].buffer(40))) & W
    B = mosaic(base_dir, G)
    IX = np.zeros((2, G.nz, G.nx), np.int32)
    ndimage.distance_transform_edt(~W, return_distances=False, return_indices=True, indices=IX)
    # 물 폭: 물 안 마디의 물가까지 거리(반폭) 를 50 m 안 최댓값으로 → 물 폭 ≈ 2 × 반폭
    HWD = (ndimage.distance_transform_edt(W) * G.S).astype(np.float32)
    HWD = ndimage.maximum_filter(HWD, 11)
    D = np.empty((G.nz, G.nx), np.float32); Ln = np.empty((G.nz, G.nx), np.float32); han_near = np.empty((G.nz, G.nx), bool); wid = np.empty((G.nz, G.nx), np.float32); lake = np.empty((G.nz, G.nx), bool)
    jr = np.arange(G.nz, dtype=np.float32)[:, None]; ir = np.arange(G.nx, dtype=np.float32)[None, :]
    for a in range(0, G.nz, 500):
        sl = slice(a, a + 500); wj, wi = IX[0, sl], IX[1, sl]
        D[sl] = np.hypot(jr[sl] - wj, ir - wi) * G.S; Ln[sl] = L[wj, wi]; han_near[sl] = HM[wj, wi]; wid[sl] = 2 * HWD[wj, wi]; lake[sl] = K[wj, wi] == 3
    del IX, HWD
    SE = G.rasterize(seoul.buffer(-20))
    BAR = np.zeros(W.shape, bool)
    # 막는 선: 지상 HD 차로 + NGII 간선·제방·법면 상단 + 큰 건물 (build 와 같은 규칙)
    H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
    hx, hz, hh, sk, lid = H['x'], H['z'], H['h'] - DATUM, H['sk'], H['lid']
    m = (hx > G.x0) & (hx < G.x1) & (hz > G.z0) & (hz < G.z1); hx, hz, hh, sk, lid = hx[m], hz[m], hh[m], sk[m], lid[m]
    gb = G.sample(np.nan_to_num(B, nan=-99), hx, hz); ok = (sk != 1) & (np.abs(hh - gb) < 2.5)
    order = np.argsort(lid, kind='stable'); hx, hz, ok, lid = hx[order], hz[order], ok[order], lid[order]
    cut = np.nonzero(np.diff(lid) != 0)[0] + 1; lines = []
    for a, c in zip(np.r_[0, cut], np.r_[cut, len(lid)]):
        o = ok[a:c]
        for s_ in np.split(np.arange(a, c), np.nonzero(np.diff(o.astype(int)) != 0)[0] + 1):
            if len(s_) >= 2 and ok[s_[0]]: lines.append(np.c_[hx[s_], hz[s_]])
    BAR |= G.draw_lines(lines, width_px=3); del lines
    BAR |= G.draw_lines(ngii_barrier_lines(G, g['HW'], ('road',)), width_px=2)
    NL = G.draw_lines(ngii_barrier_lines(G, g['HW'], ('levee',)), width_px=2)
    big = []
    for k, gg, a in c5k('N3A_B0010000'):
        P0 = gg[0]
        if abs(sarea(P0)) < 400: continue
        p = poly_from_rings(gg)
        if p is not None and p.area >= 400: big.append(p.buffer(10))
    BAR |= G.rasterize(shapely.union_all(big)); del big
    BAR |= ndimage.binary_closing(BAR, structure=_disk(6)); BAR |= NL; del NL
    E = B - Ln
    # 한계: 한강 본류 10 m·900 m. 그 밖은 물 폭에 비례 (둔치 폭 ≈ 물 폭의 몇 배): 20 m + 5 × 폭, 250 m 까지. 작은 연못·좁은 개울은 둑만
    hcap = np.where(han_near, HCAP, np.where(lake, 3.0, 6.0))
    dmax = np.where(han_near, DMAX, np.where(lake, 25.0, np.clip(20 + 5 * wid, 20, 200)))      # 호수·연못: 물가 25 m 띠만
    ABUT = abutment_mask(G, B, Ln, g['HW'], BAR)
    pas = (~BAR) & ~ABUT & (E < hcap) & (D <= dmax) & np.isfinite(B) & SE
    lab, n = ndimage.label(pas | W)
    keep = np.unique(lab[W]); keep = keep[keep > 0]
    C = np.isin(lab, keep) & ~W & SE
    holes = ndimage.binary_fill_holes(C | W) & ~(C | W)
    hl, hn = ndimage.label(holes)
    if hn:
        hs = ndimage.sum(holes, hl, range(1, hn + 1)) * G.S ** 2
        C |= np.isin(hl, 1 + np.nonzero(hs < 3e4)[0]) & SE & ~ABUT
    log('all-water corridor land km2', round(C.sum() * G.S ** 2 / 1e6, 2), 'water km2', round(W.sum() * G.S ** 2 / 1e6, 2), 'han-main water km2', round(HM.sum() * G.S ** 2 / 1e6, 2))
    np.savez_compressed(os.path.join(RWORK, out), C=C, W=W, HM=HM, K=K, BAR=BAR, L=np.where(W, L, Ln).astype(np.float32), D=D, x0=G.x0, z0=G.z0, x1=G.x1, z1=G.z1, S=G.S)
    return G


if __name__ == '__main__':
    os.makedirs(RWORK, exist_ok=True)
    if sys.argv[1] == 'all':
        build_all(sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data/seoul/ground/work/base-hdfit'))
    elif sys.argv[1] == 'han':
        build(sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data/seoul/ground/work/base-hdfit'))

