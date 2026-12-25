# 막힌 웅덩이 관문 (오케스트레이터 2026-12-14): 우선 채움(형태 재구성, erosion) 으로 채운 높이 − 땅 = 웅덩이 깊이.
#  깊이 > 0.5 m 이고 면적 ≥ 25 m² (5 m 격자 1 마디) 인 웅덩이 덩이를 세고, 설명되는 것을 뺌:
#   물(water_level − water_drop) 마디가 든 것 / 열린 램프·지하차도 (안에 HD 지상 차로 점이 웅덩이 바닥 + 1 m 안) / 바닥에 자료 (NGII·HD 점이 채움 높이 − 0.5 아래)
#  공사장·채석장은 항공 표본으로 따로. 블록 2 km + 덧댐 500 m 로 나눠 풂 (덧댐 밖 덩이만 셈).
#  python floodpits.py <raster.npy> <out.json> [--base=<땅 폴더>]
import os, sys, json, numpy as np
from scipy import ndimage as nd
from skimage.morphology import reconstruction
sys.path.insert(0, 'scripts/seoul/terrain'); sys.path.insert(0, 'scripts/seoul/rapid'); import stamp
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0; BLK = 400; PAD = 100   # 마디 단위 (2 km, 500 m)
G = np.load(sys.argv[1], mmap_mode='r'); NZ, NX = G.shape; out = sys.argv[2]; BASE = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--base=')), None)
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); H = np.load(f'{W}/hdmap_pts.npz'); kp = H['sk'] != 1
DX = np.r_[P['x'][dk], H['x'][kp]]; DZ = np.r_[P['z'][dk], H['z'][kp]]; DY = np.r_[P['h'][dk], H['h'][kp] - 0.1].astype(np.float32); DH = np.r_[np.zeros(dk.sum(), bool), np.ones(kp.sum(), bool)]
di = np.round((DX - X0) / S).astype(int); dj = np.round((DZ - Z0) / S).astype(int)
DMIN = np.full((NZ, NX), np.inf, np.float32); ok = (di >= 0) & (dj >= 0) & (di < NX) & (dj < NZ); np.minimum.at(DMIN, (dj[ok], di[ok]), DY[ok])
HDM = np.full((NZ, NX), np.inf, np.float32); oh = ok & DH; np.minimum.at(HDM, (dj[oh], di[oh]), DY[oh])
WL = np.load(os.environ.get('DTM_WL', 'data/seoul/ground/river/water_level.npz')); WD = np.load(f'{W}/water_drop.npz')
WET = np.zeros((NZ, NX), bool)
for k in WL.files:
    if k.startswith(('cls', 'narrow')) or not k.replace('-', '').replace('_', '').isdigit(): continue
    a = WL[k]; m = ~np.isnan(a); tx, tz = map(int, k.split('_')); gi = int((tx * 1000 - X0) / S); gj = int((tz * 1000 - Z0) / S)
    if gi < 0 or gj < 0 or gi + 201 > NX or gj + 201 > NZ: continue
    WET[gj:gj + 201, gi:gi + 201] |= (m & ~WD[k]) if k in WD.files else m
