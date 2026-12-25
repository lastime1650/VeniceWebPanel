# 미리보기용 합성 (terrain-river v5): base 타일 + 공학 단면 창들 (창 가장자리 250 m 는 base 로 선형 섞음 — 미리보기 전용, 계약 출력 아님)
#  python -I -X utf8 scripts/seoul/terrain/river_compose.py <base_dir> <out_dir> 다리1,다리2,...
import sys, os, json, shutil
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
base, out, names = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
EDGE = 250.0
ROAD_KEEP, ROAD_BLEND = 12.0, 10.0
import shapely, urllib.request
CC = os.path.join(RWORK, 'chunk-roads'); os.makedirs(CC, exist_ok=True)
def chunk_roads(cx, cz):
    f = os.path.join(CC, f'{cx}_{cz}.json')
    if os.path.exists(f): return json.load(open(f, encoding='utf8'))
    try: r = json.loads(urllib.request.urlopen(f'http://127.0.0.1:5173/api/seoul/chunk?cx={cx}&cz={cz}', timeout=30).read()).get('r', [])
    except Exception as e: log('chunk fetch fail', cx, cz, e); return []
    json.dump(r, open(f, 'w', encoding='utf8')); return r
from scipy import ndimage
_H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz')); _g = _H['sk'] != 1
HX, HZ, HY = _H['x'].astype(float), _H['z'].astype(float), _H['h'].astype(float) - DATUM; del _H
os.makedirs(out, exist_ok=True)
idx = json.load(open(f'{base}/index.json', encoding='utf8'))
acc = {}
for nm in names:
    d = np.load(os.path.join(RWORK, f'sect-{nm}.npz')); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    D = (d['NEW'] - d['B']).astype(np.float64)
    xs = G.xs(); zs = G.zs()
    wx = np.clip(np.minimum(xs - G.x0, G.x1 - xs) / EDGE, 0, 1); wz = np.clip(np.minimum(zs - G.z0, G.z1 - zs) / EDGE, 0, 1)
    w = np.outer(wz, wx)
    # 도로 둘레는 base 그대로 (2026-12-14 검은 선: 단면 판이 HD 닻 사이 보도·교통섬·제방 길 밑으로 내려가 청크 보도·연석 밑이 드러남)
    #  HD 지상 점 (sk≠1) 12 m 안 = base, 12–22 m 선형으로 창 값
    #  도로 = HD 점 (교량 표시 sk 와 상관없이) 가운데 그 자리 base 땅과 2 m 안인 것 (지상·흙쌓기 진입로). 회랑 (C) 밖은 바꾸지 않음 (10 m 섞음)
    hm = (HX > G.x0 - 30) & (HX < G.x1 + 30) & (HZ > G.z0 - 30) & (HZ < G.z1 + 30)
    Bw = d['B'].astype(np.float64); jj, ii = G.ij(HX[hm], HZ[hm]); ok = G.inside(jj, ii)
    jj, ii, hy = jj[ok], ii[ok], HY[hm][ok]; atg = np.abs(Bw[jj, ii] - hy) < 2.0
    R = np.zeros((G.nz, G.nx), bool); R[jj[atg], ii[atg]] = True
    # 청크 도로 (OSM, /api/seoul/chunk 의 r = [종류, 폭, 좌표…]) — 회랑 안 청크만. 폭/2 + 2 m (보도) 안 = 도로
    Cm0 = d['C'].astype(bool); cj, ci = np.nonzero(Cm0[::8, ::8]); cxz = {(int(np.floor((G.x0 + i_ * 40.0) / 200)), int(np.floor((G.z0 + j_ * 40.0) / 200))) for j_, i_ in zip(cj, ci)}
    lines = []
    for cx, cz in sorted(cxz):
        for q in chunk_roads(cx, cz):
            try: cls_, wd, co = q[0], float(q[1] or 6), q[2]
            except Exception: continue
            if len(co) >= 4: lines.append(shapely.LineString(np.asarray(co, float).reshape(-1, 2)).buffer(wd / 2 + 2.0, cap_style='flat'))
    RO = np.zeros_like(R)
    if lines: RO = np.asarray(G.rasterize(shapely.union_all(lines)), bool)
    log(nm, 'chunks', len(cxz), 'osm road polys', len(lines))
    dist = ndimage.distance_transform_edt(~R) * G.S; dosm = ndimage.distance_transform_edt(~RO) * G.S
    Cm = d['C'].astype(bool); dc = ndimage.distance_transform_edt(Cm) * G.S
    w = w * np.minimum(np.clip((dist - ROAD_KEEP) / ROAD_BLEND, 0, 1), np.clip(dosm / ROAD_BLEND, 0, 1)) * np.clip(dc / 10.0, 0, 1)
    log(nm, 'road-kept nodes', int(((dist <= ROAD_KEEP) | RO).sum()), 'outside corridor', int((~Cm).sum()))
    for tx, tz in G.tiles():
        sj, si = G.tile_slice(tx, tz); k = f'{tx}_{tz}'
        a = acc.setdefault(k, [np.zeros((201, 201)), np.zeros((201, 201))])
        a[0] += (w * D)[sj, si]; a[1] += w[sj, si]
n = 0
for k, ent in idx['tiles'].items():
    src = f'{base}/{k}.bin'
    if k in acc:
        t = dec_tile(src); g = t['base'] + t['v'] * t['q']
        sd, sw = acc[k]; new = g + np.where(sw > 0, sd / np.maximum(sw, 1e-9), 0) * np.minimum(sw, 1.0)
        tx, tz = map(int, k.split('_'))
        open(f'{out}/{k}.bin', 'wb').write(enc_tile(tx, tz, new.astype(np.float32))); n += 1
    else:
        shutil.copyfile(src, f'{out}/{k}.bin')
import hashlib
def mm(k, v):
    if k not in acc: return list(v[2:])
    t = dec_tile(f'{out}/{k}.bin'); g = t['base'] + t['v'] * t['q']; return [round(float(g.min()), 1), round(float(g.max()), 1)]
tiles = {k: [os.path.getsize(f'{out}/{k}.bin'), hashlib.md5(open(f'{out}/{k}.bin', 'rb').read()).hexdigest()[:8]] + mm(k, v) for k, v in idx['tiles'].items()}
ix = dict(idx); ix['tiles'] = tiles; ix['inputBaseHash'] = idx.get('baseHash'); ix['preview'] = f'terrain-river v5 공학 단면 창 {len(names)} 개 ({", ".join(names)}) + base r2, 창 가장자리 250 m 섞음, 회랑 밖과 지상·흙쌓기 도로 (HD, base 와 2 m 안) 12 m 안은 base (각각 10 m 섞음) — 미리보기 전용'
ix['baseHash'] = idx.get('baseHash') + '+river-v5prev'
json.dump(ix, open(f'{out}/index.json', 'w', encoding='utf8'), ensure_ascii=False)
log('composed', n, 'tiles changed of', len(tiles))
