# 렌즈 맞추기: 거리뷰 사진과 지도 렌더의 '선명도 띠 에너지'(여러 크기의 DoG 응답 크기)를 비교해
#  카메라 패스(camera.ts)의 흐림(blur px)·샤픈(sharpen, 반경 R px)을 고름. 내용이 달라도 통계(띠 사이 비율)는 카메라 성질을 따름.
#  python scripts/render/lens-fit.py <area> [render-prefix=_map-]   → 가장 맞는 값 출력 (픽셀 = 1400×860 화면 기준)
import sys, os, glob
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

area = sys.argv[1]; pre = sys.argv[2] if len(sys.argv) > 2 else '_map-'
root = os.path.join('refs', 'roadview', area)
pairs = []
for d in glob.glob(os.path.join(root, '*')):
    for f in glob.glob(os.path.join(d, pre + 'pan-*.jpg')):
        ph = os.path.join(d, os.path.basename(f)[len(pre):])
        if os.path.exists(ph): pairs.append((ph, f))
pairs = pairs[::3][:40]
print('views', len(pairs))
def lum(f):
    a = np.asarray(Image.open(f).convert('L').resize((1400, 860)), dtype=np.float32) / 255
    return a[60:600, 320:1300]   # 가운데 아래쪽 (UI·하늘 피함)
S = [0.6, 1.2, 2.4, 4.8]
def bands(a):
    g = [a] + [gaussian_filter(a, s) for s in S]
    e = [np.mean(np.abs(g[i] - g[i + 1])) for i in range(len(S))]
    return np.log(np.array(e[:-1]) / e[-1])    # 가장 굵은 띠 대비 (대비·밝기 차이 지움)
def lens(a, blur, sharp, R):
    b1 = gaussian_filter(a, blur) if blur > 0.05 else a
    b2 = gaussian_filter(a, np.hypot(blur, R))
    return np.clip(b1 + sharp * (b1 - b2), 0, 1)
P = np.mean([bands(lum(p)) for p, _ in pairs], 0)
R0 = [lum(r) for _, r in pairs]
print('photo bands', np.round(P, 3), ' render raw', np.round(np.mean([bands(a) for a in R0], 0), 3))
best = None
for blur in [0, 0.3, 0.5, 0.7, 0.9, 1.1, 1.4]:
    for sharp in [0, 0.25, 0.5, 0.75, 1.0, 1.5]:
        for R in [1.0, 1.6, 2.5]:
            Rb = np.mean([bands(lens(a, blur, sharp, R)) for a in R0], 0)
            e = float(np.sum((Rb - P) ** 2))
            if best is None or e < best[0]: best = (e, blur, sharp, R, Rb)
print('best blur %.2f sharpen %.2f R %.1f  err %.4f' % (best[1], best[2], best[3], best[0]), 'bands', np.round(best[4], 3))
