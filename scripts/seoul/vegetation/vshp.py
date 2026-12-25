# 작은 SHP/DBF 읽개 (면 5/15 포함, pyshp 없이). 식생 세션 전용.
import struct, numpy as np
def read_dbf(path, enc='cp949'):
    b = open(path, 'rb').read()
    n, hlen, rlen = struct.unpack_from('<IHH', b, 4)
    fields = []; p = 32
    while b[p] != 0x0D:
        name = b[p:p + 11].split(b'\0')[0].decode('ascii', 'replace'); typ = chr(b[p + 11]); ln = b[p + 16]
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
    """→ list of records; 면·선은 [ (N,2) 배열 … ] (고리/부분마다), 점은 (x, y)"""
    b = open(path, 'rb').read()
    out = []; p = 100
    while p < len(b):
        ln = struct.unpack_from('>i', b, p + 4)[0] * 2; q = p + 8; st = struct.unpack_from('<i', b, q)[0]
        if st in (3, 13, 23, 5, 15, 25):
            npart, npt = struct.unpack_from('<ii', b, q + 36)
            parts = np.frombuffer(b, '<i4', npart, q + 44)
            pts = np.frombuffer(b, '<f8', npt * 2, q + 44 + 4 * npart).reshape(-1, 2)
            idx = list(parts) + [npt]
            out.append([pts[idx[k]:idx[k + 1]] for k in range(npart)])
        elif st in (1, 11, 21):
            out.append(struct.unpack_from('<dd', b, q + 4))
        else:
            out.append(None)
        p = q + ln
    return out
def ring_area(r):
    x, y = r[:, 0], r[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))
