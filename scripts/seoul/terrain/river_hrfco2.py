# HRFCO 수위관측소 단면 ↔ 한강 다리 (terrain-river, 2026-12-14)
#  관측소 제원(위치) 표는 공공데이터포털에 없음 (검색 2026-12-14) → 관측소 = 이름의 다리 위 (수위표가 교각에 있다).
#  1) 관측소 코드 ↔ 다리: 코드는 하류에서 상류로 작아진다. 너비 900 m 넘는 단면만 본류. 다리 축 위 NGII 물 너비와 비교.
#  2) 어긋남: 다리 축 위 내 물가선 두 점(본류 첫·끝 물 마디)과 HRFCO 단면의 수위 교차 두 점을 맞춤 (방향 둘 다 시험, 축척 1).
#  3) 깊이: 관측소마다 물 밑 점(수위 − 1 아래) 깊이 중앙·p75 → data/seoul/ground/river/hrfco-depth.json (강 방향 x 로 보간해 바닥에 씀)
#  4) 물 밖 점 |base − HRFCO|, |v5 − HRFCO| (v5 창 있는 다리) → 그림 refs/terrain/river/hrfco2-*.png
#  python -I -X utf8 scripts/seoul/terrain/river_hrfco2.py
import sys, os, json, pickle, csv, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import river_sect as rs
from river_corridor import han_level
from shapely.ops import unary_union
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
CSV = os.path.join(RWORK, 'hrfco/sections-utf8.csv')
# 수위표가 있는 서울 한강 다리 (하류 → 상류). 코드는 같은 순서로 작아진다.
GAUGE_BRIDGES = ['행주대교', '한강대교', '반포대교', '청담대교', '잠실대교', '광진교']


def sections():
    by = collections.defaultdict(list)
    for r in list(csv.reader(open(CSV, encoding='utf8')))[1:]:
        if r[2].startswith('9999'): by[r[0]].append((int(r[3]), float(r[4]), float(r[5])))
    return {k: np.array(sorted(v))[:, 1:] for k, v in by.items()}


def axis(nm):
    hb = rs.han_bridges()[nm]; U = hb['U']; r = U.minimum_rotated_rectangle; c = np.asarray(r.exterior.coords)[:4]
    e = [np.linalg.norm(c[(i + 1) % 4] - c[i]) for i in range(4)]; i = int(np.argmax(e))
    a, b = c[i], c[(i + 1) % 4]; mid = (a + b) / 2 + (c[(i + 2) % 4] - c[(i + 1) % 4]) / 2
    u = (b - a) / np.linalg.norm(b - a); L = max(e) / 2 + 300
    pa, pb = mid - u * L, mid + u * L
    if pa[1] > pb[1]: pa, pb = pb, pa
    return pa, pb


def crossings(d, h, lv):
    s = np.sign(h - lv); k = np.nonzero(s[:-1] != s[1:])[0]
    xs = [d[i] + (lv - h[i]) * (d[i + 1] - d[i]) / (h[i + 1] - h[i]) for i in k]
    return xs


