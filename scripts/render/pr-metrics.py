# 합격 심사 지표: 사진 대 '합격 기준(accepted)' 대 새 변형
#  python scripts/render/pr-metrics.py <new-variant> [out-dir=refs/render/ab/<variant>] [base=accepted]
#   · 재질별 ΔE00 (상자 평균 Lab) — 사진과의 거리: 기준 vs 새, 나빠지면 표시
#   · 진한 기준색(anchor:) 채도비 C*(렌더)/C*(사진) — 0.9~1.1 이 합격
#   · FLIP 평균 (사진 대 렌더, 전체 화면 — 카메라 자세 어긋남도 들어감: 기준과의 상대 비교로 봄) + 오류 지도
#   · 터널 보기: 아래 60 % 밝기 히스토그램 (사진·기준·새)
#   · A/B 판: 행 = 보기·방위, 열 = 사진 | 기준 | 새 | FLIP(새)
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw
import flip_evaluator as flip
var = sys.argv[1]
base = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != '-' else None   # 짝 A/B: 같은 실행에서 찍은 '앞' 변형 (없으면 합격 기준)
out = os.path.join('refs', 'render', 'ab', var + (f'-vs-{base}' if base else ''))
os.makedirs(out, exist_ok=True)
spec = json.load(open('refs/render/acceptance.json', encoding='utf8'))
R = 'refs/roadview/yangjae'; ACC = os.path.join(R, 'compare-accepted')
def img(f): return np.asarray(Image.open(f).convert('RGB'), float) / 255.0
def lin(a): return np.where(a > 0.04045, ((a + 0.055) / 1.055) ** 2.4, a / 12.92)
def lab(rgb):
    x = lin(np.asarray(rgb, float)) @ np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]).T / np.array([0.9505, 1.0, 1.089])
    f = np.where(x > 0.008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.array([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])])
def de00(l1, l2):
    L1, a1, b1 = l1; L2, a2, b2 = l2
    C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2); Cm = (C1 + C2) / 2
    G = 0.5 * (1 - np.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)))
    a1p, a2p = a1 * (1 + G), a2 * (1 + G)
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1, h2 = np.degrees(np.arctan2(b1, a1p)) % 360, np.degrees(np.arctan2(b2, a2p)) % 360
    dL, dC = L2 - L1, C2p - C1p
    dh = h2 - h1; dh = dh - 360 if dh > 180 else dh + 360 if dh < -180 else dh
    dH = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lm, Cmp = (L1 + L2) / 2, (C1p + C2p) / 2
    hm = (h1 + h2) / 2 if abs(h1 - h2) <= 180 else (h1 + h2 + 360) / 2
    T = 1 - 0.17 * np.cos(np.radians(hm - 30)) + 0.24 * np.cos(np.radians(2 * hm)) + 0.32 * np.cos(np.radians(3 * hm + 6)) - 0.2 * np.cos(np.radians(4 * hm - 63))
    SL = 1 + 0.015 * (Lm - 50) ** 2 / np.sqrt(20 + (Lm - 50) ** 2); SC = 1 + 0.045 * Cmp; SH = 1 + 0.015 * Cmp * T
    RT = -2 * np.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7)) * np.sin(np.radians(60 * np.exp(-((hm - 275) / 25) ** 2)))
    return float(np.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH)))
def boxmean(a, b):
    h, w = a.shape[:2]; return a[int(b[1] * h):int(b[3] * h), int(b[0] * w):int(b[2] * w)].reshape(-1, 3).mean(0)
