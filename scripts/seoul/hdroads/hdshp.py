# NGII 정밀도로지도 SHP/DBF 읽기 (PolylineZ / PointZ / PolygonZ, DBF cp949·utf8) — hdroads 공용
#  원본은 이 PC 에만 (data/seoul/src/ngii/hdmap/x). 가공한 기하만 public/seoul-hdroads 로 나감.
import struct, math, os, glob
import numpy as np
from pyproj import Transformer

ROOT = 'C:/VeniceWeb/data/seoul/src/ngii/hdmap/x'
# 지도 좌표 (seoulWorld.ts toLocal): x = (lon − 127.115)·KX, z = −(lat − 37.5025)·KZ
KX = 111320 * math.cos(37.5025 * math.pi / 180)
KZ = 110574
_tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)


def tomap(E, N):
    lon, lat = _tr.transform(np.asarray(E, dtype=float), np.asarray(N, dtype=float))
    return (np.asarray(lon) - 127.115) * KX, -(np.asarray(lat) - 37.5025) * KZ


def _dec(b):
    for e in ('utf8', 'cp949'):
        try:
            return b.decode(e)
        except UnicodeDecodeError:
            pass
    return b.decode('cp949', 'replace')


def dbf(path):
    b = open(path, 'rb').read()
    n, hl, rl = struct.unpack('<IHH', b[4:12])
    fl = []
    o = 32
    while b[o] != 0x0D:
        fl.append((_dec(b[o:o + 11].split(b'\0')[0]), b[o + 16]))
        o += 32
    out = []
    for r in range(n):
        s = hl + r * rl + 1
        row = {}
        for nm, ln in fl:
            row[nm] = _dec(b[s:s + ln]).strip()
            s += ln
        out.append(row)
    return out


def shp(path):
    """[(kind, [ndarray(n,3) E,N,Z]) | None] — kind 'pt' | 'line' | 'poly'"""
    b = open(path, 'rb').read()
    o = 100
    res = []
    while o < len(b):
        _, cl = struct.unpack('>ii', b[o:o + 8])
        o += 8
        st = struct.unpack('<i', b[o:o + 4])[0]
        rec = None
        if st in (1, 11, 21):
            x, y = struct.unpack('<dd', b[o + 4:o + 20])
            z = struct.unpack('<d', b[o + 20:o + 28])[0] if st == 11 else float('nan')
            rec = ('pt', [np.array([[x, y, z]])])
        elif st in (3, 13, 23, 5, 15, 25):
            np_, npt = struct.unpack('<ii', b[o + 36:o + 44])
            parts = list(struct.unpack(f'<{np_}i', b[o + 44:o + 44 + 4 * np_])) + [npt]
            po = o + 44 + 4 * np_
            xy = np.frombuffer(b[po:po + 16 * npt], dtype='<f8').reshape(-1, 2)
            po += 16 * npt
            z = np.full(npt, np.nan)
            if st in (13, 15):
                z = np.frombuffer(b[po + 16:po + 16 + 8 * npt], dtype='<f8')
            P = np.c_[xy, z]
            rec = ('poly' if st in (5, 15, 25) else 'line', [P[parts[i]:parts[i + 1]] for i in range(np_)])
        res.append(rec)
        o += cl * 2
    return res


def sets():
    return sorted(os.path.basename(p) for p in glob.glob(ROOT + '/*'))


def layer_files(setname, layer):
    return sorted(glob.glob(f'{ROOT}/{setname}/SEC*/*/{layer}.shp'))


def read_layer(path):
    """레코드마다 dict(kind, parts=[map ndarray(n,3): x, y(정표고), z], attr)"""
    recs = shp(path)
    rows = dbf(path[:-4] + '.dbf')
    out = []
    allp = [p for r in recs if r for p in r[1]]
    if not allp:
        return out
    A = np.vstack(allp)
    X, Z = tomap(A[:, 0], A[:, 1])
    i = 0
    for rec, row in zip(recs, rows):
        if rec is None:
            continue
        kind, parts = rec
        g = []
        for p in parts:
            n = len(p)
            g.append(np.c_[X[i:i + n], p[:, 2], Z[i:i + n]])
            i += n
        out.append(dict(kind=kind, parts=g, attr=row))
    return out
