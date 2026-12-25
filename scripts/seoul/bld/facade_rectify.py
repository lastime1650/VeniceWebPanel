"""Pipeline v2 step [1]: rectified (ortho) facade sheet per building from the existing captures — one image to look at.
  python scripts/seoul/bld/facade_rectify.py <area> <id> [cm_per_px=2]
  → bld/<id>/work/facade_sheet.jpg  (street faces stacked; 1 m grid, numbers every 5 m; prior floor lines cyan, bay lines magenta)
  → bld/<id>/work/facade_auto.json  (floor-line candidates from horizontal-edge peaks, bay-spacing candidates from vertical-edge autocorrelation)
Camera: capture lat/lon + posefix (dx, dz by pano prefix), eye at walking surface + 2.65 m (rv-pose rig), vertical fov, heading/pitch
from the capture json. Pose error 1–2 m: trust the photo's PROPORTIONS, take absolute size from the face length and ledger height.
Naver UI (bottom-left card, right toolbar, top-right buttons) is masked."""
import sys, os, json, math, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFont
A, BID = sys.argv[1], sys.argv[2]; CM = float(sys.argv[3]) if len(sys.argv) > 3 else 2.0
R = f'C:/VeniceWeb/refs/roadview/{A}'; B = f'{R}/bld/{BID}'; W_ = f'{B}/work'; os.makedirs(W_, exist_ok=True)
spec = json.load(open(f'{B}/spec.json', encoding='utf8'))
FP = spec['footprint']; n = len(FP); cx = sum(p[0] for p in FP) / n; cz = sum(p[1] for p in FP) / n
top = spec.get('heightRef') or spec['levels'].get('parapet', 20)
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
pf = json.load(open(f'{R}/posefix.json', encoding='utf8')) if os.path.exists(f'{R}/posefix.json') else {}
RIG = 2.65
shots = []
for f in sorted(glob.glob(f'{R}/signs/{BID}/cap/*.json')):
    j = json.load(open(f, encoding='utf8'))
    if 'lat' not in j or not os.path.exists(f[:-5] + '.jpg'): continue
    x = (j['lon'] - 127.115) * KX; z = -(j['lat'] - 37.5025) * KZ; fx = pf.get(j.get('pano', '')[:6], {})
    shots.append({'file': f[:-5] + '.jpg', 'tag': os.path.basename(f)[:-5], 'x': x + fx.get('dx', 0), 'z': z + fx.get('dz', 0), 'h': math.radians(j['heading']),
                  'p': math.radians(j.get('pitch', 0)), 'fov': math.radians(j.get('fov', 80)), 'W': j.get('W', 1400), 'H': j.get('H', 860), 'posefix': bool(fx)})

def project(s, P):
    """P: (...,3) world (x east, y up, z south) → pixel (px, py), in-front mask"""
    h, p = s['h'], s['p']
    f = np.array([math.sin(h) * math.cos(p), math.sin(p), -math.cos(h) * math.cos(p)])
    r = np.array([math.cos(h), 0.0, math.sin(h)]); u = np.cross(r, f)
    d = P - np.array([s['x'], RIG, s['z']]); zf = d @ f
    fp = (s['H'] / 2) / math.tan(s['fov'] / 2)
    px = s['W'] / 2 + fp * (d @ r) / np.maximum(zf, 1e-3); py = s['H'] / 2 - fp * (d @ u) / np.maximum(zf, 1e-3)
    ok = (zf > 0.5) & (px >= 0) & (px < s['W'] - 1) & (py >= 0) & (py < s['H'] - 1)
    ok &= ~((px < 345) & (py > 580)); ok &= ~(px > s['W'] - 75); ok &= ~((px > s['W'] - 380) & (py < 60))     # Naver UI
    return px, py, ok

faces = []
for v in spec['volumes']:
    for run in v['runs']:
        # every face ≥ 3 m: the building's own shots decide what is seen (the prior street flag only knows the area capture points)
        RG = v.get('ring', FP); i = run['path'][0]; a, b = np.array(RG[i]), np.array(RG[(i + 1) % len(RG)]); L = float(np.linalg.norm(b - a))
        if L < 3: continue
        t = (b - a) / L; nn = np.array([t[1], -t[0]]); c = (a + b) / 2
        if (c - [cx, cz]) @ nn < 0: nn = -nn
        # shots that see this face well: ≤ 25 m, view direction within 35° of the inward normal, face centre in the middle 60 % of the frame
        sc = []
        for lim, dmax in ((35, 30), (58, 30), (58, 60)):      # nearest/frontal first; far shots (≤ 60 m) only when nothing else sees the face
          if sc: break
          for s in shots:
              dv = c - [s['x'], s['z']]; dist = float(np.linalg.norm(dv))
              if dist > max(dmax, 1.5 * L if dmax > 30 else dmax) or dist < 2: continue
              ang = math.degrees(math.acos(max(-1, min(1, float(dv @ -nn) / dist))))
              if ang > lim: continue
              px, py, ok = project(s, np.array([[c[0], hh, c[1]] for hh in (2.0, 6.0, 12.0) if hh < top]))
              good = ok & (np.abs(px - s['W'] / 2) < 0.3 * s['W'])
              if not good.any(): continue
              sc.append((ang + dist * 0.5 - 4 * good.sum(), s))
        sc.sort(key=lambda q: q[0]); use = [s for _, s in sc[:3]]
        if not use: continue
        faces.append({'face': run['face'], 'edge': i, 'a': a, 't': t, 'nn': nn, 'L': L, 'shots': use, 'run': run})