def main():
    S = sections()
    main_codes = sorted([c for c, v in S.items() if c.startswith('101') and (v[:, 0].max() - v[:, 0].min()) > 900 and v[:, 1].min() < 0], key=lambda c: -int(c))
    d = np.load(os.path.join(RWORK, 'han_corridor.npz')); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1'])); W = d['W']
    B = None
    rows = []
    # 다리 축 위 물 너비
    ax_info = {}
    for nm in GAUGE_BRIDGES:
        pa, pb = axis(nm); Ln = np.linalg.norm(pb - pa); t = np.arange(0, Ln, 1.0); X = pa[0] + (pb - pa)[0] * t / Ln; Z = pa[1] + (pb - pa)[1] * t / Ln
        jj, ii = G.ij(X, Z); ok = G.inside(jj, ii); w = np.zeros(len(t), bool); w[ok] = W[jj[ok], ii[ok]]
        wi = np.nonzero(w)[0]
        ax_info[nm] = dict(pa=pa, pb=pb, t=t, X=X, Z=Z, w0=float(t[wi.min()]) if len(wi) else None, w1=float(t[wi.max()]) if len(wi) else None, lv=float(han_level((pa[0] + pb[0]) / 2)) + DATUM)
    # 코드 ↔ 다리: 코드는 하류에서 상류로 작아진다 (1019630 행주 … 1018640). 서울 안 본류 단면(너비 900 m 넘고 바닥 0 아래)을 그 순서로 두고 물 너비로 확인
    GUESS = {'행주대교': '1019630', '한강대교': '1018683', '반포대교': '1018680', '청담대교': '1018662', '잠실대교': '1018645', '광진교': '1018640'}
    match = {}
    for nm in GAUGE_BRIDGES:
        c = GUESS[nm]; A = ax_info[nm]; v = S.get(c)
        ww = A['w1'] - A['w0'] if A['w0'] is not None else None
        cr = crossings(v[:, 0], v[:, 1], A['lv']) if v is not None else []
        cw = (cr[-1] - cr[0]) if len(cr) >= 2 else None
        okm = ww is not None and cw is not None and (abs(cw - ww) < 200 or nm == '한강대교')   # 한강대교: 다리 축이 노들섬을 지나 NGII 물 너비가 섬만큼 짧다
        if okm: match[nm] = c
        rows.append(dict(bridge=nm, code=c, axisWaterWidth=round(ww, 0) if ww else None, codeWaterWidth=round(cw, 0) if cw else None, accepted=bool(okm)))
    print(json.dumps(rows, ensure_ascii=False))
    # 어긋남·깊이·잔차
    out = []
    fig, axs = plt.subplots(len(match), 1, figsize=(18, 3.8 * len(match)), squeeze=False)
    from river_common import mosaic
    for ax, (nm, code) in zip(axs[:, 0], match.items()):
        A = ax_info[nm]; v = S[code]; dd = v[:, 0] - v[:, 0].min(); hh = v[:, 1]; lv = A['lv']
        cr = crossings(dd, hh, lv)
        if len(cr) < 2: continue
        best = None
        for flip in (False, True):
            ds = (dd.max() - dd) if flip else dd
            c2 = sorted([(dd.max() - x) if flip else x for x in (cr[0], cr[-1])])
            s0 = ((A['w0'] - c2[0]) + (A['w1'] - c2[1])) / 2; err = abs((A['w0'] - c2[0]) - (A['w1'] - c2[1]))
            if best is None or err < best[0]: best = (err, flip, s0)
        err, flip, s0 = best; ds = (dd.max() - dd) if flip else dd; p = s0 + ds
        Gw = Grid(A['X'].min() - 50, A['Z'].min() - 50, A['X'].max() + 50, A['Z'].max() + 50)
        Bw = mosaic(os.path.join(ROOT, 'data/seoul/ground/stage/base-latest'), Gw).astype(float)
        base = Gw.sample(np.nan_to_num(Bw), A['X'], A['Z']) + DATUM
        v5 = None
        sp = os.path.join(RWORK, f'sect-{nm}.npz')
        if os.path.exists(sp):
            q = np.load(sp); Gq = Grid(float(q['x0']), float(q['z0']), float(q['x1']), float(q['z1']))
            jj, ii = Gq.ij(A['X'], A['Z'])
            if Gq.inside(jj, ii).all(): v5 = Gq.sample(q['NEW'].astype(float), A['X'], A['Z']) + DATUM
        okp = (p >= 0) & (p < A['t'][-1]); land = hh > lv + 1; under = hh < lv - 1
        r_b = np.interp(p[okp & land], A['t'], base) - hh[okp & land]
        r_v = (np.interp(p[okp & land], A['t'], v5) - hh[okp & land]) if v5 is not None else None
        dep = lv - hh[under]
        band = okp & (hh > lv + 1) & (hh < lv + 7)          # 둔치 높이 띠 점만 (교대 둑·둑마루 빼고)
        r_bb = np.interp(p[band], A['t'], base) - hh[band]; r_vb = (np.interp(p[band], A['t'], v5) - hh[band]) if v5 is not None else None
        out.append(dict(bridge=nm, code=code, x=round(float((A['pa'][0] + A['pb'][0]) / 2), 0), levelEL=round(lv, 2), offset=round(float(s0), 1), flip=bool(flip), waterlineMisfit=round(float(err), 1),
                        landPts=int((okp & land).sum()), baseMedAbs=round(float(np.median(np.abs(r_b))), 2) if len(r_b) else None, v5MedAbs=round(float(np.median(np.abs(r_v))), 2) if r_v is not None and len(r_v) else None,
                        dunchiBandPts=int(band.sum()), dunchiBaseMedAbs=round(float(np.median(np.abs(r_bb))), 2) if band.any() else None, dunchiV5MedAbs=round(float(np.median(np.abs(r_vb))), 2) if r_vb is not None and band.any() else None, depthMedian=round(float(np.median(dep)), 2), depthP75=round(float(np.percentile(dep, 75)), 2), depthMax=round(float(dep.max()), 2), bedMinEL=round(float(hh.min()), 2)))
        ax.plot(A['t'], base, color='0.6', label='base r2')
        if v5 is not None: ax.plot(A['t'], v5, 'k', label='v5 (창)')
        ax.axhline(lv, color='b', ls=':', label=f'관리 수위 {lv:.2f}'); ax.axvspan(A['w0'], A['w1'], color='lightblue', alpha=.3, label='NGII 물 (다리 축)')
        ax.plot(p, hh, 'm.-', ms=4, lw=.7, label=f'HRFCO {code} (물가선 맞춤, 어긋남 {s0:.0f} m, 두 물가 차 {err:.0f} m{" 뒤집음" if flip else ""})')
        o = out[-1]
        ax.set_title(f"{nm} 다리 축 ↔ HRFCO {code}: 물 밖 {o['landPts']} 점 |base−H| {o['baseMedAbs']} m, |v5−H| {o['v5MedAbs']} m · 물 깊이 중앙 {o['depthMedian']} m (p75 {o['depthP75']}, 바닥 EL {o['bedMinEL']})", fontsize=9)
        ax.grid(alpha=.3); ax.legend(fontsize=7, loc='upper right')
    plt.tight_layout(); plt.savefig(os.path.join(ROOT, 'refs/terrain/river/hrfco2.png'), dpi=65)
    json.dump(dict(src='HRFCO 수위관측소 단면 (data.go.kr 15167458, 2000-01-01 적용) — 관측소 = 이름의 다리 축, 물가선 두 점 맞춤 (제원 표 없음)', match=rows, stations=out),
              open(os.path.join(RWORK, 'hrfco-depth.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    for o in out: print(o)


if __name__ == '__main__':
    main()
