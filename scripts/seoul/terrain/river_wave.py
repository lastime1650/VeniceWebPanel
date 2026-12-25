# 둔치 물결 지표: 회랑 땅(섬·물가 10 m·경계 25 m 빼고) 에서 땅 − 큰 흐림(σ 75 m, 땅끼리 가중) 의 절댓값 → 혹·웅덩이 무리
#  python -I -X utf8 scripts/seoul/terrain/river_wave.py <grid.npz> <out.json> [B|NEW]
import sys, os, json
import numpy as np
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
d = np.load(sys.argv[1]); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
key = sys.argv[3] if len(sys.argv) > 3 else 'B'
A = np.nan_to_num(d[key]).astype(np.float64); C = d['C'] & ~d['island']
M = C & (d['dW'] >= 10) & (d['dO'] >= 25)
w = ndimage.gaussian_filter(M.astype(float), 15); s = ndimage.gaussian_filter(np.where(M, A, 0), 15)
R = np.where(M & (w > 0.05), A - s / np.maximum(w, 1e-6), 0)
lab, n = ndimage.label(np.abs(R) > 1.0, structure=np.ones((3, 3)))
out = []
for k, sl in enumerate(ndimage.find_objects(lab), 1):
    m = lab[sl] == k; sz = int(m.sum())
    if sz < 40: continue
    r = R[sl][m]; j, i = np.nonzero(m); j = j + sl[0].start; i = i + sl[1].start
    a = int(np.argmax(np.abs(r))); x = G.x0 + i[a] * G.S; z = G.z0 + j[a] * G.S
    la, lo = ll(x, z)
    out.append(dict(x=round(float(x)), z=round(float(z)), lat=round(float(la), 5), lon=round(float(lo), 5), nodes=sz, area_m2=sz * 25, amp=round(float(r[a]), 2), L=round(float(d['L'][j[a], i[a]] + DATUM), 2), y=round(float(A[j[a], i[a]] + DATUM), 2)))
out.sort(key=lambda o: -abs(o['amp']) * o['nodes'] ** 0.5)
rms = float(np.sqrt(np.mean(R[M] ** 2)))
json.dump(dict(key=key, plateNodes=int(M.sum()), rms_detrended=round(rms, 3), gt1m_nodes=int((np.abs(R[M]) > 1).sum()), gt03m_nodes=int((np.abs(R[M]) > .3).sum()), blobs=out), open(sys.argv[2], 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(key, 'plate nodes', int(M.sum()), 'rms', round(rms, 3), '>1m', int((np.abs(R[M]) > 1).sum()), '>0.3m', int((np.abs(R[M]) > .3).sum()), 'blobs', len(out))
for o in out[:25]: print(o)