# 재질 갈래 가림판 (pr-align 'ids' → _ids-pan-XXX.png, scripts/render/pr-ids.browser.js 와 같은 팔레트)
IDS_PALETTE = [(0, 0, 255), (0, 200, 0), (120, 70, 20), (0, 255, 255), (60, 60, 60), (255, 255, 0), (200, 120, 200), (255, 0, 0), (180, 180, 180), (255, 128, 0)]
MAT_CLASSES = {'asphalt': {4}, 'foliage': {1}, 'hedge': {1}, 'sky': {0}, 'concrete': {8}, 'tunnel ceiling': {7}, 'tunnel wall': {8}, 'tunnel road': {4}}
MIN_PX = 400   # 이보다 작은 상자는 판단에 안 씀 (렌더 해상도 화소)
def photo_mean(a, b, m, mat):
    # 사진 쪽: 렌더 가림판을 상자 크기로 옮기고, 잎·하늘은 사진 색으로 한 번 더 거름 (자세가 달라 렌더 가림판이 사진의 다른 것을 덮을 때)
    h, w = a.shape[:2]; crop = a[int(b[1] * h):int(b[3] * h), int(b[0] * w):int(b[2] * w)]
    r, g, bl = crop[..., 0], crop[..., 1], crop[..., 2]; lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl
    if mat in ('foliage', 'hedge'): gate = ((2 * g - r - bl) > 0.03) | ((lum < 0.18) & (bl < g + 0.03))
    elif mat == 'sky': gate = (bl > r + 0.02) & (lum > 0.4) | (lum > 0.8)
    else:
        mm = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((crop.shape[1], crop.shape[0]), Image.NEAREST)) > 127
        return crop[mm].mean(0) if mm.sum() >= 50 else crop.reshape(-1, 3).mean(0)
    return crop[gate].mean(0) if gate.sum() >= 200 else None
def ids_map(pt, pan):
    f = os.path.join(R, views[pt]['pano'], f'_ids-pan-{pan}.png')
    if not os.path.exists(f): return None
    a = np.asarray(Image.open(f).convert('RGB'), int); cls = np.full(a.shape[:2], -1)
    for i, c in enumerate(IDS_PALETTE): cls[(np.abs(a - np.array(c)).sum(-1) < 30)] = i
    return cls
def erode(m, r=2):
    o = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1): o &= np.roll(np.roll(m, dy, 0), dx, 1)
    return o
def masked_px(a, b, m):
    h, w = a.shape[:2]; crop = a[int(b[1] * h):int(b[3] * h), int(b[0] * w):int(b[2] * w)]
    mm = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((crop.shape[1], crop.shape[0]), Image.NEAREST)) > 127
    return crop[mm]
def cv(px):   # 얼룩(빛 무늬) 세기: 선형 밝기의 변동 계수 std/mean
    L = lin(px) @ np.array([0.2126, 0.7152, 0.0722]); return float(L.std() / max(1e-4, L.mean()))
def masked_mean(a, b, m):
    # a: 그림, b: 상자 (비율), m: 상자 크기로 맞춘 가림 (bool) — 그림 해상도로 늘려 씀
    h, w = a.shape[:2]; y0, y1, x0, x1 = int(b[1] * h), int(b[3] * h), int(b[0] * w), int(b[2] * w)
    crop = a[y0:y1, x0:x1]
    mm = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((crop.shape[1], crop.shape[0]), Image.NEAREST)) > 127
    return crop[mm].mean(0) if mm.any() else crop.reshape(-1, 3).mean(0)
views = {v['point']: v for v in spec['views']}
def files(pt, pan):
    v = views[pt]; d = os.path.join(R, v['pano'])
    fa = os.path.join(d, f'_{base}-pan-{pan}.jpg') if base else os.path.join(ACC, f"p{pt}", f'_off-pan-{pan}.jpg')
    return os.path.join(d, f'pan-{pan}.jpg'), fa, os.path.join(d, f'_{var}-pan-{pan}.jpg')
