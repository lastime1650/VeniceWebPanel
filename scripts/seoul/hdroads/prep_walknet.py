"""Index dedicated pedestrian-only walkways (LINK_CODE 1000/1001/1010/1011) from Seoul Open Data
'서울시 자치구별 도보 네트워크 공간정보.csv' into 4km blocks (WN.pkl) for hd-roads.
"""
import os, sys, csv, math, time, pickle, collections
import numpy as np

CSV_PATH = r'c:\VeniceWeb\data\seoul\src\seoul-open\서울시 자치구별 도보 네트워크 공간정보.csv'
BLOCKS   = r'c:\VeniceWeb\data\seoul\hdroads-work\blocks-seoul'
BLOCK = 4000
MARGIN = 200
ORIGIN_LAT, ORIGIN_LON = 37.5025, 127.115
KX = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
KZ = 110574.0
PED_ONLY = {'1000', '1001', '1010', '1011'}

def parse_linestring(wkt):
    s = wkt.strip()
    if not s.startswith('LINESTRING'):
        return None
    i0 = s.find('('); i1 = s.rfind(')')
    if i0 < 0 or i1 <= i0:
        return None
    pts = []
    for tok in s[i0 + 1:i1].split(','):
        ps = tok.strip().split()
        if len(ps) >= 2:
            lon, lat = float(ps[0]), float(ps[1])
            pts.append(((lon - ORIGIN_LON) * KX, -(lat - ORIGIN_LAT) * KZ))
    return np.array(pts, dtype=np.float64) if len(pts) >= 2 else None

def main():
    t0 = time.time()
    valid_blocks = {d for d in os.listdir(BLOCKS) if os.path.isdir(os.path.join(BLOCKS, d)) and '_' in d and d.replace('_','').replace('-','').isdigit()}
    buf = collections.defaultdict(list)
    n_tot = 0; n_ped = 0
    with open(CSV_PATH, 'r', encoding='cp949', errors='replace') as f:
        rd = csv.reader(f)
        hdr = next(rd)
        for r in rd:
            if len(r) < 7 or r[0] != 'LINK':
                continue
            n_tot += 1
            code = r[6].strip()
            if code not in PED_ONLY:
                continue
            pts = parse_linestring(r[4])
            if pts is None:
                continue
            n_ped += 1
            x0, z0 = float(pts[:, 0].min()), float(pts[:, 1].min())
            x1, z1 = float(pts[:, 0].max()), float(pts[:, 1].max())
            rec = dict(lay='WN', parts=[pts], attr=dict(code=code, id=r[5]))
            for bi in range(math.floor((x0 - MARGIN) / BLOCK), math.floor((x1 + MARGIN) / BLOCK) + 1):
                for bj in range(math.floor((z0 - MARGIN) / BLOCK), math.floor((z1 + MARGIN) / BLOCK) + 1):
                    bn = f'{bi}_{bj}'
                    if bn in valid_blocks:
                        buf[bn].append(rec)
    for bn in valid_blocks:
        p = os.path.join(BLOCKS, bn, 'WN.pkl')
        if bn in buf:
            with open(p, 'wb') as fh:
                pickle.dump(buf[bn], fh, protocol=5)
        elif os.path.exists(p):
            os.remove(p)
    print(f'Indexed {n_ped:,} dedicated pedestrian links (of {n_tot:,} total) into {len(buf)} blocks in {time.time()-t0:.1f}s')

if __name__ == '__main__':
    main()
