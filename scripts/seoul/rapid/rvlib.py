# 신속 건물 × 거리뷰 공용: 게시 타일(bin) 읽기, 지도 좌표 ↔ 위경도
import os, struct, json, math
import numpy as np
from shapely.geometry import Polygon
ROOT = 'C:/VeniceWeb'
OUT = os.path.join(ROOT, 'data/seoul/rapid/out')
LAT0, LON0 = 37.5025, 127.115
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
KINDS = ['yes', 'apartments', 'villa', 'house', 'retail', 'office', 'commercial', 'school', 'church', 'industrial', 'warehouse', 'hotel', 'hospital',
         'social', 'civic', 'sports', 'garage', 'part', 'detached', 'residential', 'university', 'kindergarten', 'public', 'government', 'train_station',
         'shed', 'garages', 'hut', 'kiosk', 'college', 'chapel', 'cathedral', 'terrace', 'semidetached_house', 'factory', 'dormitory', 'service',
         'transportation', 'greenhouse', 'temple', 'stadium', 'toilets']
F = dict(ROUGH=1, FP_VW=2, FP_OSM=4, H_A16=8, H_FL=16, H_OSM=32, H_GUESS=64, AIR_OK=128, AIR_MISS=256, ROOF_AIR=512, PART=1024, REMAIN=2048, ADDED_AIR=4096, NEW=8192, REPLACED_REG=16384, H_EST=32768)

def to_local(lat, lon): return (lon - LON0) * KX, -(lat - LAT0) * KZ
def to_ll(x, z): return LAT0 - z / KZ, LON0 + x / KX

def read_bin(key, out_dir=OUT):
    d = open(os.path.join(out_dir, f'{key}.bin'), 'rb').read()
    magic, ver, _, ox, oz, n, nR, nV, nS = struct.unpack_from('<IHHiiIIII', d, 0)
    o = struct.calcsize('<IHHiiIIII')
    def take(dt, cnt, pad=True):
        nonlocal o
        a = np.frombuffer(d, dt, cnt, o); o += a.nbytes
        if pad: o += (-a.nbytes) % 4
        return a
    rs = take('<u4', n + 1); vs = take('<u4', nR + 1); V = take('<i2', nV * 2).reshape(-1, 2)
    hs = take('<u2', n); mins = take('<u2', n); fl = take('<u2', n); yr = take('<u2', n)
    sm = take('u1', n * 8, False).reshape(n, 8); nm = take('<i4', n, False)
    names = json.loads(d[o:o + nS].decode('utf8')) if nS else []
    out = []
    for k in range(n):
        rings = [V[vs[r]:vs[r + 1]] * 0.05 + [ox, oz] for r in range(rs[k], rs[k + 1])]
        if len(rings[0]) < 3: continue
        try: p = Polygon(rings[0])
        except Exception: continue
        out.append({'key': key, 'i': k, 'p': p, 'h': hs[k] / 10, 'minH': mins[k] / 10, 'flags': int(fl[k]), 'year': int(yr[k]), 'kind': KINDS[sm[k][0]] if sm[k][0] < len(KINDS) else 'yes',
                    'fl': int(sm[k][2]), 'name': names[nm[k]] if nm[k] >= 0 else None, 'added': int(sm[k][6]), 'hs': int(sm[k][7]), 'roofCol': int(sm[k][4]), 'ex': int(sm[k][5])})
    return out
