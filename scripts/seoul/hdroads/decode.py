# public/seoul-hdroads 타일 읽기 (검사용, hdRoads.ts 와 같은 형식 v3)
import gzip, struct, math, json
import numpy as np

TILE = 1000


def _unpack(raw, o, lens, q, xo, ox, oz, with_y):
    n = len(lens); tot = int(sum(lens))
    first = np.frombuffer(raw, '<u2', 2 * n, o).reshape(-1, 2).astype(np.int64); o += 4 * n
    dx = np.frombuffer(raw, '<i2', tot - n, o).astype(np.int64); o += 2 * (tot - n)
    dz = np.frombuffer(raw, '<i2', tot - n, o).astype(np.int64); o += 2 * (tot - n)
    ys = None
    if with_y:
        ys = np.frombuffer(raw, '<i2', tot, o).astype(float); o += 2 * tot
        ys = np.where(ys != -32768, ys / 100, np.nan)
    out = []; k = 0; m = 0
    for r, L in enumerate(lens):
        X = np.r_[first[r, 0], first[r, 0] + np.cumsum(dx[k:k + L - 1])]; Z = np.r_[first[r, 1], first[r, 1] + np.cumsum(dz[k:k + L - 1])]
        k += L - 1
        A = np.c_[X * q + xo + ox, Z * q + xo + oz]
        out.append((A, ys[m:m + L] if ys is not None else None)); m += L
    return out, o


def read_tile(path, index):
    raw = gzip.decompress(open(path, 'rb').read())
    magic, ver, _, i, j, nR, nRV, nP, nRing, nPV, nG, nS, nE, nEV, _r = struct.unpack_from('<IHHiiIIIIIIIIII', raw, 0)
    assert ver == 4, ver
    q, xo = index['q'], index['xoff']
    ox, oz = i * TILE, j * TILE
    o = 64
    hdr = []
    for _ in range(nR):
        st, fl, n, s0, x0, z0, _p = struct.unpack_from('<BBHfHHI', raw, o); o += 16
        hdr.append((st, fl, n, s0, x0, z0))
    tot = sum(h[2] for h in hdr)
    dx = np.frombuffer(raw, '<i2', tot - nR, o).astype(np.int64); o += 2 * (tot - nR)
    dz = np.frombuffer(raw, '<i2', tot - nR, o).astype(np.int64); o += 2 * (tot - nR)
    yy = np.frombuffer(raw, '<i2', tot, o).astype(float); o += 2 * tot
    runs = []; k = 0; m = 0
    for st, fl, n, s0, x0, z0 in hdr:
        X = np.r_[x0, x0 + np.cumsum(dx[k:k + n - 1])]; Z = np.r_[z0, z0 + np.cumsum(dz[k:k + n - 1])]; k += n - 1
        y = yy[m:m + n]; m += n
        s = y != -32768
        runs.append(dict(style=st, flags=fl, s0=s0, x=X * q + xo + ox, z=Z * q + xo + oz, y=np.where(s, y / 100, np.nan), s=s))
    o += (-o) % 4
    ph = []
    for _ in range(nP):
        cls, _p, nr = struct.unpack_from('<BBH', raw, o); o += 4; ph.append((cls, nr))
    rl = list(struct.unpack_from(f'<{nRing}H', raw, o)) if nRing else []; o += 2 * nRing
    o += (-o) % 4
    rr, o = _unpack(raw, o, rl, q, xo, ox, oz, True) if nRing else ([], o)
    o += (-o) % 4
    polys = []; k = 0
    for cls, nr in ph:
        polys.append(dict(cls=cls, rings=[r[0] for r in rr[k:k + nr]], y=[r[1] for r in rr[k:k + nr]])); k += nr
    glyphs = []
    for _ in range(nG):
        kk, x, z, a, L, W, y, _p = struct.unpack_from('<HHHHHHhH', raw, o); o += 16
        glyphs.append(dict(k=kk, x=x * q + xo + ox, z=z * q + xo + oz, a=a / 65535 * 2 * math.pi, L=L / 100, W=W / 100, y=None if y == -32768 else y / 100))
    stripes = []
    for _ in range(nS):
        x, z, a, L, W, y, c = struct.unpack_from('<HHHHHhH', raw, o); o += 14
        stripes.append(dict(x=x * q + xo + ox, z=z * q + xo + oz, a=a / 65535 * 2 * math.pi, L=L / 100, W=W / 100, y=None if y == -32768 else y / 100, c=c))
    o += (-o) % 4
    el = list(struct.unpack_from(f'<{nE}H', raw, o)) if nE else []; o += 2 * nE
    o += (-o) % 4
    ee, o = _unpack(raw, o, el, q, xo, ox, oz, False) if nE else ([], o)
    assert o == len(raw), (o, len(raw))
    return dict(i=i, j=j, runs=runs, polys=polys, glyphs=glyphs, stripes=stripes, edges=[e[0] for e in ee])


def dashes(x, z, s0, d):
    """run 조각을 칠한 구간 목록으로 [(xs, zs)] (d = (칠, 빔) 또는 None)"""
    xy = np.c_[x, z]
    cl = np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    if d is None:
        return [xy]
    on, off = d; P = on + off
    out = []
    s = s0 + cl
    k0 = math.floor(s[0] / P)
    for k in range(k0, math.floor(s[-1] / P) + 1):
        a, b = max(k * P, s[0]), min(k * P + on, s[-1])
        if b <= a:
            continue
        t = np.r_[a, s[(s > a) & (s < b)], b]
        out.append(np.c_[np.interp(t, s, xy[:, 0]), np.interp(t, s, xy[:, 1])])
    return out
