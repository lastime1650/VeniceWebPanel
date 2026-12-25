# 작은 SHP/DBF 읽개 (pyshp 없이): 선(3/13)·점(1/11) 과 DBF 속성
import struct, numpy as np
def read_dbf(path, enc='cp949'):
    b = open(path, 'rb').read()
    n, hlen, rlen = struct.unpack_from('<IHH', b, 4)
    fields = []; p = 32
    while b[p] != 0x0D:
        name = b[p:p + 11].split(b'\0')[0].decode('ascii'); typ = chr(b[p + 11]); ln = b[p + 16]
        fields.append((name, typ, ln)); p += 32
    rows = []
    for i in range(n):
        r = b[hlen + i * rlen: hlen + (i + 1) * rlen]; o = 1; d = {}
        for name, typ, ln in fields:
            v = r[o:o + ln].decode(enc, 'replace').strip(); o += ln
            if typ in 'NF':
                try: v = float(v)
                except ValueError: v = None
            d[name] = v
        rows.append(d)
    return fields, rows
def read_shp(path):
    """→ (type, list of records): 선은 [ (N,2) 배열 … ] (부분마다), 점은 (x, y[, z])"""
    b = open(path, 'rb').read()
    typ = struct.unpack_from('<i', b, 32)[0]
    out = []; p = 100
    while p < len(b):
        ln = struct.unpack_from('>i', b, p + 4)[0] * 2; q = p + 8; st = struct.unpack_from('<i', b, q)[0]
        if st in (3, 13, 23, 5, 15, 25):   # 선·면 (면: 첫 부분 = 바깥 고리)
            npart, npt = struct.unpack_from('<ii', b, q + 36)
            parts = np.frombuffer(b, '<i4', npart, q + 44)
            pts = np.frombuffer(b, '<f8', npt * 2, q + 44 + 4 * npart).reshape(-1, 2)
            idx = list(parts) + [npt]
            z = None
            if st in (13, 15):
                zo = q + 44 + 4 * npart + 16 * npt + 16
                z = np.frombuffer(b, '<f8', npt, zo)
            out.append([(pts[idx[k]:idx[k + 1]], None if z is None else z[idx[k]:idx[k + 1]]) for k in range(npart)])
        elif st in (1, 11, 21):
            x, y = struct.unpack_from('<dd', b, q + 4)
            z = struct.unpack_from('<d', b, q + 20)[0] if st == 11 else None
            out.append((x, y, z))
        else:
            out.append(None)
        p = q + ln
    return typ, out
