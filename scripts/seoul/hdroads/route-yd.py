# 주행 노선표에 장마다 그 노선 차로 링크의 HD 높이(yd = HD Z − datum)를 붙임 → hd-drive.mjs 가 발밑 면을 고를 때 씀
#  (고가 밑 땅길에서 카메라가 머리 위 고가로 뛰던 것, 메인 심사 R06 f010, 2026-12-12)
#  python -I route-yd.py <blocks> <routes.json> [<out.json>]   (out 없으면 덮어씀)
import sys, json
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, __import__('os').path.dirname(__file__))
from batch import load, blocks

src, rf = sys.argv[1], sys.argv[2]
out = sys.argv[3] if len(sys.argv) > 3 else rf
datum = json.load(open('C:/VeniceWeb/public/seoul-hdroads/index.json', encoding='utf8'))['datum']
R = json.load(open(rf, encoding='utf8'))
want = {i for r in R['routes'] for i in r.get('ids', [])}
P = {}
for n in blocks(src):
    for e in load(f'{src}/{n}', 'A2'):
        if e['kind'] == 'line' and e['id'] in want and e['id'] not in P:
            P[e['id']] = e['parts'][0]
for r in R['routes']:
    arr = [P[i] for i in r.get('ids', []) if i in P]
    if not arr:
        continue
    A = np.vstack(arr); T = cKDTree(A[:, [0, 2]])
    for f in r['frames']:
        d, k = T.query([f['x'], f['z']])
        f['yd'] = round(float(A[k, 1] - datum), 2) if d < 3 else None
json.dump(R, open(out, 'w', encoding='utf8'), ensure_ascii=False)
print('datum', datum, 'routes', len(R['routes']), 'links', len(P))
