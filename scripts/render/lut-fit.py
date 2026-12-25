# 사진 색 LUT 맞추기 (카메라의 톤·색 응답): 거리뷰 사진 vs 같은 자리·방위 지도 렌더(_nolut: LUT·렌즈·CSS 필터 없음)
#  python scripts/render/lut-fit.py <area> [variant=nolut] [ids…]  →  public/bake/lut/<area>.lut.bin (33³ RGBA8) + refs/bake/<area>/lut-report.txt
#  방법: 분포 맞추기 — 모든 뷰의 아래 60 %(길·벽·가까운 것; 하늘은 날씨 차이라 뺌, 네이버 UI 가림)에서 픽셀을 모아
#   밝기 Y 와 색차 Cb·Cr 의 분위(quantile)를 렌더 → 사진으로 맞춤. 짝 회귀(칸 평균 짝)는 내용 차이 때문에 대비·채도가 줄어드는
#   '회귀 희석'이 생겨서 버림 (2026-12-09). 곡선은 단조·완만(기울기 0.4~2.2)하게 다듬음 → 노면 반점 없음.
#  사진 픽셀은 통계로만 씀 (텍스처·학습 아님).
import sys, os, glob
import numpy as np
from PIL import Image

area = sys.argv[1]
variant = sys.argv[2] if len(sys.argv) > 2 else 'nolut'
ids = sys.argv[3:]
root = os.path.join('refs', 'roadview', area)
dirs = [os.path.join(root, i) for i in ids] if ids else [d for d in glob.glob(os.path.join(root, '*')) if os.path.exists(os.path.join(d, 'meta.json'))]
W, H = 350, 215
yy, xx = np.mgrid[0:H, 0:W]
u, v = (xx + 0.5) / W, (yy + 0.5) / H
ui = ((u > 0.93) & (v < 0.72)) | ((u > 0.76) & (v < 0.08)) | ((u < 0.25) & (v > 0.66)) | ((u > 0.33) & (u < 0.67) & (v > 0.88))
keep = (~ui) & (v > 0.4)
def load(f): return np.asarray(Image.open(f).convert('RGB').resize((W, H), Image.BILINEAR), dtype=np.float32) / 255.0
def ycc(c):
    Y = c @ np.array([0.299, 0.587, 0.114]); return np.stack([Y, (c[..., 2] - Y) * 0.564, (c[..., 0] - Y) * 0.713], -1)
def rgb(q):
    Y, cb, cr = q[..., 0], q[..., 1] / 0.564, q[..., 2] / 0.713
    r = cr + Y; b = cb + Y; g = (Y - 0.299 * r - 0.114 * b) / 0.587
    return np.stack([r, g, b], -1)
RS, PS, nv = [], [], 0
for d in dirs:
    for f in sorted(glob.glob(os.path.join(d, f'_{variant}-pan-*.jpg'))):
        p = os.path.join(d, os.path.basename(f)[len(variant) + 2:])
        if not os.path.exists(p): continue
        RS.append(load(f)[keep][::3]); PS.append(load(p)[keep][::3]); nv += 1
R, P = ycc(np.concatenate(RS)), ycc(np.concatenate(PS))
print('views', nv, 'pixels', len(R))
Q = np.linspace(0.002, 0.998, 200)
def qmap(a, b, lo, hi, smin, smax):
    qa, qb = np.quantile(a, Q), np.quantile(b, Q)
    # 단조·기울기 제한 + 양 끝은 기울기 1 로 이어감
    x = np.concatenate([[lo], qa, [hi]]); y = np.concatenate([[lo + (qb[0] - qa[0])], qb, [hi + (qb[-1] - qa[-1])]])
    for k in range(1, len(x)):
        dx = max(1e-6, x[k] - x[k - 1]); y[k] = min(max(y[k], y[k - 1] + smin * dx), y[k - 1] + smax * dx)
    return x, y
