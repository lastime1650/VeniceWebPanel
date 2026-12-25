# 패치 평균 (sRGB 0..255): 사진 대 렌더 — 영역은 화면 비율 상자 [x0,y0,x1,y1], 사진·렌더 따로 줄 수 있음
#  python scripts/render/pr-patches.py <patches.json> [variants=pr]   →  표 (사진 / 변형별 평균 RGB, 밝기 L, 비 L/L사진)
#  patches.json: [{ "pano": id, "pan": "060", "name": "wall R", "box": [..], "boxR": [..]? }]
import sys, json, os
import numpy as np
from PIL import Image
spec = json.load(open(sys.argv[1], encoding='utf8')); vars_ = (sys.argv[2] if len(sys.argv) > 2 else 'pr').split(',')
R = os.path.join('refs', 'roadview', sys.argv[3] if len(sys.argv) > 3 else 'yangjae')
def mean(f, b):
    im = Image.open(f).convert('RGB'); w, h = im.size
    a = np.asarray(im.crop((int(b[0] * w), int(b[1] * h), int(b[2] * w), int(b[3] * h))), float).reshape(-1, 3)
    return a.mean(0)
L = lambda c: 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
print('%-28s %-16s ' % ('patch', 'photo') + ' '.join('%-22s' % v for v in vars_))
for p in spec:
    d = os.path.join(R, p['pano'])
    ph = mean(os.path.join(d, f"pan-{p['pan']}.jpg"), p['box'])
    row = '%-28s %-16s ' % (f"{p.get('point','')} {p['pan']} {p['name']}", '%d/%d/%d' % tuple(ph))
    for v in vars_:
        f = os.path.join(d, f"_{v}-pan-{p['pan']}.jpg")
        if not os.path.exists(f): row += '%-22s ' % '-'; continue
        m = mean(f, p.get('boxR', p['box']))
        row += '%-22s ' % ('%d/%d/%d x%.2f' % (*m, L(m) / max(1, L(ph))))
    print(row)
