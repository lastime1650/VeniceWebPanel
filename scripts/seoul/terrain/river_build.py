# 한강 회랑 지형 v1 (terrain-river, 2026-12-14): 회랑 안 base DTM 을 버리고 공학 단면으로 다시 짓는다.
#   물 (W)      : 바닥 = 수위 − 0.5 (물가) → 안쪽 20 m 부터 수위 − 4 (한강 표준 단면, inferred — 2026-12-12 승인 규칙 그대로)
#   호안        : 물가선(수위) 에서 1:2 로 올라 둔치 판까지 (inferred 기울기, 표준 돌붙임)
#   둔치 판 (P) : NGII 표고점·등고선 꼭짓점 중 판 안쪽(물가 ≥ 10 m, 회랑 경계 ≥ 25 m, 다리 면 밖) 점들로 반경 250 m 가중 로버스트 평면 맞춤,
#                 50 m 격자에서 풀고 쌍선형으로 5 m 마디에. → 폭 50–150 m 물결이 원리적으로 생기지 않는다.
#   제방 비탈   : 회랑 경계(둑마루 = 지상 간선·제방 상단·법면 상단, 높이 = base 값) 에서 1:2.5 로 내려와 판과 만남
#   섬          : 회랑 밖 땅과 닿지 않은 덩이 → 제방 없음 (호안 + 판)
#  python -I -X utf8 scripts/seoul/terrain/river_build.py han <base_dir> <out_dir>
#   out_dir: base 의 모든 타일 + index.json (inputBaseHash, corridor) — 회랑·물 밖 마디는 base 와 같은 값
import sys, os, json, time, shutil
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *

REV = 2.0        # 호안 1:2
LEV = 2.5        # 제방 비탈 1:2.5
R_FIT = 250.0    # 판 맞춤 반경
C_FIT = 50.0     # 판 맞춤 격자


