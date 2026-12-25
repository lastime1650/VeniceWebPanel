# Street-furniture source readers -> map frame (x east, z south, origin 127.115E 37.5025N; same as hdread.py).
# Raw data stays in data/seoul/src/seoul-open (local only). Returns dict kind -> list of records.
import csv, math, re, struct, glob, os, io, zipfile
import numpy as np
from pyproj import Transformer
D = 'C:/VeniceWeb/data/seoul/src/seoul-open/'
KX = 111320 * math.cos(37.5025 * math.pi / 180); KZ = 110574
def ll2m(lon, lat): return (lon - 127.115) * KX, -(lat - 37.5025) * KZ
_tr = {}
def proj2m(epsg, X, Y):
    if epsg not in _tr: _tr[epsg] = Transformer.from_crs(f'EPSG:{epsg}', 'EPSG:4326', always_xy=True)
    lon, lat = _tr[epsg].transform(X, Y); return ll2m(lon, lat)
def rcsv(name):
    with open(D + name, encoding='cp949', errors='replace', newline='') as fh: return list(csv.DictReader(fh))
def rxlsx(name, hdr_row, cols):
    import openpyxl
    ws = openpyxl.load_workbook(D + name, read_only=True, data_only=True).worksheets[0]
    out = []
    for i, r in enumerate(ws.iter_rows(values_only=True)):
        if i <= hdr_row: continue
        out.append({k: r[j] for k, j in cols.items()})
    return out
def fnum(v):
    try: return float(v)
    except (TypeError, ValueError): return None
WKT = re.compile(r'POINT\s*\(([-\d.]+) ([-\d.]+)\)')
def dbf(path, enc='cp949'):
    b = open(path, 'rb').read(); n, hl, rl = struct.unpack('<IHH', b[4:12]); fl = []; o = 32
    while b[o] != 0x0D: fl.append((b[o:o + 11].split(b'\0')[0].decode(enc, 'replace'), b[o + 16])); o += 32
    out = []
    for r in range(n):
        s = hl + r * rl + 1; row = {}
        for nm, ln in fl: row[nm] = b[s:s + ln].decode(enc, 'replace').strip(); s += ln
        out.append(row)
    return out

