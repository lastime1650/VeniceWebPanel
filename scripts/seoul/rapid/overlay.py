# 자료 ↔ 항공 겹쳐보기 (조사·검토용, 결과물 아님): 브이월드(노랑)·OSM(하늘) 원래 바닥 + 합친 결과(색 = 출처/판정)
#  python scripts/seoul/rapid/overlay.py <단계> <x0> <z0> <x1> <z1> <출력.jpg> [--merged] [--scale 0.5] [--labels]
#  합친 결과 색: 초록 = 브이월드+OSM 짝, 연두 = 브이월드만, 자홍 = OSM 만, 주황 = OSM 남은 부분, 빨강 테 = 높이 추정, 흰 점선 = 항공 지붕 못 찾음
import os, sys, json, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
import air
from merge import merge_tile, read_nd, poly_of, DATA, F_FP_VW, F_FP_OSM, F_H_GUESS, F_REMAIN, F_AIR_MISS, F_AIR_OK, F_PART

def tiles_in(x0, z0, x1, z1):
    return [f'{i}_{j}' for i in range(math.floor(x0 / 1000), math.floor((x1 - 1e-6) / 1000) + 1) for j in range(math.floor(z0 / 1000), math.floor((z1 - 1e-6) / 1000) + 1)]

def draw(level, x0, z0, x1, z1, out, merged=True, scale=1.0, labels=False, raw=True, recs=None, mosaic=None):
    M = mosaic or air.Mosaic(level, x0, z0, x1, z1, fetch=False)
    # 상자만 잘라냄
    cs, rs = M.px([x0, x1], [z0, z1])
    c0, c1 = int(max(0, min(cs))), int(min(M.img.shape[1], max(cs)))
    r0, r1 = int(max(0, min(rs))), int(min(M.img.shape[0], max(rs)))
    im = Image.fromarray(M.img[r0:r1, c0:c1].copy())
    d = ImageDraw.Draw(im)
    def P(ring):
        a = np.asarray(ring, float).reshape(-1, 2)
        c, r = M.px(a[:, 0], a[:, 1])
        return list(zip(c - c0, r - r0))
    keys = tiles_in(x0, z0, x1, z1)
    w = max(1, int(round(2 * (0.25 / M.res) ** 0.5)))
    if raw:
        for k in keys:
            for v in read_nd(os.path.join(DATA, 'vw', f'{k}.ndjson')):
                p = P(v['r'][0]); d.line(p + [p[0]], fill=(255, 230, 0), width=w)
            for o in read_nd(os.path.join(DATA, 'osm', f'{k}.ndjson')):
                p = P(o['r'][0]); d.line(p + [p[0]], fill=(0, 200, 255), width=w)
    if merged:
        if recs is None:
            recs = []
            for k in keys: recs += merge_tile(k)[0]
        for b in recs:
            f = b['flags']
            ext = np.asarray(b['p'].exterior.coords)
            p = P(ext.ravel())
            col = (60, 255, 60) if (f & F_FP_VW and b.get('osm')) else (170, 255, 120) if f & F_FP_VW else (255, 150, 0) if f & F_REMAIN else (255, 0, 255)
            if f & F_PART: col = (120, 120, 255)
            inset = [(u, v) for u, v in p]
            d.line(inset, fill=col, width=w + 1)
            if f & F_H_GUESS: d.line(inset, fill=(255, 40, 40), width=max(1, w - 1))
            if f & F_AIR_MISS:
                cu, cv = np.mean([q[0] for q in p]), np.mean([q[1] for q in p]); d.ellipse([cu - 5, cv - 5, cu + 5, cv + 5], outline=(255, 255, 255), width=2)
            if labels:
                cu, cv = M.px(b['cx'], b['cz']); d.text((float(cu) - c0, float(cv) - r0), f"{b['h']:.0f}", fill=(255, 255, 255))
    if scale != 1.0: im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS)
    im.save(out, quality=88)
    return out

if __name__ == '__main__':
    a = sys.argv
    lv = int(a[1]); x0, z0, x1, z1 = map(float, a[2:6]); out = a[6]
    sc = float(a[a.index('--scale') + 1]) if '--scale' in a else 1.0
    draw(lv, x0, z0, x1, z1, out, merged='--merged' in a, scale=sc, labels='--labels' in a, raw='--noraw' not in a)
    print(out)
