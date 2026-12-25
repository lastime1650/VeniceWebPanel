# 구마다 항공 겹쳐 보기 1 장 (검사 3): 스마트서울맵 항공(Only) 수준 14 (0.25 m), 구마다 500 m 창 하나
#  메인 승인 2026-12-12: 초당 2 장 이하, Referer, refs/satellite/<구>/ 에만 (public/·텍스처 금지, 라이선스 미확인). ≈2020 사진 — HD 와 다르면 HD.
#  창 = 그 구 HD 세트(서울특별시_<구>) 노면선이 가장 촘촘한 100 m 칸 둘레. 타일은 rapid 세션 캐시(refs/satellite/rapid/14)에 있으면 그것을 씀.
#  python -I air_gu.py pick <blocks dir> <windows.json>
#  python -I air_gu.py fetch <windows.json>            → refs/satellite/<구>/hdroads-air/window.jpg + .json
#  python -I air_gu.py overlay <windows.json> <tile dir> [check.json …]
import os, sys, json, math, time, io, collections, urllib.request
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
os.environ.setdefault('AIR_RATE', '2')
sys.path.insert(0, os.path.join(HERE, '..', 'rapid'))
import air as AIR   # rapid 세션 파일: 읽기만 (함수·키·공용 속도 제한)

ROOT = 'C:/VeniceWeb'
W = 500.0


def pick(blocks, out):
    from batch import load, blocks as blist
    acc = collections.defaultdict(collections.Counter)
    for name in blist(blocks):
        for e in load(f'{blocks}/{name}', 'B2'):
            if not e['set'].startswith('서울특별시_'):
                continue
            P = e['parts'][0]
            for x, z in P[:, [0, 2]][::2]:
                acc[e['set'][6:]][(int(x // 100), int(z // 100))] += 1
    wins = {}
    for gu, c in sorted(acc.items()):
        (i, j), n = c.most_common(1)[0]
        cx, cz = (i + 0.5) * 100, (j + 0.5) * 100
        wins[gu] = dict(x0=cx - W / 2, z0=cz - W / 2, x1=cx + W / 2, z1=cz + W / 2, n=n)
    json.dump(wins, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(len(wins), 'windows')


def fetch(wfile):
    wins = json.load(open(wfile, encoding='utf8'))
    for gu, w in wins.items():
        d = f'{ROOT}/refs/satellite/{gu}/hdroads-air'
        if os.path.exists(f'{d}/window.json'):
            continue
        os.makedirs(d, exist_ok=True)
        E, N = AIR.local_to_en(np.array([w['x0'], w['x1'], w['x0'], w['x1']]), np.array([w['z0'], w['z0'], w['z1'], w['z1']]))
        e0, e1, n0, n1 = min(E) - 10, max(E) + 10, min(N) - 10, max(N) + 10
        tx0, tx1 = int((e0 - AIR.E0) // 64), int((e1 - AIR.E0) // 64)
        ty0, ty1 = int((n0 - AIR.N0) // 64), int((n1 - AIR.N0) // 64)
        img = Image.new('RGB', ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
        got = 0
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                t = AIR.get_tile(14, tx, ty)        # 캐시 → 없으면 받음 (공용 속도 제한, Referer)
                if t is None:
                    continue
                img.paste(Image.fromarray(t), ((tx - tx0) * 256, (ty1 - ty) * 256)); got += 1
        img.save(f'{d}/window.jpg', quality=90)
        json.dump(dict(crs='EPSG:5179', res_m=0.25, west_E=AIR.E0 + 64 * tx0, north_N=AIR.N0 + 64 * (ty1 + 1), size_px=list(img.size), window_map=w,
                       source='Seoul Smart Map aerial (dawul_onlyair, level 14) — local reference only, ≈2020'), open(f'{d}/window.json', 'w'))
        print(gu, got, 'tiles', flush=True)


def overlay(wfile, tdir, report=None):
    from overlay import main as ovl
    wins = json.load(open(wfile, encoding='utf8'))
    for gu, w in wins.items():
        d = f'{ROOT}/refs/satellite/{gu}/hdroads-air'
        if not os.path.exists(f'{d}/window.json'):
            continue
        ovl(tdir, f'{d}/window.jpg', f'{d}/overlay.jpg', (w['x0'], w['z0'], w['x1'], w['z1']), 2.0, report)


if __name__ == '__main__':
    a = sys.argv
    if a[1] == 'pick': pick(a[2], a[3])
    elif a[1] == 'fetch': fetch(a[2])
    elif a[1] == 'overlay': overlay(a[2], a[3], a[4] if len(a) > 4 else None)