COV = nd.binary_dilation(np.isfinite(DMIN), iterations=20)   # 자료 100 m 안 = NGII·HD 덮임
# 서울 경계 (NGII G001 서울특별시) 25 m 칸 → 5 m 마디 (오케스트레이터: GLO 만 웅덩이를 서울 안·밖으로 나눔)
import shapely
from river_common import c5k, poly_from_rings
SP = [p for k_, g_, a_ in c5k('N3A_G0010000') if a_.get('NAME', '').strip() == '서울특별시' for p in [poly_from_rings(g_)] if p is not None][0]
cx25 = X0 + (np.arange(NX // 5 + 1) * 5 + 2) * S; cz25 = Z0 + (np.arange(NZ // 5 + 1) * 5 + 2) * S; XX, ZZ = np.meshgrid(cx25, cz25)
SE25 = shapely.contains_xy(SP, XX.ravel(), ZZ.ravel()).reshape(XX.shape)
def in_seoul(jj, ii): return SE25[np.minimum(jj // 5, SE25.shape[0] - 1), np.minimum(ii // 5, SE25.shape[1] - 1)]
rows = []; cnt = dict(total=0, water=0, gloOnlyInSeoul=0, gloOnlyOutside=0, ramp=0, dataFloor=0, unexplained=0, unexplainedOutside=0); gloIn = []
for j0 in range(0, NZ - 1, BLK):
    for i0 in range(0, NX - 1, BLK):
        a0, b0 = max(0, j0 - PAD), max(0, i0 - PAD); a1, b1 = min(NZ, j0 + BLK + PAD), min(NX, i0 + BLK + PAD)
        g = np.asarray(G[a0:a1, b0:b1], np.float64)
        seed = g.copy(); seed[1:-1, 1:-1] = g.max()
        fill = reconstruction(seed, g, method='erosion'); dep = fill - g
        pit = dep > 0.5; lab, n = nd.label(pit, np.ones((3, 3)))
        if not n: continue
        sl = nd.find_objects(lab)
        for c, s in enumerate(sl, 1):
            m = lab[s] == c; jj, ii = np.nonzero(m); jj = jj + s[0].start; ii = ii + s[1].start
            cj, ci = int(np.median(jj)) + a0, int(np.median(ii)) + b0
            if not (j0 <= cj < j0 + BLK and i0 <= ci < i0 + BLK): continue   # 덧댐 밖 덩이만
            cnt['total'] += 1; d = dep[jj, ii]; fl = float(fill[jj[0], ii[0]]); bottom = float(g[jj, ii].min())
            gj_, gi_ = jj + a0, ii + b0
            if WET[gj_, gi_].any(): cnt['water'] += 1; continue
            ins = in_seoul(gj_, gi_).mean() >= 0.5
            if COV[gj_, gi_].mean() < 0.5:   # 자료 밖 (GLO 표면 모델 — 나무·건물로 막힌 분지일 수 있음)
                if ins: cnt['gloOnlyInSeoul'] += 1; gloIn.append(dict(n=int(m.sum()), depth=round(float(d.max()), 2), x=X0 + ci * S, z=Z0 + cj * S))
                else: cnt['gloOnlyOutside'] += 1
                continue
            hdl = HDM[gj_, gi_]; 
            if np.isfinite(hdl).any() and np.nanmin(np.where(np.isfinite(hdl), hdl, np.nan)) < bottom + 1.0: cnt['ramp'] += 1; continue
            if (DMIN[gj_, gi_] < fl - 0.5).any(): cnt['dataFloor'] += 1; continue
            if not ins: cnt['unexplainedOutside'] += 1; continue   # 서울 밖은 공개 관문에서 뺌 (따로 셈)
            cnt['unexplained'] += 1
            rows.append(dict(n=int(m.sum()), areaM2=int(m.sum() * 25), depth=round(float(d.max()), 2), x=X0 + ci * S, z=Z0 + cj * S, fill=round(fl, 2), bottom=round(bottom, 2)))
rows.sort(key=lambda r: -r['depth'] * r['n'])
rep = dict(ground=stamp.raster(sys.argv[1], BASE), rule='우선 채움 깊이 > 0.5 m, 면적 ≥ 25 m²; 뺌: 물 마디 / 자료 100 m 밖이 반 넘음 (GLO 만, 따로 셈) / 안에 HD 지상 차로가 바닥 + 1 m 안 (램프·지하차도) / 안에 자료가 채움 − 0.5 아래 (자료 있는 분지)', counts=cnt, unexplained=rows, gloOnlyInSeoul=sorted(gloIn, key=lambda r: -r['depth'] * r['n']))
json.dump(rep, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=0); print(cnt); print([(r['x'], r['z'], r['n'], r['depth']) for r in rows[:10]])