def load_all():
    K = {}
    def add(kind, x, z, **a):
        if x is None or z is None or not (math.isfinite(x) and math.isfinite(z)): return
        K.setdefault(kind, []).append(dict(x=round(x, 2), z=round(z, 2), **a))
    for r in rcsv('서울시 가로등 위치 정보_20261118.csv'):
        la, lo = fnum(r['위도']), fnum(r['경도'])
        if la and lo: add('lamp', *ll2m(lo, la), id=r['관리번호'])
    for r in rxlsx('서울시버스정류소위치정보(20261102).xlsx', 0, dict(id=0, ars=1, name=2, X=3, Y=4, t=5)):
        X, Y = fnum(r['X']), fnum(r['Y'])
        if X and Y and r['t'] != '한강선착장': add('busStop', *ll2m(X, Y), id=str(r['id']), name=r['name'], t=r['t'])
    for r in rxlsx('서울시중앙차로버스정류소(20261102).xlsx', 0, dict(id=0, name=2, X=3, Y=4)):
        X, Y = fnum(r['X']), fnum(r['Y'])
        if X and Y: add('busStopBRT', *ll2m(X, Y), id=str(r['id']), name=r['name'])
    for r in rcsv('서울시 소화용수 위치정보 (좌표계_ ITRF2000).csv'):
        X, Y = fnum(r['X좌표']), fnum(r['Y좌표'])
        if X and Y: add('hydrant', *proj2m(5181, X, Y), code=r['소화용수구분코드'], use=r['사용구분'])
    for r in rcsv('서울시 불법주정차_전용차로 위반 단속 CCTV 위치정보.csv'):
        la, lo = fnum(r['위도']), fnum(r['경도'])
        if la and lo: add('cctvEnforce', *ll2m(lo, la), t=r['현장구분'])
    for r in rcsv('서울시 공중화장실 위치정보.csv'):
        X, Y = fnum(r['x 좌표']), fnum(r['y 좌표'])
        if X and Y: add('toilet', *ll2m(X, Y), t=r['유형'], name=r['건물명'])
    for f, kind in [('서울시 지하철 출입구 리프트 위치정보.csv', 'subwayLift'), ('서울시 지하철역 엘리베이터 위치정보.csv', 'subwayElevator')]:
        for r in rcsv(f):
            m = WKT.search(r['노드 WKT'] or '')
            if m: add(kind, *ll2m(float(m[1]), float(m[2])), st=r['지하철역명'])
    for r in rxlsx('서울특별시 스마트폴 설치현황(2025.12).xlsx', 1, dict(t=2, f=4, la=7, lo=8, q=9)):
        la, lo = fnum(r['la']), fnum(r['lo'])
        if la and lo: add('smartPole', *ll2m(lo, la), t=r['t'], f=r['f'])
    for r in rxlsx('폭염저감시설 목록_그늘막(260910).xlsx', 7, dict(name=6, lo=9, la=10)):
        la, lo = fnum(r['la']), fnum(r['lo'])
        if la and lo: add('shade', *ll2m(lo, la), name=r['name'])
    for r in rxlsx('공공자전거 대여소 정보(26.6월 기준).xlsx', 4, dict(id=0, name=1, la=4, lo=5, lcd=7, qr=8)):
        la, lo = fnum(r['la']), fnum(r['lo'])
        if la and lo: add('bikeDock', *ll2m(lo, la), id=str(r['id']), n=int((fnum(r['lcd']) or 0) + (fnum(r['qr']) or 0)))
    for r in rxlsx('택시승차대 목록_20261110.xlsx', 1, dict(t=4, u=5, X=7, Y=8, name=15)):
        X, Y = fnum(r['X']), fnum(r['Y'])
        if X and Y: add('taxiStand', *ll2m(X, Y), t=r['t'], name=r['name'])
    p = D + 'x_안심귀갓길 안전시설물 통합데이터_SHP/안심귀갓길 안전시설물 통합데이터_수정.dbf'
    for r in dbf(p, 'cp949'):
        m = WKT.search(r['포인트 WKT'])
        if m: add('safeWay', *ll2m(float(m[1]), float(m[2])), code=r['시설코드'])
    # 신호 부착대 (OA-15546 '신호등(부착대).csv', 2023-06, properly quoted; same records as A057), EPSG:5186
    GEO = re.compile(r'SDO_ORDINATE_ARRAY\(([^)]*)\)')
    for r in rcsv('신호등(부착대).csv'):
        if r['상태'] not in ('001', ''): continue
        g = GEO.search(r['공간데이터'] or '')
        if not g: continue
        c = [float(t) for t in g[1].split(',')]
        x0, z0 = proj2m(5186, c[0], c[1]); x1, z1 = proj2m(5186, c[-2], c[-1])
        add('signalArm', x0, z0, x1=round(x1, 2), z1=round(z1, 2), mount=r['부착방식'], len=fnum(r['부착대길이']), head=r['신호등종류'],
            back=r['배면등종류'], nh=fnum(r['신호등수량']), nb=fnum(r['배면등수량']), pole=r['지주관리번호'], eve=r['고가'])
    # 안전표지 (OA-15540, 경찰청 교통안전시설물 A064_P), EPSG:5186: MRK_NUM = 별표6 번호, A062_MGRNU = 지주, MRK_MET_CD 001 정주식 002 내민식 003 부착식 004 문형식
    for r in dbf(D + 'x_안전표지 A064_P/A064_P.dbf', 'cp949'):
        if r['STAT_CDE'] not in ('001', ''): continue
        X, Y = fnum(r['XCE']), fnum(r['YCE'])
        if not X or not Y: continue
        add('policeSign', *proj2m(5186, X, Y), num=r['MRK_NUM'].strip(), pole=r['A062_MGRNU'], met=r['MRK_MET_CD'], size=r['A064_KND_C'], rmk=r['RMK'].strip())
    # 음향신호기 (OA-15543, A073_P), EPSG:5186; 4,604 without coordinates → pole id only (joined in build.py)
    for r in dbf(glob.glob(D + 'x_음향신호기 A073_P/*/A073_P*.dbf')[0], 'cp949'):
        X, Y = fnum(r['XCE']), fnum(r['YCE'])
        if X and Y: add('acoustic', *proj2m(5186, X, Y), pole=r['A062_MGRNU'])
        else: K.setdefault('acousticNoXY', []).append(dict(pole=r['A062_MGRNU']))
    return K
