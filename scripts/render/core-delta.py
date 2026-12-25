# 기준선 비교 (render-core P1): 두 촬영 태그의 같은 시점 PNG 를 CIEDE2000 으로 비교 → 시점별 중앙값·p95·평균, 전체 중앙값.
#  python scripts/render/core-delta.py <before-tag> <after-tag> [--weather overcast,clear] [--sheet N] [--out docs/rendering/baselines/delta-<a>-vs-<b>.json]
#  이미지: refs/rendering/baselines/<tag>/<weather>/<id>.png. --sheet N: ΔE 큰 N 시점의 전·후·열지도 시트를 refs/rendering/delta/<a>-vs-<b>/ 에
#  주의: 장면 안 움직이는 것(신호 시각·시네마 누적·노이즈)이 잡음 바닥 — 같은 태그를 두 번 찍어 바닥을 먼저 잼.
import sys, os, json, argparse
import numpy as np
from PIL import Image
from skimage.color import rgb2lab, deltaE_ciede2000

ap = argparse.ArgumentParser()
ap.add_argument('a'); ap.add_argument('b')
ap.add_argument('--weather', default='')
ap.add_argument('--sheet', type=int, default=6)
ap.add_argument('--out', default='')
ap.add_argument('--root', default='refs/rendering/baselines')
args = ap.parse_args()
A, B = os.path.join(args.root, args.a), os.path.join(args.root, args.b)
weathers = args.weather.split(',') if args.weather else sorted(d for d in os.listdir(A) if os.path.isdir(os.path.join(A, d)))
res = {'a': args.a, 'b': args.b, 'views': {}, 'summary': {}}
sheetdir = os.path.join('refs', 'rendering', 'delta', f'{args.a}-vs-{args.b}')
allmed = []
rows = []
for w in weathers:
    da, db = os.path.join(A, w), os.path.join(B, w)
    if not os.path.isdir(db): continue
    for f in sorted(os.listdir(da)):
        if not f.endswith('.png') or not os.path.exists(os.path.join(db, f)): continue
        ia = np.asarray(Image.open(os.path.join(da, f)).convert('RGB'), dtype=np.float32) / 255
        ib = np.asarray(Image.open(os.path.join(db, f)).convert('RGB'), dtype=np.float32) / 255
        if ia.shape != ib.shape: res['views'][f'{w}/{f[:-4]}'] = {'error': f'shape {ia.shape} vs {ib.shape}'}; continue
        # 반 해상도로 (속도) — ΔE 분포는 거의 같음
        ia2, ib2 = ia[::2, ::2], ib[::2, ::2]
        de = deltaE_ciede2000(rgb2lab(ia2), rgb2lab(ib2))
        r = {'median': round(float(np.median(de)), 3), 'p95': round(float(np.percentile(de, 95)), 3), 'mean': round(float(de.mean()), 3), 'over5': round(float((de > 5).mean()), 4)}
        res['views'][f'{w}/{f[:-4]}'] = r
        allmed.append(r['median']); rows.append((r['median'], w, f, de))
if allmed:
    res['summary'] = {'n': len(allmed), 'median_of_medians': round(float(np.median(allmed)), 3), 'max_median': round(float(max(allmed)), 3), 'mean_p95': round(float(np.mean([v['p95'] for v in res['views'].values() if 'p95' in v])), 3)}
out = args.out or os.path.join('docs', 'rendering', 'baselines', f'delta-{args.a}-vs-{args.b}.json')
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps(res['summary']))
if args.sheet and rows:
    os.makedirs(sheetdir, exist_ok=True)
    rows.sort(key=lambda x: -x[0])
    for med, w, f, de in rows[:args.sheet]:
        a = Image.open(os.path.join(A, w, f)).convert('RGB'); b = Image.open(os.path.join(B, w, f)).convert('RGB')
        W, H = a.size; s = 0.5
        a2, b2 = a.resize((int(W * s), int(H * s))), b.resize((int(W * s), int(H * s)))
        hm = np.clip(de / 10.0, 0, 1)
        heat = Image.fromarray((np.stack([hm, hm * 0.3, 1 - hm], -1) * 255).astype(np.uint8)).resize(a2.size)
        sh = Image.new('RGB', (a2.width * 3, a2.height)); sh.paste(a2, (0, 0)); sh.paste(b2, (a2.width, 0)); sh.paste(heat, (a2.width * 2, 0))
        sh.save(os.path.join(sheetdir, f'{w}-{f[:-4]}-dE{med:.2f}.jpg'), quality=88)
    print('sheets', sheetdir)
print(out)
