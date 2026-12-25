# 항공(스마트서울맵 0.25 m 모자이크) 위에 HD 도로 타일 겹쳐 보기 (검사 3)
# 사용: python -I overlay.py <tile dir> <mosaic.jpg> <out.jpg> [x0,z0,x1,z1 지도 창] [px/m]
import sys, os, json, glob, math
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from decode import read_tile, dashes
from hdshp import KX, KZ

Image.MAX_IMAGE_PIXELS = None
COL = {'y': (255, 200, 0), 'w': (255, 255, 255), 'b': (40, 120, 255)}
tr = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True)


def map2en(x, z):
    lon = 127.115 + np.asarray(x) / KX; lat = 37.5025 - np.asarray(z) / KZ
    return tr.transform(lon, lat)


def main(tdir, mos, out, win=None, ppm=2.0, report=None):
    ix = json.load(open(f'{tdir}/index.json', encoding='utf8'))
    geo = json.load(open(mos[:-4] + '.json'))
    img = Image.open(mos).convert('RGB')
    W0, N0, res = geo['west_E'], geo['north_N'], geo['res_m']
    if win is None:
        # 모자이크 전체를 지도 좌표로
        from pyproj import Transformer as T2
        inv = T2.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
        lo, la = inv.transform([W0, W0 + img.width * res], [N0, N0 - img.height * res])
        xs = (np.array(lo) - 127.115) * KX; zs = -(np.array(la) - 37.5025) * KZ
        win = (xs.min(), zs.min(), xs.max(), zs.max())
    x0, z0, x1, z1 = win
    Wp, Hp = int((x1 - x0) * ppm), int((z1 - z0) * ppm)
    # 항공을 지도 격자로 다시 뽑기 (점마다 E,N → 화소)
    gx, gz = np.meshgrid(x0 + (np.arange(Wp) + 0.5) / ppm, z0 + (np.arange(Hp) + 0.5) / ppm)
    E, N = map2en(gx.ravel(), gz.ravel())
    px = ((np.asarray(E) - W0) / res).astype(int); py = ((N0 - np.asarray(N)) / res).astype(int)
    ok = (px >= 0) & (py >= 0) & (px < img.width) & (py < img.height)
    A = np.asarray(img)
    base = np.zeros((Hp * Wp, 3), np.uint8)
    base[ok] = A[py[ok], px[ok]]
    base = (base.reshape(Hp, Wp, 3) * 0.75).astype(np.uint8)
    im = Image.fromarray(base); dr = ImageDraw.Draw(im, 'RGBA')
    P = lambda x, z: list(zip(((np.asarray(x) - x0) * ppm).tolist(), ((np.asarray(z) - z0) * ppm).tolist()))
    for f in sorted(glob.glob(f'{tdir}/*.bin')):
        t = read_tile(f, ix)
        FILL = {0: (255, 0, 255, 34), 1: (255, 120, 0, 60), 2: (0, 200, 255, 40)}
        for pg in t['polys']:
            r0 = pg['rings'][0]
            if r0[:, 0].max() < x0 or r0[:, 0].min() > x1 or r0[:, 1].max() < z0 or r0[:, 1].min() > z1:
                continue
            m = Image.new('L', im.size, 0); md = ImageDraw.Draw(m)
            md.polygon(P(r0[:, 0], r0[:, 1]), fill=255)
            for h in pg['rings'][1:]:
                md.polygon(P(h[:, 0], h[:, 1]), fill=0)
            im.paste(Image.new('RGB', im.size, FILL[pg['cls']][:3]), (0, 0), m.point(lambda v: v * FILL[pg['cls']][3] // 255))
        for e in t['edges']:
            dr.line(P(e[:, 0], e[:, 1]), fill=(0, 255, 255, 200), width=1)
        for r in t['runs']:
            st = ix['styles'][r['style']]
            if r['x'].max() < x0 or r['x'].min() > x1 or r['z'].max() < z0 or r['z'].min() > z1:
                continue
            c = COL[st['c']]
            wpx = max(1, int(round(st['w'] * ppm)))
            offs = [0.0] if not st['dbl'] else [0.15, -0.15]
            for k, off in enumerate(offs):
                x, z = r['x'], r['z']
                if off:
                    xy = np.c_[x, z]; tv = np.gradient(xy, axis=0); tv /= np.linalg.norm(tv, axis=1)[:, None] + 1e-9
                    nv = np.c_[tv[:, 1], -tv[:, 0]]; xy = xy + nv * off; x, z = xy[:, 0], xy[:, 1]
                d = st['d1'] if k == 0 else st['d2']
                for seg in dashes(x, z, r['s0'], d):
                    dr.line(P(seg[:, 0], seg[:, 1]), fill=c + (255,), width=wpx)
        for s in t['stripes']:
            ca, sa = math.cos(s['a']), math.sin(s['a'])
            hl, hw = s['L'] / 2, s['W'] / 2
            q = np.array([[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]])
            xs = s['x'] + q[:, 0] * ca - q[:, 1] * sa; zs = s['z'] + q[:, 0] * sa + q[:, 1] * ca
            dr.polygon(P(xs, zs), fill=(0, 255, 255, 180))
        for g in t['glyphs']:
            ca, sa = math.cos(g['a']), math.sin(g['a'])
            hl, hw = g['L'] / 2, g['W'] / 2
            q = np.array([[hl, 0], [-hl, hw], [-hl, -hw]])
            xs = g['x'] + q[:, 0] * ca - q[:, 1] * sa; zs = g['z'] + q[:, 0] * sa + q[:, 1] * ca
            dr.polygon(P(xs, zs), outline=(0, 255, 0, 255))
    if report:
        rp = json.load(open(report, encoding='utf8'))
        for u in rp.get('unexplained_list', []):
            (a, b), = P([u['x']], [u['z']]); dr.ellipse([a - 6, b - 6, a + 6, b + 6], outline=(255, 0, 0, 255), width=2)
        for g in rp.get('gap_list', []):
            (a, b), = P([g[0]], [g[1]]); dr.rectangle([a - 6, b - 6, a + 6, b + 6], outline=(0, 255, 0, 255), width=2)
        for g in rp.get('off_mark_list', []):
            (a, b), = P([g[0]], [g[1]]); dr.ellipse([a - 5, b - 5, a + 5, b + 5], outline=(255, 255, 0, 255), width=2)
        for g in rp.get('off_list', []):
            (a, b), = P([g[0]], [g[1]]); dr.rectangle([a - 2, b - 2, a + 2, b + 2], fill=(255, 128, 0, 255))
        for g in rp.get('dup_list', []):
            (a, b), = P([g[0]], [g[1]]); dr.ellipse([a - 4, b - 4, a + 4, b + 4], outline=(255, 0, 255, 255), width=2)
    im.save(out, quality=88)
    print(out, im.size)


if __name__ == '__main__':
    a = sys.argv
    win = tuple(map(float, a[4].split(','))) if len(a) > 4 else None
    main(a[1], a[2], a[3], win, float(a[5]) if len(a) > 5 else 2.0, a[6] if len(a) > 6 else None)
