# 카메라 모델 맞추기 (네이버 거리뷰 카메라 흉내): 사진 대 실사 렌더(LUT 없이, 'nolut') 의 같은 재질 상자 짝으로 단계별로
#  1) 선형화 (sRGB 풀기)  2) 파노라마별 흰 균형 = 무채색 재질(아스팔트·콘크리트) 상자의 사진/렌더 비 — 맞추기용 (찍힌 때마다 다른 카메라 WB 를 걷어냄),
#     실행 때는 전체 평균 하나  3) 노출 하나  4) 색 행렬 3×3 (행 합 1 = 무채색 그대로, 단위행렬 쪽으로 묶음, 진한 기준색 무게 큼)
#  5) 밝기 톤 곡선 (단조, 비율로 곱함)  6) 채도 배수 (기준색 채도비)  → 33³ LUT 로 구움 (런타임 CameraShader 그대로)
#  사진 픽셀은 값(매개변수)을 재는 데만 씀 — 지도·텍스처에 들어가지 않음
#  python scripts/render/cam-fit.py [render-variant=nolut]  →  public/bake/lut/yangjae.lut.bin, refs/render/camera-model.json
import sys, os, json
import numpy as np
from PIL import Image
var = sys.argv[1] if len(sys.argv) > 1 else 'nolut'
R = 'refs/roadview/yangjae'
spec = json.load(open('refs/render/acceptance.json', encoding='utf8'))
pano = {v['point']: v['pano'] for v in spec['views']}
pano[14] = 'EVD2SOzERVTTgRK9BV0sQA'
patches = list(spec['patches'])
for p in json.load(open('refs/bake/yangjae/patches.json', encoding='utf8')):
    if p['point'] == 14: patches.append({**p, 'mat': p['name'].replace('wall R', 'wall')})
def lin(a): return np.where(a > 0.04045, ((a + 0.055) / 1.055) ** 2.4, a / 12.92)
def enc(a): a = np.clip(a, 0, 1); return np.where(a > 0.0031308, 1.055 * a ** (1 / 2.4) - 0.055, a * 12.92)
def box(f, b):
    a = np.asarray(Image.open(f).convert('RGB'), float) / 255; h, w = a.shape[:2]
    return lin(a[int(b[1] * h):int(b[3] * h), int(b[0] * w):int(b[2] * w)].reshape(-1, 3)).mean(0)
Lw = np.array([0.2126, 0.7152, 0.0722])
X, Y, P, M_, W = [], [], [], [], []
for p in patches:
    d = os.path.join(R, pano[p['point']])
    fp, fr = os.path.join(d, f"pan-{p['pan']}.jpg"), os.path.join(d, f"_{var}-pan-{p['pan']}.jpg")
    if not (os.path.exists(fp) and os.path.exists(fr)): continue
    X.append(box(fr, p.get('boxR', p['box']))); Y.append(box(fp, p['box'])); P.append(p['point']); M_.append(p['mat'])
    # 터널 짝은 빛(볼륨·등) 몫이라 카메라 맞추기엔 아주 조금만
    W.append(6.0 if p['mat'].startswith('anchor') else 0.2 if p['mat'].startswith('tunnel') else 2.0 if p['mat'] in ('foliage', 'sky') else 1.0)
X, Y, W = np.array(X), np.array(Y), np.array(W); P = np.array(P)
neutral = np.array([m in ('asphalt', 'concrete') for m in M_])
print('pairs', len(X), 'neutral', int(neutral.sum()))
# 2) 파노라마별 흰 균형 (G 로 맞춤) → 전체 기하평균
gp = {}
for pt in set(P.tolist()):
    k = neutral & (P == pt)
    if k.sum(): r = np.median(Y[k] / np.maximum(X[k], 1e-5), 0); gp[pt] = r / r[1]
gWB = np.exp(np.mean([np.log(g) for g in gp.values()], 0)) if gp else np.ones(3)
Yw = np.array([Y[i] / gp.get(P[i], gWB) * gWB for i in range(len(Y))])   # 찍힌 때의 WB 를 걷고 전체 WB 로
print('per-pano WB', {int(k): np.round(v, 3).tolist() for k, v in gp.items()}, 'global', np.round(gWB, 3).tolist())
# 3) 노출: 무채색 상자 밝기 비의 중앙값 (WB 뒤)
Xw = X * gWB
e = float(np.median((Yw[neutral] @ Lw) / np.maximum(Xw[neutral] @ Lw, 1e-5)))
print('exposure', round(e, 3))
# 4) 색 행렬: 색도(밝기로 나눈 rgb) 맞추기, 행 합 1, 단위행렬 쪽 묶음
cx = (Xw * e) / np.maximum((Xw * e) @ Lw, 1e-5)[:, None]; cy = Yw / np.maximum(Yw @ Lw, 1e-5)[:, None]
lam = 6.0   # 상자가 적음 (~20) → 단위행렬 쪽으로 세게
M = np.eye(3)
for c in range(3):
    # 행 c: m·cx ≈ cy[c], 제약 sum(m)=1 → m = e_c + n, n ⊥ 1 (두 자유도)
    B = np.array([[1, -1, 0], [0, 1, -1]], float).T   # 합 0 인 기저
    A = (cx @ B) * np.sqrt(W)[:, None]; b = (cy[:, c] - cx[:, c]) * np.sqrt(W)
    n = np.linalg.solve(A.T @ A + lam * np.eye(2), A.T @ b)
    M[c] = np.eye(3)[c] + B @ n
