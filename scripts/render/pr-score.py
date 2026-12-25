# 지점마다 사진과의 색·밝기 차이 (아래 60 %, 16x10 칸 평균의 Lab 거리) — 예전(off) 대 새(pr)
#  python scripts/render/pr-score.py <area> [after=pr] [before=off]  →  refs/bake/<area>/score-<after>.tsv
import sys, os, json, glob
import numpy as np
from PIL import Image
area = sys.argv[1]; after = sys.argv[2] if len(sys.argv) > 2 else 'pr'; before = sys.argv[3] if len(sys.argv) > 3 else 'off'
root = os.path.join('refs', 'roadview', area)
def lab(a):
    a = a / 255.0; a = np.where(a > 0.04045, ((a + 0.055) / 1.055) ** 2.4, a / 12.92)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    x = a @ M.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(x > 0.008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)
def grid(f):
    im = Image.open(f).convert('RGB'); w, h = im.size
    im = im.crop((0, int(h * 0.4), w, int(h * 0.92))).resize((16, 10), Image.BOX)
    return lab(np.asarray(im, float))
rows = []
for d in sorted(glob.glob(os.path.join(root, '*', 'meta.json'))):
    d = os.path.dirname(d); m = json.load(open(os.path.join(d, 'meta.json'), encoding='utf8'))
    e = {before: [], after: []}
    for s in m['shots']:
        ph = os.path.join(d, s['file'])
        if not os.path.exists(ph): continue
        g = grid(ph)
        for v in e:
            f = os.path.join(d, f'_{v}-{s["file"]}')
            if os.path.exists(f): e[v].append(np.linalg.norm(grid(f) - g, axis=-1).mean())
    if e[after] and (e[before] or before == '-'):
        if not e[before]: e[before] = [float('nan')]
        rows.append((os.path.basename(d), ','.join(map(str, m.get('points') or [])), np.mean(e[before]), np.mean(e[after])))
out = os.path.join('refs', 'bake', area, f'score-{after}.tsv')
with open(out, 'w', encoding='utf8') as fo:
    fo.write('pano\tpoints\tdE_' + before + '\tdE_' + after + '\n')
    for r in rows: fo.write(f'{r[0]}\t{r[1]}\t{r[2]:.2f}\t{r[3]:.2f}\n')
b = np.array([r[2] for r in rows]); a = np.array([r[3] for r in rows]); ok = ~np.isnan(b)
print(f'{len(rows)} panos  mean dE {after} {a.mean():.2f}; where {before} exists ({int(ok.sum())}): {before} {b[ok].mean() if ok.any() else 0:.2f} -> {after} {a[ok].mean() if ok.any() else 0:.2f}  better {int((a[ok] < b[ok]).sum())}/{int(ok.sum())}  worst {after}:', ', '.join(f'{r[1] or r[0][:6]}={r[3]:.1f}' for r in sorted(rows, key=lambda r: -r[3])[:6]))
