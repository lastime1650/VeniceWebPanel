# NGII 1:5,000 연속수치지도 (풀어 둔 scratch: data/seoul/structures-work/c5k) 읽기 → 지도 좌표
import sys, os
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/hdroads')
import numpy as np
import hdshp
from hdshp import shp, tomap
C5K = 'C:/VeniceWeb/data/seoul/structures-work/c5k'
def _dec(b): return b.decode('cp949', 'replace')
def dbf(path):
    old = hdshp._dec; hdshp._dec = _dec
    try: return hdshp.dbf(path)
    finally: hdshp._dec = old
def read(code):
    """[(kind, [ndarray(n,2) x,z]), attr]"""
    p = f'{C5K}/{code}'
    recs = shp(p + '.shp'); rows = dbf(p + '.dbf')
    out = []
    for rec, row in zip(recs, rows):
        if rec is None: continue
        k, parts = rec
        g = []
        for P in parts:
            x, z = tomap(P[:, 0], P[:, 1]); g.append(np.c_[x, z])
        out.append((k, g, row))
    return out
