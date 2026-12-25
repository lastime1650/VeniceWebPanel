# 자료 가로수(서울시 OA-23040) 높이를 거리뷰 사진에서 재기: 자료 자리(=거리) + 사진 속 수관 꼭대기 행 → 높이 (카메라 2.5 m, f 512)
#  같은 나무를 여러 파노라마에서 재면 가운데값. 결과는 replica spec treeFix 로 (자리는 자료 그대로).
#  python -I scripts/seoul/rv-treeheights.py <area> <id> [<id> ...] [--write]
import sys, json, math, os, glob
import numpy as np
from PIL import Image
area = sys.argv[1]; ids = [a for a in sys.argv[2:] if not a.startswith('--')]; WRITE = '--write' in sys.argv
R = os.path.join('refs', 'roadview', area); KX = 111320 * math.cos(math.radians(37.5025))
idx = json.load(open('public/seoul-trees/index.json', encoding='utf-8')); SP = idx['species']
trees = []
for f in glob.glob('public/seoul-trees/*_*.json'):
    t = json.load(open(f))['t']
    for i in range(0, len(t), 3): trees.append((t[i], t[i + 1], SP[t[i + 2]]))
spec = json.load(open(f'public/replica/{area}.json', encoding='utf-8'))
meas = {}
for pid in ids:
    d0 = glob.glob(os.path.join(R, pid + '*'))[0]; m = json.load(open(os.path.join(d0, 'meta.json'), encoding='utf-8'))
    cx, cz = (m['lon'] - 127.115) * KX, -(m['lat'] - 37.5025) * 110574
    shots = [(s['pan'] % 360, s['file']) for s in m['shots']]
    imgs = {}
    for (x, z, sp) in trees:
        d = math.hypot(x - cx, z - cz)
        if d < 8 or d > 60: continue
        b = math.degrees(math.atan2(x - cx, -(z - cz))) % 360
        pan, f = min(shots, key=lambda s: abs((b - s[0] + 540) % 360 - 180)); off = (b - pan + 540) % 360 - 180
        if abs(off) > 33: continue
        if f not in imgs: imgs[f] = np.asarray(Image.open(os.path.join(d0, f)).convert('RGB')).astype(int)
        a = imgs[f]; X = int(700 + 512 * math.tan(math.radians(off)))
        tops = []
        for xx in range(X - 12, X + 13, 4):
            col = a[60:470, xx]; fol = (col[:, 1] > col[:, 2] + 5) & (col.sum(1) < 430) & (col[:, 1] >= col[:, 0] - 2)
            ys = np.nonzero(fol)[0]
            if len(ys): tops.append(60 + ys[0])
        if len(tops) < 4: continue
        top = sorted(tops)[len(tops) // 4]
        if top <= 62: continue   # 수관이 화면 위로 잘림
        dd = d * math.cos(math.radians(off)); h = 2.5 + dd * (430 - top) / 512
        meas.setdefault((x, z, sp), []).append((round(h, 1), pid[:6], round(d, 1)))
out = []
for (x, z, sp), v in sorted(meas.items()):
    # 가까운 (≤40 m) 재기 둘 이상이 25 % 안에서 맞을 때만 (한 열 스캔은 앞뒤 다른 나무를 잡기 쉬움)
    near = sorted(float(h) for h, _, dd in v if dd <= 40); ok = None
    for i in range(len(near) - 1):
        if near[i + 1] <= near[i] * 1.25: ok = round((near[i] + near[i + 1]) / 2, 1); break
    print(f'{x:.1f} {z:.1f} h {ok} from', [(float(a), b, c) for a, b, c in v])
    if ok is None: continue
    h = ok
    if 3 <= h <= 25: out.append({'x': x, 'z': z, 'h': h, 'src': f'rv-treeheights {sp}: ' + ', '.join(f'{p} {float(hh)} m @{dd} m' for hh, p, dd in v)})
if WRITE:
    old = [f for f in spec.get('treeFix', []) if not any(abs(f['x'] - o['x']) < 0.2 and abs(f['z'] - o['z']) < 0.2 for o in out)]
    spec['treeFix'] = old + out; json.dump(spec, open(f'public/replica/{area}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1); print('wrote', len(out))