px_m = 100 / CM
tiles = []; auto = {'id': BID, 'cm_per_px': CM, 'faces': {}}
lv = spec['levels']; fl1 = lv['2F']; roof = lv.get('roof', lv.get('RF', top))
for F in faces:
    Wpx, Hpx = int(F['L'] * px_m), int(top * px_m)
    uu, vv = np.meshgrid((np.arange(Wpx) + 0.5) / px_m, (Hpx - np.arange(Hpx) - 0.5) / px_m)
    P = np.stack([F['a'][0] + F['t'][0] * uu, vv, F['a'][1] + F['t'][1] * uu], -1)
    out = np.zeros((Hpx, Wpx, 3), np.uint8); filled = np.zeros((Hpx, Wpx), bool)
    for s in F['shots']:
        im = np.asarray(Image.open(s['file']).convert('RGB'))
        px, py, ok = project(s, P.reshape(-1, 3)); ok = ok.reshape(Hpx, Wpx) & ~filled
        xi = np.clip(px.reshape(Hpx, Wpx).astype(int), 0, s['W'] - 1); yi = np.clip(py.reshape(Hpx, Wpx).astype(int), 0, s['H'] - 1)
        out[ok] = im[yi[ok], xi[ok]]; filled |= ok
    g = out.mean(-1); gy = np.abs(np.diff(g, axis=0)); gx = np.abs(np.diff(g, axis=1))
    m = filled[1:, :] & filled[:-1, :]
    rowp = (gy * m).sum(1) / np.maximum(m.sum(1), 1)
    k = max(1, int(0.08 * px_m)); sm = np.convolve(rowp, np.ones(k) / k, 'same')
    nms = int(1.2 * px_m); cand = sorted(range(len(sm)), key=lambda i: -sm[i]); peaks = []
    for i in cand:
        if sm[i] <= 0 or len(peaks) >= 12: break
        if all(abs(i - q) > nms for q in peaks): peaks.append(i)
    floors = sorted(round((Hpx - i) / px_m, 2) for i in peaks)
    # storey pitch = autocorrelation peak of the row-edge profile in 2.4–4.6 m; 1F line = grid phase in 3.0–6.5 m that best fits the profile
    prof = sm[::-1].copy()                      # index = height above ground (px)
    ok_rows = m.any(1)[::-1]; prof = np.where(ok_rows, prof, 0.0); pz = prof - prof[ok_rows].mean() if ok_rows.any() else prof
    acr = np.correlate(pz, pz, 'full')[len(pz) - 1:]; acr = acr / max(acr[0], 1e-6)
    lo2, hi2 = int(2.4 * px_m), min(len(acr) - 2, int(4.6 * px_m)); pitch = None; pconf = 0
    if hi2 > lo2 + 2:
        k_ = lo2 + int(np.argmax(acr[lo2:hi2])); pitch = k_ / px_m; pconf = float(acr[k_])
    fl1p = None
    if pitch:
        best = -1
        for c in np.arange(3.0, 6.5, 0.02):
            idx = [int((c + k2 * pitch) * px_m) for k2 in range(0, 12) if (c + k2 * pitch) * px_m < len(prof) - 1]
            if len(idx) < 3: continue
            sc2 = float(np.mean([prof[i2] for i2 in idx]))
            if sc2 > best: best, fl1p = sc2, round(float(c), 2)
    mc = filled[:, 1:] & filled[:, :-1]; colp = (gx * mc).sum(0) / np.maximum(mc.sum(0), 1); colp = colp - colp.mean()
    ac = np.correlate(colp, colp, 'full')[len(colp) - 1:]; ac /= max(ac[0], 1e-6)
    lo, hi = int(1.0 * px_m), min(len(ac) - 1, int(6.0 * px_m))
    bays = sorted(((round(i / px_m, 2), round(float(ac[i]), 2)) for i in range(lo + 1, hi) if ac[i] > ac[i - 1] and ac[i] >= ac[i + 1] and ac[i] > 0.1), key=lambda q: -q[1])[:3]
    auto['faces'][F['face']] = {'L': round(F['L'], 2), 'shots': [s['tag'] for s in F['shots']], 'coverage': round(float(filled.mean()), 2),
                                'floorLineCandidates': floors[:30], 'baySpacingCandidates': bays,
                                'floorPitch': round(pitch, 2) if pitch else None, 'pitchConf': round(pconf, 2), 'fl1Phase': fl1p,
                                'rowProfile': [round(float(x), 3) for x in prof], 'rowValid': [int(x) for x in ok_rows], 'pxPerM': px_m}
    # overlays
    img = Image.fromarray(out); d = ImageDraw.Draw(img, 'RGBA')
    for mtr in range(int(F['L']) + 1):
        x = int(mtr * px_m); d.line([(x, 0), (x, Hpx)], fill=(255, 255, 255, 70 if mtr % 5 else 150), width=1)
    for mtr in range(int(top) + 1):
        y = int(Hpx - mtr * px_m); d.line([(0, y), (Wpx, y)], fill=(255, 255, 255, 70 if mtr % 5 else 150), width=1)
        if mtr % 5 == 0: d.text((3, y - 12), f'{mtr}', fill=(255, 255, 0, 255))
    pl = [0.0, fl1] + [z.get('floors', []) for z in F['run']['zones'] if z['type'] == 'windows'][:1][0:1] if False else None
    prior_floors = sorted({fl1, roof, *[f for z in F['run']['zones'] if z.get('floors') for f in z['floors']]})
    for f_ in prior_floors:
        y = int(Hpx - f_ * px_m); d.line([(0, y), (Wpx, y)], fill=(0, 220, 255, 200), width=2)
    for z in F['run']['zones']:
        if z['type'] == 'windows' and z.get('bay'):
            u0 = z.get('first', (z['bay'] - z['win'][0]) / 2); k_ = 0
            while u0 + k_ * z['bay'] < F['L']:
                x = int((u0 + k_ * z['bay']) * px_m); d.line([(x, Hpx - int(z['y'][0] * px_m)), (x, Hpx - int(z['y'][1] * px_m))], fill=(255, 0, 200, 170), width=1); k_ += 1
    d.rectangle([0, 0, 520, 18], fill=(0, 0, 0, 200))
    d.text((4, 3), f"{F['face']} L {F['L']:.1f} m  shots {','.join(s['tag'][:14] for s in F['shots']) or 'NONE'}  cov {filled.mean():.0%}", fill=(255, 255, 255, 255))
    ys = np.where(filled.any(1))[0]
    if len(ys):      # crop to the photographed height band (+1 m), keep the metre labels honest by cropping only rows
        y0 = max(0, ys[0] - int(px_m)); y1 = min(Hpx, ys[-1] + int(px_m)); img = img.crop((0, y0, Wpx, y1))
    tiles.append(img)

