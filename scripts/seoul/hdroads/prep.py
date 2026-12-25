# 원천 → 4 km 블록(200 m 여유)별 층 파일 (메모리 한정: 세트 하나씩 읽고 바로 디스크로)
#  work/blocks/<bi>_<bj>/<층>.pkl  — 같은 파일에 pickle 여러 번 이어 씀 (읽을 때 끝까지 load)
#  층: HD  B2 A2 B3 C3 A3 A1 FAC(C1·C6·B1·C4)  /  1:5,000 RB(도로경계면) SW(인도 면)  /  서울 XW(교통안전시설물 횡단보도)
# 사용: python -I prep.py [--circle cx,cz,r]   (원은 시험판: 원과 겹치는 요소만)
import sys, os, glob, pickle, zipfile, shutil, time, math, argparse, collections
import numpy as np
import shapely
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from hdshp import ROOT, sets, read_layer, shp, dbf, tomap
from extract import MAP, date_of
from narrow import conv5186, C5, OPEN
from common import WORK

BLOCK = 4000
MARGIN = 200
KEEP = {'B2': ('Type', 'Kind', 'L_LinkID', 'R_LinkID'), 'A2': ('LinkType', 'MaxSpeed', 'LaneNo', 'RoadType', 'RoadRank', 'RoadNo'), 'B3': ('Type', 'Kind', 'LinkID'),
        'C3': ('Type', 'IsCentral', 'LowHigh'), 'A3': ('Kind', 'RoadType'), 'A1': ('NodeType',),
        'C1': ('Type', 'LinkID', 'Ref_Lane', 'PostID'), 'C6': ('Type',), 'B1': ('Type', 'SubType', 'LinkID', 'Ref_Lane', 'PostID', 'Remark'), 'C4': ('Type', 'LinkID', 'Ref_Lane')}
FAC = {'C1', 'C6', 'B1', 'C4'}


class Sink:
    def __init__(self, root, region):
        self.root = root; self.region = region; self.buf = collections.defaultdict(list); self.n = collections.Counter()
        if region is not None:
            shapely.prepare(region)

    def add(self, lay, e, bb):
        if self.region is not None and not self.region.intersects(shapely.box(*bb)):
            return
        for bi in range(math.floor((bb[0] - MARGIN) / BLOCK), math.floor((bb[2] + MARGIN) / BLOCK) + 1):
            for bj in range(math.floor((bb[1] - MARGIN) / BLOCK), math.floor((bb[3] + MARGIN) / BLOCK) + 1):
                self.buf[(bi, bj, lay)].append(e)
        self.n[lay] += 1

    def flush(self):
        for (bi, bj, lay), L in self.buf.items():
            d = f'{self.root}/{bi}_{bj}'
            os.makedirs(d, exist_ok=True)
            with open(f'{d}/{lay}.pkl', 'ab') as fh:
                pickle.dump(L, fh, protocol=5)
        self.buf.clear()


def bbox(parts):
    A = np.vstack(parts)
    return (A[:, 0].min(), A[:, -1].min(), A[:, 0].max(), A[:, -1].max())


def hd(sink):
    for s in sets():
        if s == '서울특별시도_31호선(1)':
            continue
        grp = 'gu' if s.startswith('서울특별시_') else ('road' if s.startswith('서울특별시도') else 'special')
        for f in glob.glob(f'{ROOT}/{s}/SEC*/*/*.shp'):
            lay = os.path.basename(f)[:-4]
            if lay not in MAP:
                continue
            nl, ren = MAP[lay]
            nl = {'C3N': 'C3', 'B1N': 'B1', 'C1N': 'C1', 'C6N': 'C6', 'C4N': 'C4'}.get(nl, nl)   # 새 스키마 시설·연석 → 같은 이름 (Type 은 원래 값 그대로, schema 로 구분)
            if nl not in KEEP:
                continue
            sec = f.replace('\\', '/').split('/')[-3]
            for r in read_layer(f):
                a0 = {ren.get(k, k): v for k, v in r['attr'].items()}
                a = {k: a0.get(k, '') for k in KEEP[nl]}; a['ID'] = a0.get('ID', '')
                if lay == 'RS1_ROADBORDER':
                    a['Type'] = '4' if a0.get('Kerb') == '1' else 'RS1'
                schema = 'new' if lay[:2] in ('NT', 'RM', 'RS', 'SF', 'PW') else 'old'
                parts = [p.astype(np.float64) for p in r['parts']]
                e = dict(lay=nl, set=s, grp=grp, sec=sec, kind=r['kind'], parts=parts, attr=a, date=date_of(a0), id=a['ID'], schema=schema, src=lay)
                xz = [p[:, [0, 2]] for p in parts]
                sink.add('FAC' if nl in FAC else nl, e, bbox(xz))
        sink.flush()
        print('set', s, dict(sink.n), flush=True)


def c5000(sink, scr):
    d = os.path.join(scr, 'prep-c5000')
    def unz(zp, dst):
        os.makedirs(dst, exist_ok=True)
        with zipfile.ZipFile(zp) as z:
            for n in z.namelist():
                if n.lower().endswith(('.shp', '.dbf', '.shx')):
                    z.extract(n, dst)
        return glob.glob(f'{dst}/**/*.shp', recursive=True)[0]
    for lay, zp, keep, conv in (
            ('RB', f'{C5}/(B021)연속수치지도(서울특별시)_N3A_A0010000.zip', lambda r: True, tomap),
            ('SW', f'{C5}/(B021)연속수치지도(서울특별시)_N3L_A0033320.zip', lambda r: r.get('SCLS') == 'A0033324', tomap),
            ('XW', glob.glob(f'{OPEN}/x_횡단보도*/A004_A*.zip')[0], lambda r: r.get('STAT_CDE') == '001', conv5186)):
        f = unz(zp, f'{d}/{lay}')
        for r, row in zip(shp(f), dbf(f[:-4] + '.dbf')):
            if not r or not keep(row):
                continue
            parts = []
            for p in r[1]:
                X, Z = conv(p[:, 0], p[:, 1])
                parts.append(np.c_[X, Z])
            a = {k: row.get(k, '') for k in ('SCLS', 'WIDT', 'A004_KND_C', 'FRM_CDE')}
            sink.add(lay, dict(lay=lay, parts=parts, attr=a), bbox(parts))
        sink.flush()
        print(lay, sink.n[lay], flush=True)
    shutil.rmtree(d, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--circle'); ap.add_argument('--out', default=WORK + '/blocks'); ap.add_argument('--scratch', default=WORK + '/scr')
    a = ap.parse_args()
    from build import below_normal
    below_normal()
    t0 = time.time()
    region = None
    if a.circle:
        cx, cz, r = map(float, a.circle.split(',')); region = shapely.Point(cx, cz).buffer(r, quad_segs=32)
    shutil.rmtree(a.out, ignore_errors=True)
    sink = Sink(a.out, region)
    hd(sink)
    c5000(sink, a.scratch)
    pickle.dump(dict(block=BLOCK, margin=MARGIN, circle=a.circle, counts=dict(sink.n)), open(f'{a.out}/meta.pkl', 'wb'))
    print('prep', dict(sink.n), round(time.time() - t0, 1), 's')


if __name__ == '__main__':
    main()