lines = []; worse = []
lines.append(f'# A/B {var} vs accepted (photo = target)\n')
lines.append('| view | material | photo sRGB | base ΔE00 | new ΔE00 | new/photo L | area (box ∩ class mask, eroded 2 px) |')
lines.append('|---|---|---|---|---|---|---|')
for p in spec['patches']:
    fp, fa, fn = files(p['point'], p['pan'])
    if not (os.path.exists(fp) and os.path.exists(fa) and os.path.exists(fn)): continue
    bR = p.get('boxR', p['box']); cls = ids_map(p['point'], p['pan']); want = MAT_CLASSES.get(p['mat'], {9, 5} if p['mat'].startswith('anchor:') else None)
    npx = None
    if cls is not None and want is not None:
        h, w = cls.shape; sub = cls[int(bR[1] * h):int(bR[3] * h), int(bR[0] * w):int(bR[2] * w)]
        m = erode(np.isin(sub, list(want))); npx = int(m.sum())
    if npx is not None and npx >= MIN_PX:
        P = photo_mean(img(fp), p['box'], m, p['mat'])
        if P is None: lines.append(f"| p{p['point']} {p['pan']} | {p['mat']} | – | – | – | – | photo-side mask too small: not judged |"); continue
        _ = None; A = masked_mean(img(fa), bR, m); N = masked_mean(img(fn), bR, m)
    elif npx is not None:
        lines.append(f"| p{p['point']} {p['pan']} | {p['mat']} | – | – | – | – | mask {npx} px < {MIN_PX}: not judged |"); continue
    else:
        P = boxmean(img(fp), p['box']); A = boxmean(img(fa), bR); N = boxmean(img(fn), bR)
    lp, la, ln = lab(P), lab(A), lab(N)
    da, dn = de00(lp, la), de00(lp, ln)
    row = f"| p{p['point']} {p['pan']} | {p['mat']} | {'/'.join(str(int(x * 255)) for x in P)} | {da:.1f} | {dn:.1f}{' ▲' if dn > da + 2.0 else ''} | {ln[0] / max(1, lp[0]):.2f} | {'box (no mask)' if npx is None else f'{npx} px'} |"
    if p['mat'] in ('foliage', 'hedge') and npx is not None and npx >= MIN_PX:
        h_, w_ = img(fp).shape[:2]; cp = img(fp)[int(p['box'][1] * h_):int(p['box'][3] * h_), int(p['box'][0] * w_):int(p['box'][2] * w_)]
        r_, g_, b_ = cp[..., 0], cp[..., 1], cp[..., 2]; gate = ((2 * g_ - r_ - b_) > 0.03) | ((0.2126 * r_ + 0.7152 * g_ + 0.0722 * b_ < 0.18) & (b_ < g_ + 0.03))
        row += f" dappling CV photo {cv(cp[gate]):.2f} / base {cv(masked_px(img(fa), bR, m)):.2f} / new {cv(masked_px(img(fn), bR, m)):.2f}"
    if p['mat'].startswith('anchor:'):
        cP, cN, cA = np.hypot(lp[1], lp[2]), np.hypot(ln[1], ln[2]), np.hypot(la[1], la[2])
        row += f" chroma new/photo {cN / max(1e-3, cP):.2f} (accepted {cA / max(1e-3, cP):.2f}){' ✓' if 0.9 <= cN / max(1e-3, cP) <= 1.1 else ' ✗'}"
    if dn > da + 2.0: worse.append(f"p{p['point']} {p['pan']} {p['mat']}")
    lines.append(row)
