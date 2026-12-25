# B3 지표 (SPEC §14.3): 엔진 이미지 ↔ Cycles 참조 (둘 다 선형, 같은 단위: gi-cycles.py 머리 주석)
#  python scripts/render/gi-metrics.py --ref R.npy --test T.npy [--mask R.mask.npy] [--albedo 0.8] [--out result.json] [--kind clay|leak]
#   · ΔE2000: 선형 → sRGB(클램프, 같은 노출) → Lab(D65). 하늘 화소(mask 0)는 뺌. 중앙값·p95 (관문: ≤ 3, ≤ 8)
#   · 로그 휘도 비: log2(Y_test / Y_ref), 중앙값·p5·p95·평균 절댓값
#   · 가림 영역: 참조 휘도 < 0.5 × 알베도 (반 넘게 가려진 곳) 에서 평균 휘도 비 − 1 (관문: ±15 %)
#   · 빛샘 (--kind leak): 닫힌 상자 안 평균 휘도 (관문: 0) — 참조가 0 이면 시험 휘도 자체를 보고
#  입력 .npy (H×W×3 float32) 또는 .png (sRGB 8 bit → 선형으로 풂). 크기가 다르면 시험 쪽을 참조 크기로 평균 축소
import argparse, json, os
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('--ref', required=True); ap.add_argument('--test', required=True); ap.add_argument('--mask')
ap.add_argument('--albedo', type=float, default=0.8); ap.add_argument('--out'); ap.add_argument('--kind', default='clay')
ap.add_argument('--heatmap')
A = ap.parse_args()

def load(p):
  if p.endswith('.npy'): return np.load(p).astype(np.float64)[..., :3]
  from PIL import Image
  a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64) / 255
  return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)

def resize_to(a, shape):
  if a.shape[:2] == shape[:2]: return a
  fy, fx = a.shape[0] / shape[0], a.shape[1] / shape[1]
  if abs(fy - round(fy)) < 1e-6 and abs(fx - round(fx)) < 1e-6 and fy >= 1:
    fy, fx = int(round(fy)), int(round(fx))
    return a[:shape[0] * fy, :shape[1] * fx].reshape(shape[0], fy, shape[1], fx, 3).mean((1, 3))
  from PIL import Image
  return np.stack([np.asarray(Image.fromarray(a[..., c].astype(np.float32), 'F').resize((shape[1], shape[0]), Image.BILINEAR)) for c in range(3)], -1).astype(np.float64)

def srgb(l):
  l = np.clip(l, 0, 1); return np.where(l <= 0.0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - 0.055)
def lab(rgb_lin):
  l = np.clip(rgb_lin, 0, 1)
  M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
  xyz = l @ M.T / np.array([0.95047, 1.0, 1.08883])
  f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
  return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)
def de2000(L1, L2):
  l1, a1, b1 = L1[..., 0], L1[..., 1], L1[..., 2]; l2, a2, b2 = L2[..., 0], L2[..., 1], L2[..., 2]
  C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2); Cb = (C1 + C2) / 2
  G = 0.5 * (1 - np.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
  a1p, a2p = (1 + G) * a1, (1 + G) * a2
  C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
  h1p, h2p = np.degrees(np.arctan2(b1, a1p)) % 360, np.degrees(np.arctan2(b2, a2p)) % 360
  dLp, dCp = l2 - l1, C2p - C1p
  dh = h2p - h1p; dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh)); dh = np.where(C1p * C2p == 0, 0, dh)
  dHp = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
  Lbp, Cbp = (l1 + l2) / 2, (C1p + C2p) / 2
  hs = h1p + h2p; hbp = np.where(C1p * C2p == 0, hs, np.where(np.abs(h1p - h2p) <= 180, hs / 2, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2)))
  T = 1 - 0.17 * np.cos(np.radians(hbp - 30)) + 0.24 * np.cos(np.radians(2 * hbp)) + 0.32 * np.cos(np.radians(3 * hbp + 6)) - 0.20 * np.cos(np.radians(4 * hbp - 63))
  Sl = 1 + 0.015 * (Lbp - 50) ** 2 / np.sqrt(20 + (Lbp - 50) ** 2); Sc = 1 + 0.045 * Cbp; Sh = 1 + 0.015 * Cbp * T
  Rt = -2 * np.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7)) * np.sin(np.radians(60 * np.exp(-((hbp - 275) / 25) ** 2)))
  return np.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))

ref = load(A.ref); test = resize_to(load(A.test), ref.shape)
mask = np.load(A.mask).astype(bool) if A.mask else (np.load(A.ref.replace('.npy', '.mask.npy')).astype(bool) if os.path.exists(A.ref.replace('.npy', '.mask.npy')) else np.ones(ref.shape[:2], bool))
Y = lambda a: a @ np.array([0.2126, 0.7152, 0.0722])
yr, yt = Y(ref), Y(test)
eps = 1e-4
res = {'ref': A.ref, 'test': A.test, 'pixels': int(mask.sum()), 'kind': A.kind}
d = de2000(lab(ref), lab(test))[mask]
res['dE2000'] = {'median': float(np.median(d)), 'p95': float(np.percentile(d, 95)), 'mean': float(d.mean())}
lr = np.log2((yt + eps) / (yr + eps))[mask]
res['logLumRatio'] = {'median': float(np.median(lr)), 'p5': float(np.percentile(lr, 5)), 'p95': float(np.percentile(lr, 95)), 'meanAbs': float(np.abs(lr).mean())}
occ = mask & (yr < 0.5 * A.albedo)
if occ.sum() > 50:
  res['occluded'] = {'pixels': int(occ.sum()), 'meanRatioMinus1': float(yt[occ].mean() / max(yr[occ].mean(), eps) - 1), 'medianLogRatio': float(np.median(np.log2((yt[occ] + eps) / (yr[occ] + eps))))}
if A.kind == 'leak':
  res['leak'] = {'refMean': float(yr[mask].mean()), 'testMean': float(yt[mask].mean()), 'testMax': float(yt[mask].max())}
if A.kind == 'leak':
  # 빛샘 관문 (닫힌 상자, 참조 ≈ 0): 비율은 0 근처에서 뜻이 없음 → 탁 트인 흙빛 휘도(알베도, 수평 조도 π) 대비 절대값. 평균 ≤ 1 %, p99 ≤ 3 %
  open_y = A.albedo
  p99 = float(np.percentile(yt[mask], 99))
  res['leak'].update({'meanOfOpen': res['leak']['testMean'] / open_y, 'p99OfOpen': p99 / open_y})
  res['gate'] = {'leak_mean_le1pct': res['leak']['testMean'] / open_y <= 0.01, 'leak_p99_le3pct': p99 / open_y <= 0.03}
else:
  res['gate'] = {'dE_median_le3': res['dE2000']['median'] <= 3, 'dE_p95_le8': res['dE2000']['p95'] <= 8,
                 'occluded_within15': ('occluded' not in res) or abs(res['occluded']['meanRatioMinus1']) <= 0.15}
if A.heatmap:
  from PIL import Image
  full = np.zeros(ref.shape[:2]); full[mask] = d
  h = np.clip(full / 10, 0, 1)
  rgb = np.stack([h, np.clip(1.5 - np.abs(h * 3 - 1.5), 0, 1) * 0.8, 1 - h], -1) * mask[..., None]
  Image.fromarray((rgb * 255).astype(np.uint8)).save(A.heatmap)
print(json.dumps(res, ensure_ascii=False, indent=1))
if A.out:
  json.dump(res, open(A.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
