# HRFCO 수위관측소 단면 (data.go.kr 15167458, 이 PC 전용) ↔ terrain-river 단면 대조
#  관측소 단면은 좌안(하류를 보고 왼쪽 = 한강은 북안) 기준 거리·표고. 위치가 없으므로 단면 모양으로 어긋남(s0, 방향)을 찾는다:
#  다리 옆 40 m 단면 (북→남) 위에서, 관측소 점 중 물 밖(표고 > 수위 + 1) 점과 내 땅의 차 중앙값을 가장 작게 하는 s0.
#  python -I -X utf8 scripts/seoul/terrain/river_hrfco.py <out.png> <code>:<다리> ...
import sys, os, csv, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import river_sect as rs
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
CSV = os.path.join(RWORK, 'hrfco/sections-utf8.csv')


def sections():
    by = collections.defaultdict(list)
    for r in list(csv.reader(open(CSV, encoding='utf8')))[1:]:
        if r[2].startswith('9999'): by[r[0]].append((int(r[3]), float(r[4]), float(r[5])))
    return {k: np.array(sorted(v))[:, 1:] for k, v in by.items()}


def run(out, pairs):
    S = sections(); hb = rs.han_bridges()
    fig, axs = plt.subplots(len(pairs), 1, figsize=(18, 4.2 * len(pairs)), squeeze=False); rep = []
    for ax, pr in zip(axs[:, 0], pairs):
        code, nm = pr.split(':')
        d = np.load(os.path.join(RWORK, f'sect-{nm}.npz')); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
        pa, pb = hb[nm]['pa'], hb[nm]['pb']; Ln = np.linalg.norm(pb - pa); t = np.arange(0, Ln, 1.0)
        X = pa[0] + (pb[0] - pa[0]) * t / Ln; Z = pa[1] + (pb[1] - pa[1]) * t / Ln
        new = G.sample(d['NEW'].astype(float), X, Z) + DATUM; base = G.sample(d['B'].astype(float), X, Z) + DATUM; lv = float(np.median(d['L'][d['W']])) + DATUM
        sec = S[code]; dd, hh = sec[:, 0] - sec[:, 0].min(), sec[:, 1]
        best = None
        for flip in (False, True):
            ds = (dd.max() - dd) if flip else dd
            land = hh > lv + 1
            for s0 in np.arange(-300, Ln, 2.0):
                p = s0 + ds
                ok = land & (p >= 0) & (p < Ln - 1)
                if ok.sum() < 5: continue
                r = np.interp(p[ok], t, new) - hh[ok]; sc = float(np.median(np.abs(r)))
                if best is None or sc < best[0]: best = (sc, s0, flip, ok.sum())
        sc, s0, flip, n = best
        ds = (dd.max() - dd) if flip else dd; p = s0 + ds
        ax.plot(t, base, color='0.6', lw=1, label='base r2'); ax.plot(t, new, 'k', lw=1.3, label='terrain-river v5')
        ax.axhline(lv, color='b', ls=':', lw=.8, label=f'관리 수위 {lv:.2f}')
        ax.plot(p, hh, 'm.-', ms=4, lw=.6, label=f'HRFCO {code} 단면 (맞춘 어긋남 {s0:.0f} m{" 뒤집음" if flip else ""})')
        okp = (p >= 0) & (p < Ln - 1); land = hh > lv + 1
        r_land = np.interp(p[okp & land], t, new) - hh[okp & land]; r_base = np.interp(p[okp & land], t, base) - hh[okp & land]
        ax.set_title(f'{nm} 옆 40 m ↔ HRFCO {code}: 물 밖 점 {int((okp & land).sum())} 개, |v5 − HRFCO| 중앙 {np.median(np.abs(r_land)):.2f} m (base {np.median(np.abs(r_base)):.2f})', fontsize=9)
        ax.grid(alpha=.3); ax.legend(fontsize=7, loc='upper right'); ax.set_ylim(min(hh.min(), -5) - 1, max(new.max(), hh.max()) + 3)
        rep.append(dict(code=code, bridge=nm, s0=float(s0), flip=bool(flip), nLand=int((okp & land).sum()), v5MedAbs=round(float(np.median(np.abs(r_land))), 2), baseMedAbs=round(float(np.median(np.abs(r_base))), 2)))
    plt.tight_layout(); plt.savefig(out, dpi=70); print(rep)
    return rep


if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2:])
