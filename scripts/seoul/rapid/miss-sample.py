# 못찾음 표본: 구의 '항공 못찾음'(남긴 것) 중 무작위 N개를 번호 붙은 모음 그림으로 (검토용, refs/rapid/review/<구>/misses-*.jpg)
#  python scripts/seoul/rapid/miss-sample.py <구> [--n 50] [--level 13] [--seed 1]
#  칸마다: 항공 그대로 + 바닥 테(빨강) + 번호·높이·출처. 분류(있음/가림/철거/공사/모름)는 사람·에이전트가 눈으로.
import os, sys, json, random
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
import air
from tile import run_tile
from merge import F_AIR_MISS, F_FP_OSM, F_H_GUESS, ROOT

def main():
    a = sys.argv[1:]
    gu = a[0]
    opt = lambda k, d: type(d)(a[a.index(k) + 1]) if k in a else d
    n, level, seed = opt('--n', 50), opt('--level', 13), opt('--seed', 1)
    A = json.load(open(os.path.join(ROOT, 'data', 'seoul', 'rapid', 'gu-tiles.json'), encoding='utf8'))
    tiles = A['gu'][gu]
    rnd = random.Random(seed)
    pool = []
    for key in tiles:
        st, recs = run_tile(key, level, write=False)
        for b in recs:
            if b['flags'] & F_AIR_MISS: pool.append((key, b))
    picks = rnd.sample(pool, min(n, len(pool)))
    S, cols = 200, 5   # 칸 크기 px, 열 수
    rows = (len(picks) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * S, rows * S), (0, 0, 0))
    lines = []
    for k, (key, b) in enumerate(picks):
        ext = np.asarray(b['p'].exterior.coords)
        cx, cz = b['cx'], b['cz']
        half = max(20.0, 0.7 * max(np.ptp(ext[:, 0]), np.ptp(ext[:, 1])) + 0.25 * b['h'])
        M = air.Mosaic(level, cx - half, cz - half, cx + half, cz + half, fetch=False)
        c0, r0 = M.px(cx - half, cz - half); c1, r1 = M.px(cx + half, cz + half)
        c0, c1, r0, r1 = int(min(c0, c1)), int(max(c0, c1)), int(min(r0, r1)), int(max(r0, r1))
        im = Image.fromarray(M.img[max(0, r0):r1, max(0, c0):c1].copy())
        d = ImageDraw.Draw(im)
        c, r = M.px(ext[:, 0], ext[:, 1])
        d.line(list(zip(c - max(0, c0), r - max(0, r0))), fill=(255, 40, 40), width=2)
        im = im.resize((S, S))
        d = ImageDraw.Draw(im)
        src = 'osm' if b['flags'] & F_FP_OSM else 'vw'
        d.rectangle([0, 0, S, 14], fill=(0, 0, 0))
        d.text((3, 1), f"{k + 1} {b['h']:.0f}m{'?' if b['flags'] & F_H_GUESS else ''} {src} {b.get('ymd') or ''}", fill=(255, 255, 255))
        sheet.paste(im, ((k % cols) * S, (k // cols) * S))
        lines.append({'no': k + 1, 'tile': key, 'x': round(cx, 1), 'z': round(cz, 1), 'h': round(b['h'], 1), 'src': b.get('src'), 'ymd': b.get('ymd'), 'fl': b.get('fl')})
    od = os.path.join(ROOT, 'refs', 'rapid', 'review', gu)
    os.makedirs(od, exist_ok=True)
    out = os.path.join(od, f'misses-{seed}.jpg')
    sheet.save(out, quality=88)
    json.dump({'gu': gu, 'pool': len(pool), 'picks': lines}, open(os.path.join(od, f'misses-{seed}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    print(f'{gu}: 못찾음 {len(pool)} 중 {len(picks)}개 → {out}')

if __name__ == '__main__':
    main()