print('matrix', np.round(M, 3).tolist())
def applyM(rgb): return rgb @ M.T
# 5) 톤 곡선: log 밝기 조각선 (단조·매끈), 비율로
Lin = np.maximum(applyM(Xw * e) @ Lw, 1e-5); Lout = np.maximum(Yw @ Lw, 1e-5)
kn = np.linspace(-3.0, 0.3, 9)
def basis(lx):
    return np.stack([np.clip((lx - kn[i]) / (kn[1] - kn[0]), 0, 1) for i in range(len(kn) - 1)], -1)
A = basis(np.log10(Lin)) * np.sqrt(W)[:, None]; b = (np.log10(Lout) - kn[0]) * np.sqrt(W)
step = kn[1] - kn[0]
# 기울기(조각별 증가량) ≥ 0.35·step, 단위 기울기 쪽으로 묶음 (자료 없는 구간은 그대로)
mu = 4.0
s = np.linalg.solve(A.T @ A + mu * np.eye(len(kn) - 1), A.T @ b + mu * step * np.ones(len(kn) - 1))
s = np.clip(s, 0.5 * step, 2.0 * step)   # 기울기 0.5~2 (검은 데를 뭉개거나 튀지 않게)
def tone(L):
    lx = np.log10(np.maximum(L, 1e-6)); lo = kn[0] + basis(lx) @ s
    lo = np.where(lx < kn[0], lx, lo); lo = np.where(lx > kn[-1], kn[0] + s.sum() + (lx - kn[-1]), lo)
    return 10 ** lo
# 6) 채도: 기준색 채도비 (톤 뒤)
def model(rgb, sat=1.0):
    r = applyM(rgb * gWB * e); L = np.maximum(r @ Lw, 1e-6); Lo = tone(L)
    r = r * (Lo / L)[..., None]; Lr = r @ Lw
    return Lr[..., None] + sat * (r - Lr[..., None])
anc = np.array([m.startswith('anchor') for m in M_])
def chroma(rgb):
    v = enc(np.clip(rgb, 0, 1)); return np.hypot(v[..., 0] - v[..., 1], v[..., 2] - (v[..., 0] + v[..., 1]) / 2)
sat = 1.0
if anc.any():
    # 노란 쿠션이 기준 (주황 기둥 상자는 몇 픽셀이라 흔들림), 1 미만 금지
    cu = np.array([m == 'anchor:yellow cushion' for m in M_]); k = cu if cu.any() else anc
    rr = chroma(model(X[k])); pp = chroma(Yw[k]); sat = float(np.clip(np.median(pp / np.maximum(rr, 1e-4)), 1.0, 1.3))   # 1.3 넘게는 하늘·잎이 넘침 (쿠션의 남는 차이는 AgX 밝은 색 압축)
print('saturation', round(sat, 3))
# 보고: 상자별 ΔL·색 (모델 전후)
out = model(X, sat)
for i in range(len(X)):
    print(f"p{P[i]} {M_[i]:22s} photo {np.round(enc(Y[i]) * 255).astype(int)} render {np.round(enc(X[i]) * 255).astype(int)} -> model {np.round(enc(np.clip(out[i], 0, 1)) * 255).astype(int)}")
# LUT 굽기 (입력 = 렌더 화면 sRGB, r 가장 빠름 — camera.ts 와 같음)
N = 33; g = np.linspace(0, 1, N)
B_, G_, R_ = np.meshgrid(g, g, g, indexing='ij')
cc = lin(np.stack([R_.ravel(), G_.ravel(), B_.ravel()], 1))
o = enc(np.clip(model(cc, sat), 0, 1))
lut = np.concatenate([np.round(o * 255), np.full((len(o), 1), 255)], 1).astype(np.uint8)
lut.tofile(os.path.join('public', 'bake', 'lut', 'yangjae.lut.bin'))
json.dump({'from': var, 'pairs': len(X), 'wb_global': gWB.tolist(), 'wb_per_pano': {int(k): v.tolist() for k, v in gp.items()}, 'exposure': e, 'matrix': M.tolist(),
           'tone_knots_log10': kn.tolist(), 'tone_steps': s.tolist(), 'saturation': sat}, open('refs/render/camera-model.json', 'w'), indent=1)
L3 = o.reshape(N, N, N, 3); print('max slope', float(max(np.abs(np.diff(L3, axis=a)).max() for a in range(3)) * (N - 1)))
print('wrote public/bake/lut/yangjae.lut.bin + refs/render/camera-model.json')