cy = qmap(R[:, 0], P[:, 0], 0.0, 1.0, 0.4, 2.2)
# 색차: 축마다 분위수 맞추기는 넓은 회색 면(아스팔트·콘크리트)에 끌려 진한 색(노란 쿠션·주황 기둥·차선)을 바램 → 버림
#  대신 (1) 흰 균형 = 거의 무채색 칸들의 색차 중앙값 차이 (밝기 구간별), (2) 채도 배수 하나 (색상 그대로), 1 미만 금지 (바래지 않게)
cR = np.hypot(R[:, 1], R[:, 2]); cP = np.hypot(P[:, 1], P[:, 2])
neutral = cR < 0.03
YB = np.linspace(0, 1, 6)
wb = []
for k in range(5):
    mR = neutral & (R[:, 0] >= YB[k]) & (R[:, 0] < YB[k + 1]); mP = (cP < 0.04) & (P[:, 0] >= YB[k]) & (P[:, 0] < YB[k + 1])
    if mR.sum() > 200 and mP.sum() > 200: wb.append((np.median(P[mP, 1]) - np.median(R[mR, 1]), np.median(P[mP, 2]) - np.median(R[mR, 2])))
    else: wb.append((np.nan, np.nan))
wb = np.array(wb); ok = ~np.isnan(wb[:, 0])
wb = np.where(ok[:, None], wb, np.nanmean(wb, 0) if ok.any() else 0.0)
WBY = (YB[:-1] + YB[1:]) / 2
SAT = float(np.clip(np.quantile(cP, 0.9) / max(1e-4, np.quantile(cR, 0.9)), 1.0, 1.5))
print('white balance by Y (cb, cr):', np.round(wb, 4).tolist(), 'sat gain', round(SAT, 3))
def apply(c):
    q = ycc(np.asarray(c, dtype=np.float64))
    Yn = np.interp(q[..., 0], *cy)
    cbn = q[..., 1] * SAT + np.interp(Yn, WBY, wb[:, 0]); crn = q[..., 2] * SAT + np.interp(Yn, WBY, wb[:, 1])
    out = np.stack([Yn, cbn, crn], -1)
    return np.clip(rgb(out), 0, 1)
for name, a, b in (('Y', R[:, 0], P[:, 0]), ('Cb', R[:, 1], P[:, 1]), ('Cr', R[:, 2], P[:, 2])):
    print(name, 'render p10/50/90', np.round(np.quantile(a, [0.1, 0.5, 0.9]), 3), 'photo', np.round(np.quantile(b, [0.1, 0.5, 0.9]), 3))
N = 33
g = np.linspace(0, 1, N)
B, Gg, R_ = np.meshgrid(g, g, g, indexing='ij')
cc = np.stack([R_.ravel(), Gg.ravel(), B.ravel()], 1)
out = apply(cc)
lut = np.concatenate([np.round(out * 255), np.full((len(out), 1), 255)], 1).astype(np.uint8)
os.makedirs(os.path.join('public', 'bake', 'lut'), exist_ok=True)
lut.tofile(os.path.join('public', 'bake', 'lut', f'{area}.lut.bin'))
os.makedirs(os.path.join('refs', 'bake', area), exist_ok=True)
with open(os.path.join('refs', 'bake', area, 'lut-report.txt'), 'w', encoding='utf8') as fp:
    fp.write('views %d pixels %d\nY %s\nWB %s\nSAT %s\n' %(nv, len(R), np.round(cy, 4).tolist(), np.round(wb, 4).tolist(), SAT))
for c in ([0.2, 0.2, 0.2], [0.5, 0.5, 0.5], [0.8, 0.8, 0.8], [0.4, 0.5, 0.3], [0.6, 0.7, 0.85], [0.89, 0.69, 0.1], [0.8, 0.35, 0.15]):
    print(np.round(np.array(c) * 255), '->', np.round(apply(np.array([c]))[0] * 255))
L3 = out.reshape(N, N, N, 3); print('max slope', float(max(np.abs(np.diff(L3, axis=a)).max() for a in range(3)) * (N - 1)))
print('wrote public/bake/lut/%s.lut.bin' % area)
