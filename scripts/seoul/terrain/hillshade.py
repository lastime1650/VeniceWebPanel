# 땅 타일 폴더 → hillshade PNG (검수용). python -I -X utf8 hillshade.py <dir> <x0> <z0> <x1> <z1> <stride> <out.png> [zexag]
#  stride = 5 m 마디 몇 개마다 하나 (1 = 5 m). 바깥 테두리 없음. 광원 북서 45°.
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile
from PIL import Image
def grid(d, x0, z0, x1, z1, s):
    st = 5; xs = np.arange(x0, x1 + 1e-6, st * s); zs = np.arange(z0, z1 + 1e-6, st * s)
    out = np.full((len(zs), len(xs)), np.nan, np.float32)
    for tx in range(math.floor(x0 / 1000), math.floor(x1 / 1000) + 1):
        for tz in range(math.floor(z0 / 1000), math.floor(z1 / 1000) + 1):
            p = f'{d}/{tx}_{tz}.bin'
            if not os.path.exists(p): continue
            ox, oz, n, stp, h = read_tile(p)
            mi = (xs >= ox) & (xs <= ox + 1000); mj = (zs >= oz) & (zs <= oz + 1000)
            ii = np.round((xs[mi] - ox) / stp).astype(int); jj = np.round((zs[mj] - oz) / stp).astype(int)
            out[np.ix_(np.flatnonzero(mj), np.flatnonzero(mi))] = h[np.ix_(jj, ii)]
    return out
def shade(h, cell, zex=1.0):
    gy, gx = np.gradient(np.nan_to_num(h, nan=np.nanmean(h)) * zex, cell)
    az, alt = math.radians(315), math.radians(45)
    slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)   # z 가 남쪽(+)인 좌표: 위쪽이 북
    s = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return np.clip(s, 0, 1)
if __name__ == '__main__':
    d = sys.argv[1]; x0, z0, x1, z1, s = map(float, sys.argv[2:7]); s = int(s); out = sys.argv[7]; zex = float(sys.argv[8]) if len(sys.argv) > 8 else 1.0
    h = grid(d, x0, z0, x1, z1, s); sh = shade(h, 5 * s, zex)
    Image.fromarray((sh * 255).astype(np.uint8)).save(out); print(out, h.shape, float(np.nanmin(h)), float(np.nanmax(h)))
