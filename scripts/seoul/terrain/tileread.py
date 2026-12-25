# public/seoul-ground 형식 타일 읽기 (검증용): window(dir, x0, z0, x1, z1) → (y 격자, step) — y = 고도 − datum
import gzip, struct, math, numpy as np
def read_tile(path):
    raw = gzip.decompress(open(path, 'rb').read())
    magic, ver, n, step, ox, oz, base, q, _ = struct.unpack_from('<IHHfiiffI', raw, 0)
    d = np.frombuffer(raw, '<i2', n * n, 32).reshape(n, n).astype(np.int64)
    v = np.cumsum(np.c_[np.cumsum(d[:, 0])[:, None], d[:, 1:]], axis=1)
    return ox, oz, n, step, base + v * q
def window(dirp, x0, z0, x1, z1):
    _, _, n, step, _ = read_tile(f'{dirp}/{math.floor(x0/1000)}_{math.floor(z0/1000)}.bin')
    nx = int(round((x1 - x0) / step)) + 1; nz = int(round((z1 - z0) / step)) + 1
    out = np.full((nz, nx), np.nan)
    for tx in range(math.floor(x0 / 1000), math.floor(x1 / 1000) + 1):
        for tz in range(math.floor(z0 / 1000), math.floor(z1 / 1000) + 1):
            try: ox, oz, n, st, h = read_tile(f'{dirp}/{tx}_{tz}.bin')
            except FileNotFoundError: continue
            for j in range(n):
                zz = oz + j * st
                if zz < z0 - 1e-6 or zz > z1 + 1e-6: continue
                jj = int(round((zz - z0) / step))
                i0 = max(0, int(math.ceil((x0 - ox) / st - 1e-9))); i1 = min(n - 1, int(math.floor((x1 - ox) / st + 1e-9)))
                if i1 < i0: continue
                out[jj, int(round((ox + i0 * st - x0) / step)):int(round((ox + i1 * st - x0) / step)) + 1] = h[j, i0:i1 + 1]
    return out, step