# FLIP + 판 + 히스토그램
W, H = 400, 250
rows = [(v['point'], pan) for v in spec['views'] for pan in v['pans']]
sheet = Image.new('RGB', (W * 4, H * len(rows)), 'black'); dr = ImageDraw.Draw(sheet)
lines.append('\n| view | FLIP accepted | FLIP new |'); lines.append('|---|---|---|')
for r, (pt, pan) in enumerate(rows):
    fp, fa, fn = files(pt, pan)
    if not os.path.exists(fp): continue
    ref = np.asarray(Image.open(fp).convert('RGB').resize((640, 400)), np.float32) / 255
    res = []
    for j, f in enumerate([fp, fa, fn]):
        if os.path.exists(f): sheet.paste(Image.open(f).convert('RGB').resize((W, H)), (j * W, r * H))
        if j and os.path.exists(f):
            t = np.asarray(Image.open(f).convert('RGB').resize((640, 400)), np.float32) / 255
            emap, m, _ = flip.evaluate(ref, t, 'LDR'); res.append(m)
            if j == 2: sheet.paste(Image.fromarray((np.clip(emap, 0, 1) * 255).astype(np.uint8)).resize((W, H)), (3 * W, r * H))
        else: res.append(float('nan')) if j else None
    fa_, fn_ = (res + [float('nan'), float('nan')])[:2]
    if fn_ > fa_ + 0.02: worse.append(f'p{pt} {pan} FLIP')
    lines.append(f'| p{pt} {pan} | {fa_:.3f} | {fn_:.3f}{" ▲" if fn_ > fa_ + 0.02 else ""} |')
    for j, l in enumerate(['photo', 'accepted', var, 'FLIP new']):
        dr.rectangle([j * W, r * H, j * W + 130, r * H + 14], fill='black'); dr.text((j * W + 3, r * H + 1), f'p{pt} {pan} {l}', fill='yellow')
sheet.save(os.path.join(out, 'ab.jpg'), quality=85)
# 터널 히스토그램
hist = Image.new('RGB', (600, 160 * 4), 'white'); hd = ImageDraw.Draw(hist); k = 0
lines.append('\n| tunnel view | median L photo / accepted / new | p90 L photo / accepted / new |'); lines.append('|---|---|---|')
for v in spec['views']:
    if not v.get('tunnel'): continue
    for pan in v['pans']:
        fs = files(v['point'], pan); Ls = []
        for f in fs:
            if not os.path.exists(f): Ls.append(None); continue
            a = img(f); a = a[int(a.shape[0] * 0.4):]; Ls.append(lab(a)[0].ravel())
        if k < 4:
            y0 = k * 160; hd.text((5, y0 + 2), f"p{v['point']} {pan}: black photo / blue accepted / red new", fill='black')
            for L, col in zip(Ls, ['black', 'blue', 'red']):
                if L is None: continue
                h, _ = np.histogram(L, bins=60, range=(0, 100)); h = h / max(1, h.max())
                hd.line([(10 + i * 9.6, y0 + 150 - h[i] * 130) for i in range(60)], fill=col, width=2)
            k += 1
        q = lambda L, p: '-' if L is None else f'{np.percentile(L, p):.0f}'
        # 터널 대비 성격: (p90+1)/(중앙값+1) — 새 것이 기준의 0.7 배 밑이면 '대비 무너짐'
        cr = lambda L: None if L is None else (np.percentile(L, 90) + 1) / (np.percentile(L, 50) + 1)
        ca, cn, cp = cr(Ls[1]), cr(Ls[2]), cr(Ls[0]); flag = ca is not None and cn is not None and cn < 0.7 * ca and abs(np.log(cn / cp)) > abs(np.log(ca / cp))   # 사진 쪽으로 가는 건 회귀 아님
        if flag: worse.append(f"p{v['point']} {pan} tunnel contrast")
        lines.append(f"| p{v['point']} {pan} | {' / '.join(q(L, 50) for L in Ls)} | {' / '.join(q(L, 90) for L in Ls)} | {'-' if ca is None else f'{ca:.2f}'} → {'-' if cn is None else f'{cn:.2f}'}{' ▲' if flag else ''} |")
hist.save(os.path.join(out, 'tunnel-hist.png'))
lines.append('\n**Regressions:** ' + (', '.join(worse) if worse else 'none'))
open(os.path.join(out, 'report.md'), 'w', encoding='utf8').write('\n'.join(lines))
sys.stdout.reconfigure(encoding='utf-8'); print('\n'.join(lines))
