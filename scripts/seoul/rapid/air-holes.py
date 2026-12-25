# 항공 빈칸 다시 받기·세기: 서울 타일(gu-tiles.json) 안의 단계 13 '.none' 을 지우고 다시 받음 (빈 13 → 14 네 장으로 채움, air.compose_from_finer)
#  python scripts/seoul/rapid/air-holes.py [--count]   → data/seoul/rapid/areas/air-holes.json (구마다 필요 칸·빈 칸·채운 칸)
import os, sys, json
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
import air
from merge import ROOT
A = json.load(open(os.path.join(ROOT, 'data', 'seoul', 'rapid', 'gu-tiles.json'), encoding='utf8'))
count_only = '--count' in sys.argv
rep = {}
for gu, keys in A['gu'].items():
    cells = set()
    for k in keys:
        i, j = map(int, k.split('_'))
        rx, ry = air.tiles_for(13, i * 1000, j * 1000, i * 1000 + 1000, j * 1000 + 1000)
        cells |= {(x, y) for x in rx for y in ry}
    fetched = [c for c in cells if os.path.exists(air.tile_path(13, *c)) or os.path.exists(air.tile_path(13, *c) + '.none')]
    none = [c for c in fetched if os.path.exists(air.tile_path(13, *c) + '.none')]
    filled = 0
    if not count_only and none:
        def retry(c):
            os.remove(air.tile_path(13, *c) + '.none')
            return air.get_tile(13, *c) is not None
        with ThreadPoolExecutor(3) as ex: filled = sum(ex.map(retry, none))
    rep[gu] = {'cells': len(cells), 'fetched': len(fetched), 'none': len(none), 'filled': filled, 'holeShare': round((len(none) - filled) / max(1, len(fetched)), 4)}
    print(gu, rep[gu], flush=True)
json.dump(rep, open(os.path.join(ROOT, 'data', 'seoul', 'rapid', 'areas', 'air-holes.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