def plate_field(G, P, px, pz, ph, pw, L):
    """판 높이 (y): 50 m 격자마다 반경 R_FIT 가중(가우스 σ = R/2) 로버스트 평면 → 쌍선형. 점 부족하면 반경 2 배, 그래도 없으면 NaN"""
    tree = cKDTree(np.c_[px, pz])
    j, i = np.nonzero(P)
    cx = np.arange(G.x0 + (i.min() * G.S // C_FIT) * C_FIT - C_FIT, G.x0 + i.max() * G.S + 2 * C_FIT, C_FIT)
    cz = np.arange(G.z0 + (j.min() * G.S // C_FIT) * C_FIT - C_FIT, G.z0 + j.max() * G.S + 2 * C_FIT, C_FIT)
    # 판 마디가 300 m 안에 있는 굵은 칸만 계산
    Pc = ndimage.binary_dilation(P[::10, ::10], iterations=7)
    out = np.full((len(cz), len(cx)), np.nan); npts = np.zeros_like(out)
    for b, z in enumerate(cz):
        for a, x in enumerate(cx):
            jj = int(round((z - G.z0) / G.S / 10)); ii = int(round((x - G.x0) / G.S / 10))
            if not (0 <= jj < Pc.shape[0] and 0 <= ii < Pc.shape[1]) or not Pc[jj, ii]: continue
            for R in (R_FIT, 2 * R_FIT):
                k = tree.query_ball_point([x, z], R)
                if len(k) >= 6: break
            if len(k) < 6: continue
            k = np.asarray(k); dx = px[k] - x; dz = pz[k] - z
            w0 = pw[k] * np.exp(-0.5 * (dx * dx + dz * dz) / (R / 2) ** 2)
            A = np.c_[np.ones(len(k)), dx / 100, dz / 100]; w = w0.copy()
            for it in range(4):
                sw = np.sqrt(w)
                coef, *_ = np.linalg.lstsq(A * sw[:, None], ph[k] * sw, rcond=None)
                r = ph[k] - A @ coef
                s = max(0.3, 1.4826 * np.median(np.abs(r)))
                w = w0 / (1 + (r / (2 * s)) ** 2)                       # Cauchy
            # 기울기 제한: 판은 살짝 기운 면 (≤ 1 %)
            g = np.hypot(coef[1], coef[2]) / 100
            if g > 0.01:
                coef[1:] *= 0.01 / g
                coef[0] = np.sum(w * (ph[k] - A[:, 1:] @ coef[1:])) / np.sum(w)
            out[b, a] = coef[0]; npts[b, a] = len(k)
    # 빈 칸 채움 (가장 가까운 값) 후 50 m 격자를 5 m 로
    ok = np.isfinite(out)
    if not ok.any(): return np.full(P.shape, np.nan), (cx, cz, out)
    _, (jj, ii) = ndimage.distance_transform_edt(~ok, return_indices=True)
    filled = out[jj, ii]
    filled = ndimage.gaussian_filter(filled, 1.0)                          # 칸 사이 이음만 (σ 50 m)
    Xn = G.xs(); Zn = G.zs()
    fj = (Zn - cz[0]) / C_FIT; fi = (Xn - cx[0]) / C_FIT
    Hp = ndimage.map_coordinates(filled, np.meshgrid(fj, fi, indexing='ij'), order=1, mode='nearest').astype(np.float32)
    return Hp, (cx, cz, np.where(ok, out, np.nan))


def build(base_dir, out_dir):
    t0 = time.time()
    d = np.load(os.path.join(RWORK, 'han_corridor.npz'))
    G0 = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    C0, W0 = d['C'], d['W']
    # 회랑 + 그 둘레 물 상자로 자름 (메모리)
    jj, ii = np.nonzero(ndimage.binary_dilation(C0, iterations=4))
    G = Grid(G0.x0 + ii.min() * G0.S - 300, G0.z0 + jj.min() * G0.S - 300, G0.x0 + ii.max() * G0.S + 300, G0.z0 + jj.max() * G0.S + 300)
    sj = slice(int((G.z0 - G0.z0) / G.S), int((G.z0 - G0.z0) / G.S) + G.nz); si = slice(int((G.x0 - G0.x0) / G.S), int((G.x0 - G0.x0) / G.S) + G.nx)
    C = C0[sj, si].copy(); W = W0[sj, si].copy(); L = d['L'][sj, si].copy(); del C0, W0
    log('grid', G.nx, G.nz, 'corridor nodes', int(C.sum()))
    B = mosaic(base_dir, G)
    # 물은 서울 안 한강 물만 (회랑과 이어진 것)
    lab, n = ndimage.label(W | C); keep = np.unique(lab[C]); W &= np.isin(lab, keep[keep > 0])
    O = ~C & ~W                                       # 회랑 밖 땅
    dW = ndimage.distance_transform_edt(~W) * G.S
    dO, (oj, oi) = ndimage.distance_transform_edt(~O, return_indices=True); dO *= G.S
    Hc = B[oj, oi]                                    # 가장 가까운 회랑 밖 땅 높이 (둑마루)
    # 섬: 회랑 밖 땅에 닿지 않는 덩이
    lc, nc = ndimage.label(C)
    touch = np.unique(lc[ndimage.binary_dilation(O, iterations=2) & C])
    island = C & ~np.isin(lc, touch)
    log('islands nodes', int(island.sum()))
    # 판 자료점
    N = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
    m = (N['x'] > G.x0) & (N['x'] < G.x1) & (N['z'] > G.z0) & (N['z'] < G.z1)
    px, pz, ph, pk = N['x'][m].astype(float), N['z'][m].astype(float), N['h'][m].astype(float) - DATUM, N['kind'][m]
    pj, pi = G.ij(px, pz)
    import shapely
    from shapely.ops import unary_union
    BRu = unary_union([p for k, g, a in c5k('N3A_A0070000') for p in [poly_from_rings(g)] if p is not None])
    BRm = G.rasterize(BRu.buffer(3))
    interior = C & (dW >= 10) & ((dO >= 25) | island) & ~BRm
    sel = interior[pj, pi]
    px, pz, ph, pk = px[sel], pz[sel], ph[sel], pk[sel]
    pw = np.where(pk == 1, 1.0, 0.15)                 # 표고점 1, 등고선 꼭짓점 0.15 (꼭짓점은 ≤ 4 m 간격 → 25 m 선 토막 ≈ 표고점 하나)
    log('plate data points', len(px), 'spots', int((pk == 1).sum()))
    Hp, coarse = plate_field(G, C, px, pz, ph, pw, L)
    # 판은 물 위 1.5 m 이상, 둑마루 아래 (판이 둑마루보다 높게 맞춰지면 둑마루 높이로)
    Hp = np.maximum(Hp, L + 1.5)
    # 단면 합성
    zin = np.minimum(L + dW / REV, Hp)
    Hcc = np.where(island, zin, Hc)
    span = np.abs(zin - Hcc) * LEV + 5.0
    t = np.clip(dO / span, 0, 1); t = np.where(island, 1.0, t)
    Z = Hcc + (zin - Hcc) * t
    # 물: 표준 단면
    dIn = ndimage.distance_transform_edt(W) * G.S
    tt = np.clip(dIn / 20.0, 0, 1); tt = tt * tt * (3 - 2 * tt)
    Zw = L - 0.5 - 3.5 * tt
    # 자료가 확인하는 지형 (다리 접속 성토·나들목 경사로·둔덕): NGII 점이 모형과 1 m 넘게 어긋나고 base 가 그 점을 따르는 곳 → base 를 둘레 15 m 깃털로 살림
    am = (N['x'] > G.x0) & (N['x'] < G.x1) & (N['z'] > G.z0) & (N['z'] < G.z1)
    ax_, az_, ah_ = N['x'][am].astype(float), N['z'][am].astype(float), N['h'][am].astype(float) - DATUM
    aj, ai = G.ij(ax_, az_); ok_ = G.inside(aj, ai)
    ax_, az_, ah_, aj, ai = ax_[ok_], az_[ok_], ah_[ok_], aj[ok_], ai[ok_]
    inC = C[aj, ai] & ~W[aj, ai]
    rm = ah_ - G.sample(Z, ax_, az_); rb = ah_ - G.sample(np.nan_to_num(B), ax_, az_)
    feat = inC & (np.abs(rm) > 1.0) & (np.abs(rb) < 0.5)
    FM = np.zeros(C.shape, bool); FM[aj[feat], ai[feat]] = True
    # 외톨이 꼭짓점 하나는 빼고 (둘레 20 m 안 같은 표시 2 개 이상), 표고점은 하나로도
    cnt = ndimage.uniform_filter(FM.astype(float), 9) * 81
    sp_ = np.zeros(C.shape, bool); sp_[aj[feat & (N['kind'][am][ok_] == 1)], ai[feat & (N['kind'][am][ok_] == 1)]] = True
    FM = (FM & (cnt >= 2)) | sp_
    dF = ndimage.distance_transform_edt(~FM) * G.S
    wF = np.clip(1 - (dF - 10) / 15, 0, 1); wF = wF * wF * (3 - 2 * wF)
    wF = np.where(C & np.isfinite(B), wF, 0)
    Z = Z + wF * (np.nan_to_num(B) - Z)
    log('data-feature nodes kept from base (w>0.5)', int((wF > 0.5).sum()), 'points', int(feat.sum()))
    NEW = np.where(W, Zw, np.where(C, Z, B)).astype(np.float32)
    MASK = (W | C)
    # 잔차 (자료점 전부: 회랑 안)
    allm = MASK[G.ij(N['x'][m], N['z'][m])[0].clip(0, G.nz - 1), G.ij(N['x'][m], N['z'][m])[1].clip(0, G.nx - 1)] & C[G.ij(N['x'][m], N['z'][m])[0].clip(0, G.nz - 1), G.ij(N['x'][m], N['z'][m])[1].clip(0, G.nx - 1)]
    rx, rz, rh, rk = N['x'][m][allm], N['z'][m][allm], N['h'][m][allm] - DATUM, N['kind'][m][allm]
    res = rh - G.sample(NEW, rx, rz); resB = rh - G.sample(np.nan_to_num(B), rx, rz)
    rep = dict(corridorNodes=int(C.sum()), waterNodes=int(W.sum()), islandNodes=int(island.sum()), plateDataPoints=int(len(px)),
               spotResidual=dict(n=int((rk == 1).sum()), new_med_abs=round(float(np.median(np.abs(res[rk == 1]))), 3), new_p90_abs=round(float(np.percentile(np.abs(res[rk == 1]), 90)), 3),
                                 base_med_abs=round(float(np.median(np.abs(resB[rk == 1]))), 3)),
               contourResidual=dict(n=int((rk == 0).sum()), new_med_abs=round(float(np.median(np.abs(res[rk == 0]))), 3), new_p90_abs=round(float(np.percentile(np.abs(res[rk == 0]), 90)), 3)))
    log(json.dumps(rep, ensure_ascii=False))
    np.savez_compressed(os.path.join(RWORK, 'han_v1_grid.npz'), wF=wF.astype(np.float32), NEW=NEW, B=B, MASK=MASK, C=C, W=W, island=island, Hp=Hp, Hc=Hcc, L=L, dW=dW.astype(np.float32), dO=dO.astype(np.float32),
                        x0=G.x0, z0=G.z0, x1=G.x1, z1=G.z1, S=G.S, res=np.c_[rx, rz, rh, rk, res])
    write_tiles(base_dir, out_dir, G, NEW, MASK, rep)
    log('done', round(time.time() - t0), 's')


def write_tiles(base_dir, out_dir, G, NEW, MASK, rep, what='한강 회랑 공학 단면 v1 (inferred)'):
    from PIL import Image
    os.makedirs(os.path.join(out_dir, 'corridor'), exist_ok=True)
    """base 타일마다: MASK 안 마디만 NEW 값으로 (2 cm 양자화), 밖은 base 정수값 그대로 (base 오프셋을 q 의 정수배로만 옮김)"""
    import hashlib
    os.makedirs(out_dir, exist_ok=True)
    idx = json.load(open(f'{base_dir}/index.json', encoding='utf8'))
    out_tiles = {}; changed = 0; nodes = 0; outside_bad = 0
    for key, meta in idx['tiles'].items():
        tx, tz = map(int, key.split('_'))
        src = f'{base_dir}/{key}.bin'
        inG = G.x0 <= tx * 1000 and (tx + 1) * 1000 <= G.x1 and G.z0 <= tz * 1000 and (tz + 1) * 1000 <= G.z1
        sj = si = None
        if inG:
            sj, si = G.tile_slice(tx, tz); mk = MASK[sj, si]
        if not inG or not mk.any():
            shutil.copyfile(src, f'{out_dir}/{key}.bin'); out_tiles[key] = meta; continue
        t = dec_tile(src); q = t['q']; base = t['base']; v0 = t['v']
        nv = np.round((NEW[sj, si].astype(np.float64) - base) / q).astype(np.int64)
        v = np.where(mk, nv, v0)
        sh = max(0, -int(v.min())); nb = float(np.float32(base - sh * q)); vv = v + sh
        assert vv.max() < 32767, key
        n = t['n']
        dd = vv.copy(); dd[:, 1:] = vv[:, 1:] - vv[:, :-1]; dd[1:, 0] = vv[1:, 0] - vv[:-1, 0]
        import struct, gzip
        raw = struct.pack('<IHHfiiffI', 0x44524753, 1, n, float(t['step']), tx * 1000, tz * 1000, nb, q, 0) + dd.astype('<i2').tobytes()
        gz = gzip.compress(raw, 9, mtime=0)
        open(f'{out_dir}/{key}.bin', 'wb').write(gz)
        av = nb + vv * q
        outside_bad += int(np.sum(np.abs(av - (base + v0 * q))[~mk] > 1e-4))
        out_tiles[key] = [len(gz), hashlib.md5(gz).hexdigest()[:8], round(float(av.min()), 1), round(float(av.max()), 1)]
        Image.fromarray((mk * 255).astype(np.uint8)).save(os.path.join(out_dir, 'corridor', f'{key}.png'), optimize=True)   # 계약: 회랑(바꾼 마디) 마스크
        changed += 1; nodes += int(mk.sum())
    idx['tiles'] = out_tiles; idx['builtAt'] = time.strftime('%Y-%m-%dT%H:%M:%S')
    idx['inputBaseHash'] = base_hash(base_dir)
    idx.pop('baseHash', None)
    idx['corridor'] = {'format': 'corridor/<key>.png — 201×201 8-bit, 255 = node replaced by terrain-river (water + corridor land), 0 = base value kept byte-for-byte', 'tiles': changed, 'nodes': nodes}
    idx['inferred'] = [i for i in idx.get('inferred', []) if not (i.get('what', '').startswith('한강') or i.get('what', '').startswith('하천 바닥') or i.get('what', '').startswith('수변'))]
    idx.setdefault('inferred', []).append({'what': what, 'by': 'terrain-river',
        'rule': rep.get('method', '') + ' | water: Han std section (level − 0.5 → − 4 at 20 m), lakes/wide streams (level − 0.5 → − 2.5 at 15 m), streams (level − 0.3 → − 1.0 at 5 m); levels: river_levels.py',
        'nodes': nodes, 'tiles': changed, 'report': rep})
    idx['src'] = idx.get('src', '').split(' · 하천 바닥')[0] + ' · 수변 회랑: terrain-river (NGII 1:5,000 수면·제방·법면·옹벽·표고점·등고선, 한강홍수통제소 수위) — river_solve.py'
    json.dump(idx, open(f'{out_dir}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
    log('tiles changed', changed, 'nodes', nodes, 'outside-mask value changes', outside_bad)


if __name__ == '__main__':
    if sys.argv[1] == 'han':
        build(sys.argv[2], sys.argv[3])
