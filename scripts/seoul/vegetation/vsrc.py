# 식생 원천 읽개 (식생 세션): 산림청 1:5,000 임상도 · 환경부 세분류 토지피복 2024 → 지도 좌표 다각형 (상자 안만)
#  둘 다 이 PC 안 자료 (라이선스 불분명·비영리) — 가공 기하만 public 으로
import os, glob, math, struct
import numpy as np
from pyproj import Transformer
from vshp import read_dbf, read_shp
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
_tr = {}
def to_map(epsg, X, Y):
    t = _tr.get(epsg) or _tr.setdefault(epsg, Transformer.from_crs(epsg, 4326, always_xy=True))
    lon, lat = t.transform(X, Y)
    return np.stack([(np.asarray(lon) - 127.115) * KX, -(np.asarray(lat) - 37.5025) * KZ], 1)
def from_map(epsg, x, z):
    t = _tr.get(-epsg) or _tr.setdefault(-epsg, Transformer.from_crs(4326, epsg, always_xy=True))
    return t.transform(127.115 + x / KX, 37.5025 - z / KZ)
def shp_bbox(path):
    b = open(path, 'rb').read(100); return struct.unpack_from('<4d', b, 36)
def _rings_to_polys(gg, epsg):
    """SHP 고리들 → [[바깥, 구멍…], …] (지도 좌표; 지도 z 가 북쪽 − 라 면적 부호로 바깥 가름)"""
    rings = [to_map(epsg, R[:, 0], R[:, 1]) for R in gg]
    outs, holes = [], []
    for R in rings:
        a = 0.5 * np.sum(R[:, 0] * np.roll(R[:, 1], -1) - R[:, 1] * np.roll(R[:, 0], -1))
        (outs if a > 0 else holes).append(R)
    if len(outs) == 1: return [[outs[0]] + holes]
    from matplotlib.path import Path
    res = [[o] for o in outs]
    for h in holes:
        for r in res:
            if Path(r[0]).contains_point(h[0]): r.append(h); break
    return res
def _load(path, epsg, bb, keep=lambda r: True, margin=50):
    (E0, N0), (E1, N1) = from_map(epsg, bb[0] - margin, bb[3] + margin), from_map(epsg, bb[2] + margin, bb[1] - margin)
    e0, e1, n0, n1 = min(E0, E1), max(E0, E1), min(N0, N1), max(N0, N1)
    fb = shp_bbox(path)
    if fb[2] < e0 or fb[0] > e1 or fb[3] < n0 or fb[1] > n1: return []
    _, rows = read_dbf(path[:-4] + '.dbf'); geo = read_shp(path)
    out = []
    for r, gg in zip(rows, geo):
        if not gg or not keep(r): continue
        r0 = gg[0]
        if r0[:, 0].max() < e0 or r0[:, 0].min() > e1 or r0[:, 1].max() < n0 or r0[:, 1].min() > n1: continue
        for P in _rings_to_polys(gg, epsg): out.append((r, P))
    return out

# ── 임상도: (속성, 다각형) — 속성은 고른 열만
def kfs_stands(bb):
    out = []
    for r, P in _load(os.path.join(ROOT, 'data', 'seoul', 'src', 'kfs', 'x', '11.shp'), 5179, bb):
        h = r.get('HEIGHT') or ''
        note = r.get('ETC_PCMTT') or ''
        out.append(({'frtp': int(r.get('FRTP_CD') or 0), 'sp': r.get('KOFTR_NM') or '', 'dnst': r.get('DNST_CD') or '',
                     'h': (int(h) + 1.0) if h.isdigit() and int(h) > 0 and '수고측정불가' not in note else None,   # 2 m 급의 가운데
                     'age': int(r.get('AGCLS_CD') or 0), 'note': note,
                     'nofill': int(r.get('FRTP_CD') or 0) == 0 or any(k in note for k in ('암석지', '묘지', '절개지'))}, P))
    return out
CONIFER = ('소나무', '리기다', '잣나무', '곰솔', '스트로브', '편백', '삼나무', '전나무', '해송', '침엽')
LARCH = ('낙엽송', '메타', '낙우송')
def kfs_group(a):
    """임상도 → 수종군 번호 (0 broad, 1 conifer, 2 larch), 혼효림은 -1 (그루마다 반반)"""
    s = a['sp']
    if any(k in s for k in LARCH): return 2
    if any(k in s for k in CONIFER): return 1
    if a['frtp'] == 1: return 1
    if a['frtp'] == 3 or '혼효' in s: return -1
    return 0

# ── 환경부 세분류 토지피복 2024: (L3 코드, 다각형) — 상자에 닿는 도엽만 읽음
def landcover(bb, codes=None):
    out = []
    for f in sorted(glob.glob(os.path.join(ROOT, 'data', 'seoul', 'src', 'me', 'x', '*.shp'))):
        for r, P in _load(f, 5186, bb, (lambda r: int(r.get('L3_CODE') or 0) in codes) if codes else (lambda r: True), margin=20):
            out.append((int(r.get('L3_CODE') or 0), P))
    return out

# ── 복제 구역의 자체 숲 (public/replica/*.json 의 forestFill — 그 자리는 복제가 이김): 나무 점들 + 8 m 둘레를 뺄 면으로
def replica_forest_points():
    import json
    pts = []
    for f in glob.glob(os.path.join(ROOT, 'public', 'replica', '*.json')):
        try: d = json.load(open(f, encoding='utf8'))
        except Exception: continue
        if not isinstance(d, dict): continue
        for o in d.get('objects', []):
            if o.get('kind') == 'forestFill': pts += [(t[0], t[1]) for t in o.get('trees', [])]
    return np.array(pts, float) if pts else np.zeros((0, 2))
def replica_forest_area(buf=8.0):
    from shapely.geometry import MultiPoint
    P = replica_forest_points()
    if not len(P): return None
    return MultiPoint([tuple(p) for p in P]).buffer(buf, 4).buffer(4).buffer(-4)   # 닫힘: 나무 사이 틈 메움
