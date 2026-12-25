# 속성 없는 브이월드 바닥('맨 바닥': 층수·용도·사용승인일 없고 대장에도 안 붙은 것) 규칙 — 거리뷰 대조에서 나옴 (2026-12-11)
#  · 서초 우면동 GabGLh: 소음벽 뒤 숲에 2 층 벽돌집 줄 (사진·항공·기본도 셋 다 없음), 내곡동 v6g: 비닐하우스가 10 m 사무동으로 섬
#  · 기본도를 받은 32 타일: 맨 바닥의 75% 가 기본도에 없음 (층수 있는 건물은 11%). 기본도에 없는 맨 바닥 무작위 48 을 항공으로 보니
#    유령 15 · 실제 16 · 모름 17 → 항공 '빈 땅'(roof_evidence blank) 또는 그늘 지표 ≥ 0.45 가 유령 12/14, 실제 3/16 을 가름
#  1) 찻길 위: 맨 바닥이 OSM 찻길 너비 안에 반 넘게 들면 뺌 (건물이 찻길 위에 설 수 없음; 고가·지하·덮인 길 제외)
#  2) 기본도에 없고(겹침 < 20%) 항공도 지붕이 아님(빈 땅·나무·모래·맨땅 그늘) → 뺌
#  3) 비닐하우스: 맨 바닥이 가늘고 길며(짧은 변 4–14 m, 긴/짧은 ≥ 2.5) 같은 방향 이웃 ≥ 3 (30 m 안, 방향 차 < 10°), 지붕 색이 파랑·빨강·기와가 아님
#     → kind greenhouse, 높이 3 m (폭 9 m 넘으면 연동 4.5 m). 서울 후보 834, 항공 표본 22 중 비닐하우스 16 · 찻길 위 유령 3 (1) 이 먼저 뺌)
import os, json, math
import numpy as np
import shapely
from shapely.geometry import LineString

ROOT = 'C:/VeniceWeb'
B2D = os.path.join(ROOT, 'data/seoul/rapid/base2d')
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
HALF = {'motorway': 7, 'trunk': 7, 'primary': 6, 'secondary': 5, 'tertiary': 4, 'unclassified': 3, 'residential': 2.5,
        'motorway_link': 3, 'trunk_link': 3, 'primary_link': 3, 'secondary_link': 3, 'tertiary_link': 3}
RC_GREEN, RC_RED, RC_BLUE, RC_GIWA = 1, 5, 6, 7
_road_cache = {}

def _num(s):
    try: return float(str(s).split(';')[0].replace('m', '').strip())
    except Exception: return None

def _roads4(i, j):
    if (i, j) in _road_cache: return _road_cache[(i, j)]
    out = []
    f = os.path.join(ROOT, 'data/seoul/region/osm-tiles', f'{i}_{j}.ndjson')
    if os.path.exists(f):
        for line in open(f, encoding='utf8'):
            if '"type":"way"' not in line or '"highway"' not in line: continue
            o = json.loads(line); t = o.get('tags', {}); hw = t.get('highway')
            if hw not in HALF or t.get('tunnel') not in (None, 'no') or t.get('bridge') not in (None, 'no') or t.get('covered') not in (None, 'no') \
                    or t.get('layer', '0') != '0' or t.get('area') == 'yes': continue
            xy = [((g['lon'] - 127.115) * KX, (37.5025 - g['lat']) * KZ) for g in o.get('geometry') or []]
            if len(xy) < 2: continue
            w = _num(t.get('width')); ln = _num(t.get('lanes'))
            half = w / 2 if w else ln * 1.5 if ln else HALF[hw]
            if half > 0.8: out.append(LineString(xy).buffer(half - 0.5, cap_style='flat'))
    _road_cache[(i, j)] = out
    return out

def carriageways(x0, z0, x1, z1):
    P = []
    for i in range(math.floor(x0 / 4000), math.floor(x1 / 4000) + 1):
        for j in range(math.floor(z0 / 4000), math.floor(z1 / 4000) + 1):
            P += _roads4(i, j)
    return P

def base2d_near(key):
    """둘레 3×3 기본도 다각형 (하나라도 아직 안 뽑았으면 None — 기본도 규칙을 쓰지 않음)"""
    import merge
    i, j = map(int, key.split('_')); out = []
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            f = os.path.join(B2D, f'{i + a}_{j + b}.ndjson')
            if not os.path.exists(f): return None
            for q in merge.read_nd(f):
                p = merge.poly_of(q['r'])
                if p is not None: out.append(p)
    return out

def is_bare(b, F_FP_VW, F_H_A16, F_H_FL, F_H_OSM):
    return bool(b['flags'] & F_FP_VW) and not b.get('linked') and not (b['flags'] & (F_H_A16 | F_H_FL | F_H_OSM)) and not b.get('b2d')

