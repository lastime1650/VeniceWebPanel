# 단면 확인: 방화대교 북쪽 (−25313, −9727, 북쪽으로 ±300 m), 성산대교 남단 닫힌 15 m 등고선 (−19900, −4035, 동서·남북 ±150 m) — v2 / 판
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid
d = sys.argv[1]; out = {}
def prof(name, x0, z0, dx, dz, R, step=10):
    rows = []
    for t in range(-R, R + 1, step):
        x, z = x0 + dx * t, z0 + dz * t
        a = grid('public/seoul-ground', x - x % 5, z - z % 5, x - x % 5, z - z % 5, 1)[0, 0] + 29.24; b = grid(d, x - x % 5, z - z % 5, x - x % 5, z - z % 5, 1)[0, 0] + 29.24
        rows.append([t, round(float(a), 2), round(float(b), 2)])
    out[name] = rows; print(name, 'max v2', max(r[1] for r in rows), 'max new', max(r[2] for r in rows), 'rows', rows[::5])
prof('banghwa-N (t: south +)', -25313, -9727, 0, 1, 300, 25)
prof('seongsan-S E-W', -19900, -4035, 1, 0, 150); prof('seongsan-S N-S', -19900, -4035, 0, 1, 150)
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; out['ground'] = stamp.of(d)
json.dump(out, open(sys.argv[2], 'w'), indent=1)
