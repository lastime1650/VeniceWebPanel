# 생성 결과 위에서 본 그림 (재질별 색) + 항공 겹쳐 보기
import sys, os, json, gzip, struct, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/rapid')
out, x0, z0, x1, z1, png = sys.argv[1], *map(float, sys.argv[2:6]), sys.argv[6]
air = len(sys.argv) > 7 and sys.argv[7] == 'air'
COL = {'asph': '#333333', 'walk': '#c8a878', 'conc': '#ff3030', 'concU': '#ff9900', 'water': '#2060ff', 'stone': '#8a6a40', 'steel': '#00c0c0', 'steelU': '#008080'}
fig, ax = plt.subplots(figsize=(14, 14 * (z1 - z0) / (x1 - x0)))
if air:
    from air import Mosaic
    M = Mosaic(14, x0, z0, x1, z1, fetch=False)
    # 지도 좌표로 펼치기 (작은 회전 무시 — 모자이크 픽셀 → 지도)
    cs, rs = M.px(np.array([x0, x1]), np.array([z0, z1]))
    ax.imshow(M.img[int(rs[0]):int(rs[1]), int(cs[0]):int(cs[1])], extent=(x0, x1, z1, z0))
idx = json.load(open(out + '/index.json', encoding='utf8'))
for key in idx['tiles']:
    raw = gzip.decompress(open(f'{out}/{key}.bin', 'rb').read())
    jl = struct.unpack('<I', raw[4:8])[0]; meta = json.loads(raw[8:8 + jl]); base = 8 + jl
    tx, tz = meta['t']
    for m in sorted(meta['meshes'], key=lambda m: ['water','stone','concU','conc','steelU','asph','walk','steel'].index(m['m']) if m['m'] in ['water','stone','concU','conc','steelU','asph','walk','steel'] else 9):
        if m['l'] == 0 and m['m'] in ('concU',): continue
        if os.environ.get('ONLY') and m['m'] not in os.environ['ONLY'].split(','): continue
        U = np.frombuffer(raw, '<u2', m['n'] * 3, base + m['o']).reshape(-1, 3)
        V = np.c_[U[:, 0] * 0.02, U[:, 1].view('<i2') * 0.02, U[:, 2] * 0.02] + [tx * 1000, 0, tz * 1000]
        T = np.frombuffer(raw, '<u2' if m.get('i', 4) == 2 else '<u4', m['t'] * 3, base + m['o'] + m['n'] * 6).reshape(-1, 3)
        pc = PolyCollection(V[T][:, :, [0, 2]], facecolor=COL.get(m['m'], 'm'), edgecolor='none', alpha=0.35 if air else 0.6)
        ax.add_collection(pc)
    for it in meta['inst']:
        A = np.frombuffer(raw, '<f4', it['n'] * 8, base + it['o']).reshape(-1, 8)
        ax.scatter(A[:, 0] + tx * 1000, A[:, 2] + tz * 1000, s=14 if it['p'] == 'col' else 0.3, c='lime' if it['p'] == 'col' else 'c')
ax.set_xlim(x0, x1); ax.set_ylim(z1, z0); ax.set_aspect('equal')
plt.savefig(png, dpi=80, bbox_inches='tight')
