# 검토 그림 (결과물 아님, refs/rapid/review/): 타일 결과를 항공 위에 — 칠 = 지붕 색 종류, 테 = 판정
#  테: 초록 = 항공 확인, 빨강 = 못 찾음(남김), 흰 점선 = 못 찾아서 뺀 미연결/OSM 바닥, 노랑 굵게 = 박공·모임지붕, 숫자 = 높이(m) (--labels)
#  python scripts/seoul/rapid/review.py <tile> [--level 14] [--crop x0 z0 x1 z1] [--scale 0.5] [--labels] [--grid] [--out 파일]
import os, sys, json
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
import air
from tile import run_tile, RC_GREEN, RC_GREY, RC_LIGHT, RC_DARK, RC_RED, RC_BLUE, RC_GIWA, ROOF_FLAT
from merge import F_AIR_OK, F_AIR_MISS, F_H_GUESS, ROOT
FILL = {RC_GREEN: (40, 200, 120), RC_GREY: (150, 150, 150), RC_LIGHT: (255, 255, 255), RC_DARK: (30, 30, 30), RC_RED: (230, 60, 40), RC_BLUE: (50, 90, 255), RC_GIWA: (90, 60, 140)}

def review(key, level=14, crop=None, scale=0.5, labels=False, out=None, recs=None, dropped=None, grid=False):
    if recs is None:
        dropped = []
        _, recs = run_tile(key, level, dropped=dropped)
    i, j = map(int, key.split('_'))
    x0, z0, x1, z1 = crop or (i * 1000, j * 1000, (i + 1) * 1000, (j + 1) * 1000)
    M = air.Mosaic(level, x0, z0, x1, z1, fetch=False)
    cs, rs = M.px([x0, x1, x0, x1], [z0, z0, z1, z1])
    c0, c1, r0, r1 = int(max(0, min(cs))), int(min(M.img.shape[1], max(cs))), int(max(0, min(rs))), int(min(M.img.shape[0], max(rs)))
    base = Image.fromarray(M.img[r0:r1, c0:c1].copy())
    fill = Image.new('RGBA', base.size, (0, 0, 0, 0)); fd = ImageDraw.Draw(fill)
    d = ImageDraw.Draw(base)
    def P(p):
        a = np.asarray(p.exterior.coords); c, r = M.px(a[:, 0], a[:, 1]); return list(zip(c - c0, r - r0))
    def Ps(p, dx, dz):
        a = np.asarray(p.exterior.coords) + [dx, dz]; c, r = M.px(a[:, 0], a[:, 1]); return list(zip(c - c0, r - r0))
    w = max(1, int(round(2 * (0.25 / M.res) ** 0.5)))
    for b in recs:
        if b['cx'] < x0 - 50 or b['cx'] > x1 + 50 or b['cz'] < z0 - 50 or b['cz'] > z1 + 50: continue
        f = b['flags']
        rc = b.get('roofCol', 0)
        if rc in FILL and 'shift' in b: fd.polygon(Ps(b['p'], *b['shift']), fill=FILL[rc] + (90,))
        col = (60, 255, 60) if f & F_AIR_OK else (255, 40, 40) if f & F_AIR_MISS else (255, 255, 0)
        d.line(P(b['p']) + [P(b['p'])[0]], fill=col, width=w)
        if b.get('roof', 0) != ROOF_FLAT: d.line(P(b['p']) + [P(b['p'])[0]], fill=(255, 220, 0), width=w + 2)
        if labels:
            c, r = M.px(b['cx'], b['cz']); d.text((float(c) - c0 - 6, float(r) - r0 - 5), f"{b['h']:.0f}{'?' if f & F_H_GUESS else ''}", fill=(255, 255, 255))
    for b in dropped or []:
        pts = P(b['p'])
        for k in range(0, len(pts) - 1):
            if k % 2 == 0: d.line([pts[k], pts[k + 1]], fill=(255, 255, 255), width=w)
    if grid:   # 50 m 격자 (지도 미터) — 손 고침 자리 읽기용
        import math as _m
        for gx in range(int(_m.floor(x0 / 50) * 50), int(x1) + 1, 50):
            a = [M.px(gx, zz) for zz in (z0, z1)]; d.line([(float(a[0][0]) - c0, float(a[0][1]) - r0), (float(a[1][0]) - c0, float(a[1][1]) - r0)], fill=(255, 255, 0), width=1)
            d.text((float(a[0][0]) - c0 + 2, 2), str(gx), fill=(255, 255, 0))
        for gz in range(int(_m.floor(z0 / 50) * 50), int(z1) + 1, 50):
            a = [M.px(xx, gz) for xx in (x0, x1)]; d.line([(float(a[0][0]) - c0, float(a[0][1]) - r0), (float(a[1][0]) - c0, float(a[1][1]) - r0)], fill=(255, 255, 0), width=1)
            d.text((2, float(a[0][1]) - r0 + 2), str(gz), fill=(255, 255, 0))
    im = Image.alpha_composite(base.convert('RGBA'), fill).convert('RGB')
    if scale != 1: im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    out = out or os.path.join(ROOT, 'refs', 'rapid', 'review', f'{key}.jpg')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, quality=86)
    return out

if __name__ == '__main__':
    a = sys.argv[1:]
    key = a[0]
    lv = int(a[a.index('--level') + 1]) if '--level' in a else 14
    crop = tuple(map(float, a[a.index('--crop') + 1:a.index('--crop') + 5])) if '--crop' in a else None
    sc = float(a[a.index('--scale') + 1]) if '--scale' in a else 0.5
    out = a[a.index('--out') + 1] if '--out' in a else None
    print(review(key, lv, crop, sc, '--labels' in a, out, grid='--grid' in a))
