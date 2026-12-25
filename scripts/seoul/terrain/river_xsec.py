# 회랑 횡단면 그림: base vs 새 땅, NGII 표고점(●)·등고선 꼭짓점(·), HD 노면(×), 수위, 판·둑마루 높이, 1:5,000 선 교차
#  python -I -X utf8 scripts/seoul/terrain/river_xsec.py <out.png> <grid.npz> "xa,za,xb,zb[,label]" ...
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False


def run(out, gpath, secs):
    d = np.load(gpath); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    NEW, B, L = d['NEW'], d['B'], d['L']
    N = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz')); HD = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
    from shapely.geometry import LineString
    lay = {c: c5k(c) for c in ('N3L_C0050000', 'N3L_F0030000', 'N3L_F0040000')}
    fig, axs = plt.subplots(len(secs), 1, figsize=(18, 4.0 * len(secs)), squeeze=False)
    for ax, s in zip(axs[:, 0], secs):
        p = s.split(','); xa, za, xb, zb = map(float, p[:4]); lab = p[4] if len(p) > 4 else ''
        Ln = np.hypot(xb - xa, zb - za); t = np.arange(0, Ln, 1.0)
        X = xa + (xb - xa) * t / Ln; Z = za + (zb - za) * t / Ln
        ax.plot(t, G.sample(np.nan_to_num(B, nan=-50), X, Z) + DATUM, color='0.6', lw=1, label='base (지금)')
        if 'PREV' in d.files: ax.plot(t, G.sample(d['PREV'], X, Z) + DATUM, color='tab:orange', lw=.9, label='v2 박판 (이전 제출)')
        if 'S0' in d.files: ax.plot(t, G.sample(d['S0'], X, Z) + DATUM, color='tab:purple', lw=.9, ls='--', label='v5 둔덕 빼고 (순수 단면)')
        ax.plot(t, G.sample(NEW, X, Z) + DATUM, color='k', lw=1.4, label='B안 v5 (판 + 근거 둔덕)' if 'PREV' in d.files else '새 땅')
        ax.plot(t, G.sample(L, X, Z) + DATUM, color='b', lw=.8, ls=':', label='수위')
        if 'C' in d.files:
            jj_, ii_ = G.ij(X, Z); okk = G.inside(jj_, ii_); cc = np.zeros(len(t), bool); ww_ = np.zeros(len(t), bool)
            cc[okk] = d['C'][jj_[okk], ii_[okk]]; ww_[okk] = d['W'][jj_[okk], ii_[okk]]
            ax.fill_between(t, -10, 60, where=cc, color='palegreen', alpha=.25, lw=0, label='회랑 땅')
            ax.fill_between(t, -10, 60, where=ww_, color='lightblue', alpha=.25, lw=0, label='물 (NGII)')
        dv = np.array([xb - xa, zb - za]) / Ln; nv = np.array([-dv[1], dv[0]])
        for XX, ZZ, HH, K, sty, lb, w in ((N['x'], N['z'], N['h'], N['kind'], 'g.', 'NGII', 8), (HD['x'], HD['z'], HD['h'], None, 'rx', 'HD', 8)):
            m = (XX > min(xa, xb) - w) & (XX < max(xa, xb) + w) & (ZZ > min(za, zb) - w) & (ZZ < max(za, zb) + w)
            q = np.c_[XX[m] - xa, ZZ[m] - za]; ss = q @ dv; oo = q @ nv; k = (np.abs(oo) < w) & (ss >= 0) & (ss <= Ln)
            if K is None: ax.plot(ss[k], HH[m][k], sty, ms=3, label=lb)
            else:
                kk = K[m][k]
                ax.plot(ss[k][kk == 0], HH[m][k][kk == 0], 'g.', ms=2, label='등고선')
                ax.plot(ss[k][kk == 1], HH[m][k][kk == 1], 'o', color='darkgreen', ms=5, label='표고점')
                m2 = (XX > min(xa, xb) - 60) & (XX < max(xa, xb) + 60) & (ZZ > min(za, zb) - 60) & (ZZ < max(za, zb) + 60) & (K == 1)
                q2 = np.c_[XX[m2] - xa, ZZ[m2] - za]; s2 = q2 @ dv; o2 = q2 @ nv; k2 = (np.abs(o2) >= w) & (np.abs(o2) < 60) & (s2 >= 0) & (s2 <= Ln)
                ax.plot(s2[k2], HH[m2][k2], 'o', mfc='none', color='darkgreen', ms=5, label='표고점 (선에서 8–60 m)')
        Ls = LineString([(xa, za), (xb, zb)])
        for code, colf in (('N3L_C0050000', lambda r: 'r' if r['UDDI'] == 'BKU001' else 'orange'), ('N3L_F0030000', lambda r: 'lime' if r['UDDI'] == 'SJU001' else 'olive'), ('N3L_F0040000', lambda r: 'magenta')):
            for kk_, g, r in lay[code]:
                for P in g:
                    if len(P) < 2: continue
                    if P[:, 0].max() < min(xa, xb) or P[:, 0].min() > max(xa, xb) or P[:, 1].max() < min(za, zb) or P[:, 1].min() > max(za, zb): continue
                    I = LineString(P).intersection(Ls)
                    for pt in getattr(I, 'geoms', [I]):
                        if pt.geom_type == 'Point':
                            ax.axvline(Ls.project(pt), color=colf(r), lw=.8, ls='--')
                            if code == 'N3L_F0040000': ax.text(Ls.project(pt), 1, str(r.get('HEIG', '')).strip()[:4], fontsize=6)
        y = G.sample(NEW, X, Z) + DATUM
        ax.set_ylim(max(-5, np.nanmin(y) - 2), np.nanmax(y) + 4); ax.grid(alpha=.3)
        la, lo = ll(xa, za)
        ax.set_title(f'{lab}  ({xa:.0f},{za:.0f}) → ({xb:.0f},{zb:.0f})  시작점 {la:.5f},{lo:.5f}  [m, EL]', fontsize=9)
        ax.legend(fontsize=7, loc='upper right', ncol=4)
    plt.tight_layout(); plt.savefig(out, dpi=70); print('saved', out)


if __name__ == '__main__':
    run(sys.argv[1], sys.argv[2], sys.argv[3:])
