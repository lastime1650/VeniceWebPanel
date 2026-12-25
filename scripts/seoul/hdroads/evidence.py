# 'HD 기록 자체' 결함의 항공 확인 (메인 심사 2026-12-12): 종류마다 3 곳, 항공만 | 항공 + 그린 HD 선 (지점 동그라미)
#  python -I evidence.py <tile dir> <check.json> <mosaic.jpg> <out dir> [--n 3] [--win 40] [--ppm 8]
#  항공은 refs/satellite/ 에만 있고 결과도 refs/ 아래 (public 아님). 모자이크 밖 지점은 건너뜀
import sys, os, json, argparse
import numpy as np
from PIL import Image, ImageDraw, ImageFont
FONT = ImageFont.truetype('C:/Windows/Fonts/malgun.ttf', 13)
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import overlay
from pyproj import Transformer
from hdshp import KX, KZ

KIND_KO = {'unexplained_ends': '설명 안 된 선 끝', 'yellow_breaks': '황색 중앙선 끊김', 'gaps': '0.2 m 넘는 틈 (실선)', 'dash_breaks': '점선 위상 끊김',
           'off_lines': '차도 밖 선', 'off_marks': '차도 밖 표시', 'duplicates': '중복'}


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('tdir'); ap.add_argument('check'); ap.add_argument('mos'); ap.add_argument('out')
    ap.add_argument('--n', type=int, default=3); ap.add_argument('--win', type=float, default=40); ap.add_argument('--ppm', type=float, default=8)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    os.makedirs(a.out, exist_ok=True)
    ck = json.load(open(a.check, encoding='utf8'))
    inv = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)
    M = []   # 모자이크 여럿 (쉼표): 지점마다 그것을 담은 첫 모자이크
    for mp in a.mos.split(','):
        geo = json.load(open(mp[:-4] + '.json')); img = Image.open(mp).convert('RGB'); W0, N0, res = geo['west_E'], geo['north_N'], geo['res_m']
        mg = min(200, img.width // 5)
        lo, la = inv.transform([W0 + mg * res, W0 + (img.width - mg) * res], [N0 - mg * res, N0 - (img.height - mg) * res])
        xs = (np.array(lo) - 127.115) * KX; zs = -(np.array(la) - 37.5025) * KZ
        M.append((mp, geo, img, xs.min(), xs.max(), zs.min(), zs.max()))
    which = lambda x, z: next((m for m in M if m[3] < x < m[4] and m[5] < z < m[6]), None)
    inside = lambda x, z: which(x, z) is not None
    report = {}
    for kind, items in ck['cause_items'].items():
        hd = [it for it in items if it['why'].startswith('hd')]
        if not hd:
            continue
        pick = []
        for it in hd:
            if inside(it['x'], it['z']) and all(np.hypot(it['x'] - p['x'], it['z'] - p['z']) > 60 for p in pick):
                pick.append(it)
            if len(pick) == a.n:
                break
        cells = []
        for k, it in enumerate(pick):
            h = a.win / 2; win = (it['x'] - h, it['z'] - h, it['x'] + h, it['z'] + h)
            f_on = os.path.join(a.out, f'{kind}_{k}_on.png')
            mm = which(it['x'], it['z'])
            overlay.main(a.tdir, mm[0], f_on, win, a.ppm)
            on = Image.open(f_on).convert('RGB')
            # 항공만: 같은 창을 선 없이 (overlay 의 다시 뽑기만)
            air = air_only(mm[2], mm[1], win, a.ppm)
            for im in (on, air):
                d = ImageDraw.Draw(im); c = (a.win / 2 * a.ppm)
                d.ellipse([c - 18, c - 18, c + 18, c + 18], outline=(255, 0, 255), width=3)
            pair = Image.new('RGB', (on.width * 2 + 6, on.height + 26), (0, 0, 0))
            pair.paste(air, (0, 26)); pair.paste(on, (on.width + 6, 26))
            ImageDraw.Draw(pair).text((6, 6), f"{KIND_KO.get(kind, kind)} #{k + 1}  ({it['x']:.1f}, {it['z']:.1f})  {it['why']}  | 왼쪽 항공, 오른쪽 항공 + HD 선", fill=(255, 255, 0), font=FONT)
            cells.append(pair); os.remove(f_on)
        if cells:
            sheet = Image.new('RGB', (cells[0].width, sum(c.height for c in cells) + 6 * len(cells)), (0, 0, 0))
            y = 0
            for c in cells:
                sheet.paste(c, (0, y)); y += c.height + 6
            fn = os.path.join(a.out, f'evidence_{kind}.jpg'); sheet.save(fn, quality=85)
            report[kind] = dict(hd_total=len(hd), shown=[dict(x=it['x'], z=it['z']) for it in pick], file=fn)
            print(kind, len(hd), 'hd items,', len(pick), 'shown ->', fn)
    json.dump(report, open(os.path.join(a.out, 'evidence.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)


def air_only(img, geo, win, ppm):
    W0, N0, res = geo['west_E'], geo['north_N'], geo['res_m']
    x0, z0, x1, z1 = win
    Wp, Hp = int((x1 - x0) * ppm), int((z1 - z0) * ppm)
    gx, gz = np.meshgrid(x0 + (np.arange(Wp) + 0.5) / ppm, z0 + (np.arange(Hp) + 0.5) / ppm)
    E, N = overlay.map2en(gx.ravel(), gz.ravel())
    px = ((np.asarray(E) - W0) / res).astype(int); py = ((N0 - np.asarray(N)) / res).astype(int)
    A = np.asarray(img)
    ok = (px >= 0) & (py >= 0) & (px < A.shape[1]) & (py < A.shape[0])
    out = np.zeros((Hp * Wp, 3), np.uint8); out[ok] = A[py[ok], px[ok]]
    return Image.fromarray(out.reshape(Hp, Wp, 3))


if __name__ == '__main__':
    main()