if not tiles: print('no street face with usable shots'); sys.exit(2)
Wmax = 2000
tiles = [t.resize((max(1, int(t.width * min(1.0, Wmax / t.width))), max(1, int(t.height * min(1.0, Wmax / t.width))))) for t in tiles]
rows, cur, w = [], [], 0          # pack tiles left to right in rows ≤ 2000 px
for t in sorted(tiles, key=lambda t: -t.height):
    if cur and w + t.width > Wmax: rows.append(cur); cur, w = [], 0
    cur.append(t); w += t.width + 6
if cur: rows.append(cur)
orig = []
for F in faces:
    for s in F['shots'][:1]:
        if len(orig) < 2: orig.append(Image.open(s['file']).convert('RGB').resize((700, 430)))
Wt = max(max(sum(t.width + 6 for t in r) for r in rows), 700 * len(orig)); Ht = sum(max(t.height for t in r) + 6 for r in rows) + (430 if orig else 0)
sheet = Image.new('RGB', (Wt, Ht), (25, 25, 25)); y = 0
for r in rows:
    x = 0
    for t in r: sheet.paste(t, (x, y)); x += t.width + 6
    y += max(t.height for t in r) + 6
for k, o in enumerate(orig): sheet.paste(o, (k * 700, y))
sheet.save(f'{W_}/facade_sheet.jpg', quality=88)
json.dump(auto, open(f'{W_}/facade_auto.json', 'w', encoding='utf8'), indent=1)
print('SHEET', sheet.size, {k: (v['coverage'], v['baySpacingCandidates'][:1]) for k, v in auto['faces'].items()})