def ghosts(keep, key, ac, stats, dropped, F, roof_evidence, shadow_dir, roof_colour=None):
    """1)·2) 를 뺀 목록 + '우리에게만 있는 바닥' 집계 (종류별)"""
    if not keep: return keep
    BP = base2d_near(key)      # 기본도는 받아 둔 곳에서만 (None 이면 NGII 만으로 판단)
    i, j = map(int, key.split('_'))
    btr = shapely.STRtree(BP) if BP else None
    R = carriageways(i * 1000 - 100, j * 1000 - 100, i * 1000 + 1100, j * 1000 + 1100)
    rtr = shapely.STRtree(R) if R else None
    sdir = shadow_dir(ac, keep) if ac is not None else None
    # 마을(40 m 안 맨·미연결 VW 바닥 12 개 넘고 아파트·30 m 탑 없음)은 그대로: 구룡마을 -5_2 에서 판잣집 대부분이 기본도에 없고 항공 대비도 낮아 빠졌음
    #  (tile.py 약한 바닥 규칙의 마을 정의와 같음). 칠한 지붕(파랑·초록·빨강·기와)도 사람이 지은 것이라 남김
    UL = [b['p'].centroid for b in keep if b['flags'] & F['FP_VW'] and not b.get('linked')]
    utr = shapely.STRtree(UL) if UL else None
    NT = [b['p'] for b in keep if (b['kind'] in ('apartments', 'residential') and (b['h'] - b['minH']) >= 15) or b['h'] >= 30]
    ttr = shapely.STRtree(NT) if NT else None
    ctr = shapely.STRtree([b['p'].centroid for b in keep])
    gone = set()
    for b in keep:
        p = b['p']
        if b['flags'] & F['PART'] or b.get('b2d') or p.area < 25: continue
        q = p.buffer(1.5)   # 기본도·우리 바닥이 1–2 m 어긋난 같은 건물도 겹친 것으로
        cov = sum(q.intersection(BP[int(n)]).area for n in btr.query(q, predicate='intersects')) / p.area if btr is not None else (b.get('ngii') if b.get('ngii') is not None else 1.0)
        bare = is_bare(b, F['FP_VW'], F['H_A16'], F['H_FL'], F['H_OSM'])
        cls = 'Bare' if bare else 'Fl' if b['flags'] & (F['H_A16'] | F['H_FL']) else 'Osm' if b['flags'] & F['H_OSM'] else 'Guess'
        stats['n' + cls] = stats.get('n' + cls, 0) + 1
        if cov >= 0.2: continue
        stats['only' + cls] = stats.get('only' + cls, 0) + 1
        ng = b.get('ngii')
        if ng is not None and ng < 0.2: stats['onlyBoth' + cls] = stats.get('onlyBoth' + cls, 0) + 1
        if not bare: continue
        b['dens'] = len(ctr.query(p.centroid.buffer(30))) - 1      # 30 m 안 다른 건물 수 (빽빽한 동네 판단)
        if ng is None or ng >= 0.2: continue
        # 빽빽한 동네(30 m 안 12 동 넘게)는 그대로: 서울 무작위 50 에서 실제 집으로 보인 셋 중 둘이 16·26, 유령은 대부분 0–10 (2026-12-11)
        if b['dens'] >= 12: continue          # NGII 1:5,000 에 있으면 절대 빼지 않음 (메인 2026-12-11)
        if not str(b.get('pnu') or '').startswith('11'): continue   # 서울 밖(과천 등): NGII·기본도·항공이 없어 '없음'이 근거가 아님 (우면동 -8_4 에서 190 동이 이렇게 빠졌음)
        if b.get('roofCol') in (RC_GREEN, RC_RED, RC_BLUE, RC_GIWA): continue
        if utr is not None and len(utr.query(p.centroid.buffer(40))) - 1 >= 12 and not (ttr is not None and len(ttr.query(p.buffer(40)))): continue
        why = None
        if rtr is not None:
            on = shapely.union_all([R[int(n)] for n in rtr.query(p, predicate='intersects')]) if len(rtr.query(p, predicate='intersects')) else None
            if on is not None and p.intersection(on).area >= 0.5 * p.area: why = 'bareRoad'
        if why is None and ac is not None:
            if ac.check(b) is None: continue           # 항공이 그 자리를 덮지 않음 → 빈 땅인지 모름 (roof_evidence 는 이때 blank 로 답함)
            ev = roof_evidence(ac, b, sdir); sh = ac.shade(b)
            if ev['blank'] or (sh is not None and sh >= 0.45):
                # 항공 확인을 못 넘어 지붕 색을 안 잰 것도 여기서 잼: 파랑·초록·빨강 칠 지붕이면 남김 (표본의 실제 집 셋이 이것)
                chk = ac.check(b) if roof_colour is not None else None
                rc = roof_colour(chk['hsv'], chk['lab']) if chk is not None and chk.get('hsv') is not None else None
                if rc not in (RC_GREEN, RC_RED, RC_BLUE): why = 'bareGhost'
        if why:
            gone.add(id(b)); stats[why] = stats.get(why, 0) + 1; b['ghost'] = why
            if dropped is not None: dropped.append(b)
    return [b for b in keep if id(b) not in gone]

def _obb(p):
    r = p.minimum_rotated_rectangle; c = np.asarray(r.exterior.coords)[:4]
    e = [c[1] - c[0], c[2] - c[1]]; L = [float(np.hypot(*v)) for v in e]; k = int(np.argmax(L))
    return max(L), min(L), math.degrees(math.atan2(e[k][1], e[k][0])) % 180

def greenhouses(keep, stats, F):
    S = []
    for b in keep:
        if not is_bare(b, F['FP_VW'], F['H_A16'], F['H_FL'], F['H_OSM']) or b['p'].area < 40 or b.get('roofCol') in (RC_RED, RC_BLUE, RC_GIWA): continue
        L, W, a = _obb(b['p'])
        if 4 <= W <= 14 and L / W >= 2.5: S.append((b, a, W))
    if len(S) < 4: return
    tr = shapely.STRtree([b['p'].centroid for b, _, _ in S])
    for b, a, W in S:
        par = sum(1 for n in tr.query(b['p'].centroid.buffer(30)) if S[int(n)][0] is not b and min(abs(a - S[int(n)][1]), 180 - abs(a - S[int(n)][1])) < 10)
        if par >= 3:
            b['kind'] = 'greenhouse'; b['h'] = b['minH'] + (3.0 if W <= 9 else 4.5); b['fl'] = 1   # 단동 폭 5–9 m 동고 약 3 m, 넓으면 연동
            if b.get('in', True): stats['greenhouse'] = stats.get('greenhouse', 0) + 1
