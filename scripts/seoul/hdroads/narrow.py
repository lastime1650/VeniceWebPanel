# 좁은 길 원천 → work/narrow.pkl (지도 좌표)
#  · NGII 1:5,000 연속수치지도 N3A_A0010000 도로경계면 (SCLS A0013110 / A0013118) = 길 전체 폭 (건물선~건물선, 인도 포함)
#  · N3L_A0033320 의 A0033324 인도 면 (WIDT = 인도 폭) — 인도가 실제로 있는 길에만 있음
#  · 서울 교통안전시설물 A004_A 횡단보도 면 (EPSG:5186, STAT_CDE 001 = 정상만)
#  zip 은 필요한 것만 scratch 에 풀어 읽고 지움 (원천은 이 PC 만)
# 사용: python -I narrow.py <scratch dir> [out.pkl]
import sys, os, glob, pickle, zipfile, shutil, time
import numpy as np
from pyproj import Transformer
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from hdshp import shp, dbf, tomap, KX, KZ
from common import WORK

C5 = 'C:/VeniceWeb/data/seoul/src/ngii/contin5000'
OPEN = 'C:/VeniceWeb/data/seoul/src/seoul-open'
t5186 = Transformer.from_crs('EPSG:5186', 'EPSG:4326', always_xy=True)


def unzip(zp, dst):
    os.makedirs(dst, exist_ok=True)
    with zipfile.ZipFile(zp) as z:
        for n in z.namelist():
            if n.lower().endswith(('.shp', '.dbf', '.shx')):
                z.extract(n, dst)
    return glob.glob(f'{dst}/**/*.shp', recursive=True)[0]


def rings(path, conv, keep=lambda row: True):
    out = []
    for r, row in zip(shp(path), dbf(path[:-4] + '.dbf')):
        if not r or not keep(row):
            continue
        parts = []
        for p in r[1]:
            X, Z = conv(p[:, 0], p[:, 1])
            parts.append(np.c_[X, Z].astype(np.float64))
        out.append(dict(parts=parts, attr=row))
    return out


def conv5186(E, N):
    lon, lat = t5186.transform(np.asarray(E, float), np.asarray(N, float))
    return (np.asarray(lon) - 127.115) * KX, -(np.asarray(lat) - 37.5025) * KZ


def main(scr, out):
    t0 = time.time()
    d = os.path.join(scr, 'narrow-src')
    rb = rings(unzip(f'{C5}/(B021)연속수치지도(서울특별시)_N3A_A0010000.zip', d + '/rb'), tomap)
    sw = rings(unzip(f'{C5}/(B021)연속수치지도(서울특별시)_N3L_A0033320.zip', d + '/sw'), tomap, lambda r: r.get('SCLS') == 'A0033324')
    xd = d + '/xw'
    xz = glob.glob(f'{OPEN}/x_횡단보도*/A004_A*.zip')[0]   # 이미 풀어 둔 교통안전시설물 묶음 안의 횡단보도 zip
    xw = rings(unzip(xz, xd), conv5186, lambda r: r.get('STAT_CDE') == '001')
    pickle.dump(dict(rb=rb, sw=sw, xw=xw, src=dict(rb='NGII 1:5,000 N3A_A0010000', sw='NGII 1:5,000 N3L_A0033320 (A0033324)', xw='서울시 교통안전시설물 A004 횡단보도')),
                open(out, 'wb'), protocol=5)
    shutil.rmtree(d, ignore_errors=True)
    print('rb', len(rb), 'sw', len(sw), 'xw', len(xw), round(time.time() - t0, 1), 's')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else WORK + '/narrow.pkl')
