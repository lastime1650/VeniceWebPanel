# Per-view CIE ΔE2000 between two mat-shots tags (materials session 2026-12-14).
# python -I scripts/materials/de.py <tagA> <tagB> [weather]  -> refs/materials/shots/de-<A>-<B>.json
import json, os, sys
import numpy as np
from PIL import Image
A, B = sys.argv[1], sys.argv[2]; W = sys.argv[3] if len(sys.argv) > 3 else 'overcast'
R = 'refs/materials/shots'
def lab(p):
    c = np.asarray(Image.open(p).convert('RGB'), dtype=np.float64) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)
def de2000(a, b):
    L1, a1, b1 = a[..., 0], a[..., 1], a[..., 2]; L2, a2, b2 = b[..., 0], b[..., 1], b[..., 2]
    C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2); Cm = (C1 + C2) / 2
    G = 0.5 * (1 - np.sqrt(Cm**7 / (Cm**7 + 25**7)))
    a1p, a2p = a1 * (1 + G), a2 * (1 + G); C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1 = np.degrees(np.arctan2(b1, a1p)) % 360; h2 = np.degrees(np.arctan2(b2, a2p)) % 360
    dL, dC = L2 - L1, C2p - C1p
    dh = h2 - h1; dh = np.where(dh > 180, dh - 360, np.where(dh < -180, dh + 360, dh)); dh = np.where(C1p * C2p == 0, 0, dh)
    dH = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dh / 2))
    Lm, Cmp = (L1 + L2) / 2, (C1p + C2p) / 2
    hs = h1 + h2; hm = np.where(C1p * C2p == 0, hs, np.where(np.abs(h1 - h2) > 180, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2), hs / 2))
    T = 1 - .17 * np.cos(np.radians(hm - 30)) + .24 * np.cos(np.radians(2 * hm)) + .32 * np.cos(np.radians(3 * hm + 6)) - .2 * np.cos(np.radians(4 * hm - 63))
    SL = 1 + .015 * (Lm - 50)**2 / np.sqrt(20 + (Lm - 50)**2); SC = 1 + .045 * Cmp; SH = 1 + .015 * Cmp * T
    RT = -2 * np.sqrt(Cmp**7 / (Cmp**7 + 25**7)) * np.sin(np.radians(60 * np.exp(-((hm - 275) / 25)**2)))
    return np.sqrt((dL / SL)**2 + (dC / SC)**2 + (dH / SH)**2 + RT * (dC / SC) * (dH / SH))
ja = json.load(open(f'{R}/{A}.json', encoding='utf-8')); jb = json.load(open(f'{R}/{B}.json', encoding='utf-8'))
va, vb = ja['runs'][W]['views'], jb['runs'][W]['views']
out = {}
for v in sorted(set(va) & set(vb)):
    pa, pb = f'{R}/{A}/{W}/{v}.png', f'{R}/{B}/{W}/{v}.png'
    if not (os.path.exists(pa) and os.path.exists(pb)): continue
    d = de2000(lab(pa), lab(pb))
    ca, cb = (va[v].get('locked') or {}).get('calls'), (vb[v].get('locked') or {}).get('calls')
    out[v] = {'meanDE': round(float(d.mean()), 3), 'p99DE': round(float(np.percentile(d, 99)), 2), 'pctOver2': round(float((d > 2).mean() * 100), 3), 'calls': [ca, cb]}
    print(f'{v:24s} mean {out[v]["meanDE"]:.3f} p99 {out[v]["p99DE"]:.2f} >2: {out[v]["pctOver2"]:.2f}%  calls {ca} / {cb}')
json.dump(out, open(f'{R}/de-{A}-{B}.json', 'w'), indent=1)
