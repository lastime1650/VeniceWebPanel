# 신속 서울 건물 2단계: 한 1 km 타일의 건물 목록 만들기 (브이월드 + OSM 짝 맞추기 → 바닥·높이·종류·출처 표시)
#  입력: data/seoul/rapid/vw/<tile>.ndjson, osm/<tile>.ndjson (extract-vw.mjs, extract-osm.mjs) — 둘레 3×3 타일을 같이 읽어 경계 건물도 같은 결정
#  출력은 tile.py 가 씀. 여기 merge_tile(key) → 건물 dict 목록 (바닥 무게중심이 이 타일 안인 것만)
#
#  짝 규칙 (겹친 넓이 비율 cO = 겹침/OSM 넓이, cV = 겹침/브이월드 넓이):
#   · 같은 건물: cO ≥ 0.5 이고 cV ≥ 0.5 → 브이월드 바닥(측량) + 대장 층수·높이, OSM 이름·높이 태그는 보탬
#   · OSM 하나가 브이월드 여럿을 덮음 (단지·복합 외곽선): 브이월드 동들로 나누고, 남는 OSM 부분(40 m² 넘게)은 OSM 조각으로
#   · 브이월드 하나가 OSM 여럿을 덮음: 브이월드 하나로 (OSM 은 버림, building:part 는 아래 따로)
#   · 겹침이 작음(cO < 0.2): 다른 건물 — OSM 만 있는 건물로 남김 (항공에서 확인)
#   · 그 사이(0.2~0.5): 브이월드를 쓰고 OSM 은 버림 (겹친 두 덩어리 금지)
#  브이월드 정리: 거의 같은 바닥 중복(IoU>0.85) 하나만, 지상층 0·지하층 있는 것(지하 구조물) 뺌, 다른 동 둘 이상을 품은 층수 없는 외곽선 뺌
#  높이 (m, 땅에서 지붕 난간까지 — 옥탑 제외):
#   A16 대장 높이 (층수와 맞을 때: 층당 2.2~8 m) > 층수 × 용도별 층 높이 + 난간 > OSM height / building:levels > 추정(종류·넓이, rough)
import os, json, math
import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon
from shapely.strtree import STRtree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
DATA = os.path.join(ROOT, 'data', 'seoul', 'rapid')
TILE = 1000

# 출처·추정 표시 (tile.py 의 flags 와 같음)
F_ROUGH = 1          # 이번 신속 단계 결과 (정밀 단계가 바꿀 것)
F_FP_VW = 2          # 바닥: 브이월드
F_FP_OSM = 4         # 바닥: OSM
F_H_A16 = 8          # 높이: 대장 높이
F_H_FL = 16          # 높이: 층수 × 층 높이
F_H_OSM = 32         # 높이: OSM 태그
F_H_GUESS = 64       # 높이: 추정 (inferred)
F_AIR_OK = 128       # 항공: 지붕 테두리 확인
F_AIR_MISS = 256     # 항공: 지붕을 못 찾음 (나무 가림·새 건물·없어진 건물 — 검토 대상)
F_ROOF_AIR = 512     # 지붕 종류·색: 항공에서 (inferred)
F_PART = 1024        # OSM building:part (덩어리 일부, minH 있음)
F_REMAIN = 2048      # OSM 외곽선에서 브이월드 동을 빼고 남은 부분
F_ADDED_AIR = 4096   # 자료(대장·OSM)에 없어 다른 원천에서 더함 — 어디서는 b['added'] (1 = 스마트서울맵 2D 기본도, 2 = 항공 지붕, 3 = NGII 1:5,000), bin small[6]
F_NEW = 8192         # 대장 사용승인이 항공사진보다 새것
F_REPLACED_REG = 16384  # OSM 외곽선이 그 밑 대장 동들(옛 건물)을 이김 (항공 경계로)

VW_KIND = {
    '공동주택': 'apartments', '단독주택': 'house', '제1종근린생활시설': 'retail', '제2종근린생활시설': 'retail', '근린생활시설': 'retail',
    '업무시설': 'office', '판매시설': 'commercial', '교육연구시설': 'school', '종교시설': 'church', '공장': 'industrial', '창고시설': 'warehouse',
    '숙박시설': 'hotel', '의료시설': 'hospital', '노유자시설': 'social', '문화및집회시설': 'civic', '운동시설': 'sports', '자동차관련시설': 'garage',
    '위험물저장및처리시설': 'industrial', '방송통신시설': 'office', '교정및군사시설': 'civic', '관광휴게시설': 'civic', '교육연구및복지시설': 'school',
    '분뇨.쓰레기처리시설': 'industrial', '자원순환관련시설': 'industrial', '묘지관련시설': 'civic', '장례시설': 'civic', '동.식물관련시설': 'industrial',
    '수련시설': 'civic', '발전시설': 'industrial', '야영장시설': 'civic',
}
FLOOR_H = {'apartments': 2.9, 'villa': 2.9, 'house': 3.0, 'retail': 3.5, 'office': 3.9, 'commercial': 4.5, 'school': 3.8, 'hospital': 4.0, 'hotel': 3.4,
           'industrial': 5.0, 'warehouse': 5.5, 'church': 4.5, 'civic': 4.2, 'sports': 5.0, 'social': 3.4, 'garage': 3.5}

import register
REGISTER = os.path.isdir(register.DIR)
BASE2D = False   # 기본도 더하기는 끔: NGII 1:5,000 이 시험 6 타일 기본도 추가분 47 중 46 을 덮음 (메인 2026-12-11). 받은 기본도는 유령 점검에만
NGII = os.path.isdir('C:/VeniceWeb/data/seoul/rapid/ngii')

def vw_kind(v):
    k = VW_KIND.get(v.get('use') or '')
    if k == 'apartments' and 0 < (v.get('fl') or 0) <= 5: return 'villa'
    return k

def floors_height(kind, fl):
    return fl * FLOOR_H.get(kind or '', 3.4) + (1.5 if kind == 'apartments' else 1.0)   # + 난간 (옥탑은 따로)

def num(s):
    try:
        v = float(str(s).replace(',', '.').replace('m', '').strip()); return v if math.isfinite(v) and v > 0 else None   # 0·음수는 없음으로 (경희대 levels=-2 → 높이 -5.9 m 였음)
    except Exception: return None

def poly_of(rings):
    sh = np.asarray(rings[0], float).reshape(-1, 2)
    holes = [np.asarray(r, float).reshape(-1, 2) for r in rings[1:] if len(r) >= 6]
    try:
        p = Polygon(sh, holes)
        if not p.is_valid: p = shapely.make_valid(p)
    except Exception: return None
    if isinstance(p, Polygon): return p if p.area > 0 else None
    polys = [g for g in getattr(p, 'geoms', []) if isinstance(g, Polygon) and g.area > 0]
    if not polys: return None
    return max(polys, key=lambda g: g.area)

def read_nd(f):
    if not os.path.exists(f): return []
    with open(f, encoding='utf8') as fh: return [json.loads(l) for l in fh if l.strip()]

def neighbourhood(key):
    i, j = map(int, key.split('_'))
    return [f'{i + a}_{j + b}' for a in (-1, 0, 1) for b in (-1, 0, 1)]

def in_tile(key, x, z):
    i, j = map(int, key.split('_'))
    return i * TILE <= x < (i + 1) * TILE and j * TILE <= z < (j + 1) * TILE

def guess_height(kind, area):
    if kind in ('house',): return 6.0
    if kind == 'villa': return 11.0
    if kind == 'apartments': return 40.0 if area > 400 else 12.0
    if kind in ('industrial', 'warehouse', 'garage'): return 7.0
    # 비닐하우스: 단동 동고 약 3 m, 연동(넓은 덩어리) 4–5 m — 10 m 기본값으로 서던 것 (세곡 -6_4 OSM greenhouse, 거리뷰 대조 2026-12-11)
    if kind == 'greenhouse': return 3.0 if area < 600 else 4.5
    if kind in ('shed', 'hut', 'roof', 'carport'): return 3.0
    if area < 40: return 3.0
    if area < 150: return 7.0
    return 10.0

_WATER = {}
def water_of(key):
    """그 타일에 걸친 OSM 물 면 (extract-water.mjs) → shapely 한 덩어리 또는 None. 관계는 멤버 선을 polygonize (빠진 멤버가 있어도 닫힌 면은 씀)"""
    if key in _WATER: return _WATER[key]
    from shapely.ops import polygonize, unary_union
    from shapely.geometry import LineString
    outer, holes = [], []
    for w in read_nd(os.path.join(DATA, 'water', f'{key}.ndjson')):
        if w.get('lines'):
            ol = [LineString(np.asarray(r, float).reshape(-1, 2)) for r in w['outer'] if len(r) >= 4]
            il = [LineString(np.asarray(r, float).reshape(-1, 2)) for r in w.get('inner', []) if len(r) >= 4]
            if ol: outer += list(polygonize(unary_union(ol)))
            if il: holes += list(polygonize(unary_union(il)))
        else:   # 닫힌 고리: 강 고리는 길고 스스로 꼬일 수 있어 make_valid 조각을 모두 씀 (poly_of 는 가장 큰 조각만)
            def allp(r):
                try: return shapely.make_valid(Polygon(np.asarray(r, float).reshape(-1, 2)))
                except Exception: return None
            outer += [g for g in (allp(r) for r in w['outer']) if g is not None and not g.is_empty]
            holes += [g for g in (allp(r) for r in w.get('inner', [])) if g is not None and not g.is_empty]
    u = shapely.union_all(outer) if outer else None
    if u is not None and holes: u = u.difference(shapely.union_all(holes))
    if u is not None and u.is_empty: u = None
    if u is not None: shapely.prepare(u)
    _WATER[key] = u
    return u

def merge_tile(key, near=None):
    """near: 이미 읽은 둘레 자료 (여러 타일을 이어서 돌릴 때 다시 읽지 않게) — {'vw': [...], 'osm': [...]}"""
    keys = neighbourhood(key)
    vw = near['vw'] if near else [o for k in keys for o in read_nd(os.path.join(DATA, 'vw', f'{k}.ndjson'))]
    osm = near['osm'] if near else [o for k in keys for o in read_nd(os.path.join(DATA, 'osm', f'{k}.ndjson'))]
    stats = {'vw': 0, 'osm': 0, 'vwDup': 0, 'vwUnder': 0, 'vwSite': 0, 'pairs': 0, 'osmSplit': 0, 'osmRemain': 0, 'vwMulti': 0, 'osmOnly': 0, 'osmDropped': 0, 'parts': 0}
    rawV = []
    # ── 브이월드 (+ 건축물대장 표제부로 빈 층수·높이 채우기, register.py)
    if REGISTER:
        def _ar(v):
            p = poly_of(v['r']); return p.area if p is not None else 0
        register.enrich(vw, _ar, stats)
    V = []
    for v in vw:
        p = poly_of(v['r'])
        if p is None or p.area < 5: continue
        # 대장과 연결 안 된 바닥 (층수·용도·사용승인일 없음): 수치지도의 옛 바닥이 남은 것이 섞임 (2026-12-11 양재 조사: 2013년 86 m 타워 자리에 옛 필지 건물 바닥 13개)
        linked = bool(v.get('use') or (v.get('fl') or 0) > 0 or v.get('ymd'))
        V.append({'v': v, 'p': p, 'a': p.area, 'linked': linked})
    if V:
        tree = STRtree([o['p'] for o in V])
        drop = set()
        # 거의 같은 바닥 중복
        A, B = tree.query([o['p'] for o in V], predicate='intersects')
        for a, b in zip(A, B):
            if a >= b or a in drop or b in drop: continue
            pa, pb = V[a]['p'], V[b]['p']
            inter = pa.intersection(pb).area
            if inter <= 0: continue
            iou = inter / (pa.area + pb.area - inter)
            if iou > 0.85:
                sc = lambda o: ((o['v'].get('h') or 0) > 0) * 4 + ((o['v'].get('fl') or 0) > 0) * 2 + (o['v'].get('gfa') or 0) / 1e9
                loser = b if sc(V[a]) >= sc(V[b]) else a
                drop.add(loser); stats['vwDup'] += 1
        # 지하 구조물 / 다른 동을 품은 층수 없는 외곽선
        contains, cArea = {}, {}
        for a, b in zip(A, B):
            if a == b: continue
            pa, pb = V[a]['p'], V[b]['p']
            if pb.area < pa.area and pa.intersection(pb).area > 0.8 * pb.area:
                contains[a] = contains.get(a, 0) + 1
                if pb.area >= 100: cArea[a] = cArea.get(a, 0) + pb.area
        for n, o in enumerate(V):
            v = o['v']
            if n in drop: continue
            if (v.get('fl') or 0) == 0 and (v.get('ug') or 0) > 0: drop.add(n); stats['vwUnder'] += 1
            elif (v.get('fl') or 0) == 0 and contains.get(n, 0) >= 2: drop.add(n); stats['vwSite'] += 1
            # 층수 있어도 단지 윤곽을 한 동으로 그린 것 (구로 -23_0 센트레빌 레우스 201동 54,799 m² 39 m 가 도로·철길까지 덮음):
            #  1만 m² 넘고, 그 안에 100 m² 넘는 다른 동이 3개 이상·합쳐 15% 이상 들어 있으면 뺌
            elif o['a'] >= 10000 and contains.get(n, 0) >= 3 and cArea.get(n, 0) >= 0.15 * o['a']: drop.add(n); stats['vwComplex'] = stats.get('vwComplex', 0) + 1
        rawV = [o['p'] for o in V]
        V = [o for n, o in enumerate(V) if n not in drop]
    stats['vw'] = len(V)
    # ── OSM
    O, P = [], []
    for o in osm:
        p = poly_of(o['r'])
        if p is None or p.area < 4: continue
        t = o.get('t', {})
        if t.get('building') in ('roof', 'carport', 'construction', 'ruins', 'no') and not o.get('part'): continue
        (P if o.get('part') else O).append({'o': o, 'p': p, 'a': p.area, 't': t})
    # 같은 자리에 겹쳐 그린 OSM 외곽선 둘 (강동 1_-7·2_-7 w1136345491/492: 5,918·5,924 m², 타일 경계 양쪽에 하나씩 섰음) → 태그 많은 쪽, 같으면 번호 작은 쪽만
    if len(O) > 1:
        otree = STRtree([oo['p'] for oo in O]); gone = set()
        def rank(oo): return (-len(oo['t']), int(''.join(ch for ch in str(oo['o']['id']) if ch.isdigit()) or 0))
        for k, oo in enumerate(O):
            if k in gone: continue
            for n in otree.query(oo['p'], predicate='intersects'):
                n = int(n)
                if n == k or n in gone: continue
                q = O[n]; inter = oo['p'].intersection(q['p']).area
                if inter >= 0.8 * oo['p'].union(q['p']).area:
                    lose = n if rank(oo) <= rank(q) else k
                    gone.add(lose)
                    if lose == k: break
        if gone: stats['osmDup'] = len(gone); O = [oo for k, oo in enumerate(O) if k not in gone]
    stats['osm'] = len(O)
    # 덩어리(building:part, 높이 있음)가 절반 넘게 덮은 OSM 외곽선은 그리지 않음 (OSM 3D 관례: 외곽선 높이는 전체 최고 — 롯데월드타워 555 m 가 통째 상자로 섰음, 송파 -2_-2).
    #  그 외곽선과 짝이 된 대장 동도 덩어리가 대신함. 20% 만 덮여도 (롯데 r8824257 은 꼭대기 심 520 m² 만 외곽선)
    hP = [pp for pp in P if num(pp['t'].get('height')) or num(pp['t'].get('building:height')) or num(pp['t'].get('building:levels'))]
    if hP:
        ptree = STRtree([pp['p'] for pp in hP])
        for oo in O:
            near = [hP[k]['p'] for k in ptree.query(oo['p'], predicate='intersects')]
            if near:
                oo['partsU'] = shapely.union_all(near)
                if oo['p'].intersection(oo['partsU']).area >= 0.2 * oo['a']: oo['hasParts'] = True
        pid = {oo['o']['id'] for oo in O if oo.get('hasParts')}   # 바깥 고리 여럿인 관계(롯데 r8824257: 30 조각)는 조각 하나만 덮여도 전체
        for oo in O:
            if oo['o']['id'] in pid: oo['hasParts'] = True
    out = []
    vtree = STRtree([o['p'] for o in V]) if V else None
    vUsedBy = {}   # 브이월드 번호 → 짝 OSM
    osmKeep = []
    vWeak = set()   # OSM 건물 밑에 깔린 미연결 바닥 (OSM 이 이김)
    # 겨루기: OSM 외곽선 하나 ↔ 그 밑 대장 동들 — 항공 경계에 더 잘 맞는 쪽을 tile.py 가 고름 (옛 필지 건물이 대장에 남은 새 타워 자리 등)
    rivals = []     # (gid, OSM, [브이월드 번호])
    vGroups = {}    # 브이월드 번호 → [gid]
    # 대장 한 바닥이 탑 여럿·기단을 묶어 탑 높이로 선 것 (양천 하이페리온 9,821 m² 250 m + OSM 탑 A·B·C, 구로 신도림 푸르지오·디큐브):
    #  높이 태그 있는 OSM 탑(30 m+)이 대장 바닥 안에 80% 넘게 들고, 탑들 합이 바닥의 70% 이하, 대장 높이가 탑 최고의 0.8 배 이상이면
    #  → 탑은 OSM 으로 세우고, 대장 바닥은 탑을 뺀 나머지를 기단(추정 12 m, 대장 미연결 취급: 항공에 없으면 빠짐)으로
    podV = {}
    if vtree is not None:
        for oo in O:
            if oo.get('hasParts'): continue
            t = oo['t']; oh = num(t.get('height')) or num(t.get('building:height')); ol = num(t.get('building:levels'))
            th = oh or (ol * 3.1 + 0.6 if ol else 0)
            if th < 30: continue
            for n in vtree.query(oo['p'], predicate='intersects'):
                n = int(n)
                if V[n]['a'] >= 1.4 * oo['a'] and oo['p'].intersection(V[n]['p']).area >= 0.8 * oo['a']:
                    oo['_th'] = th; podV.setdefault(n, []).append(oo)
        for n in list(podV):
            T = podV[n]; v = V[n]['v']
            h16, fl = v.get('h') or 0, int(v.get('fl') or 0)
            vh = h16 if h16 and (fl == 0 or 2.2 <= h16 / max(fl, 1) <= 8) else (fl * 3.3 if fl else 0)
            if sum(o['a'] for o in T) > 0.7 * V[n]['a'] or vh < 0.8 * max(o['_th'] for o in T): del podV[n]
    podO = {id(oo) for T in podV.values() for oo in T}
    for k, oo in enumerate(O):
        if id(oo) in podO:
            osmKeep.append(oo); stats['podiumTower'] = stats.get('podiumTower', 0) + 1; continue
        cand = []
        if vtree is not None:
            for n in vtree.query(oo['p'], predicate='intersects'):
                inter = oo['p'].intersection(V[n]['p']).area
                if inter > 0: cand.append((n, inter / oo['a'], inter / V[n]['a']))
        # 미연결 바닥이 OSM 안에 (40% 넘게) 들어 있고, 연결된 짝이 없으면 OSM 하나로 — 미연결 바닥은 버림
        weak = [c for c in cand if not V[c[0]]['linked'] and c[2] >= 0.4]
        linked = [c for c in cand if V[c[0]]['linked']]
        if weak and not any(c[1] >= 0.5 and c[2] >= 0.5 for c in linked) and sum(c[1] for c in linked if c[2] >= 0.6) < 0.35:
            for c in weak: vWeak.add(c[0])
            cand = [c for c in cand if V[c[0]]['linked']]
            if max([c[1] for c in cand], default=0) < 0.2:
                osmKeep.append(oo); stats['osmOverWeak'] = stats.get('osmOverWeak', 0) + 1
                continue
        same = [c for c in cand if c[1] >= 0.5 and c[2] >= 0.5]
        inside = [c for c in cand if c[2] >= 0.6 and V[c[0]]['linked']]   # 이 OSM 안에 든 (대장 연결) 브이월드 동
        if same:
            n = max(same, key=lambda c: c[1] + c[2])[0]
            vUsedBy.setdefault(n, []).append(oo); stats['pairs'] += 1
            # 같은 OSM 안의 다른 동들도 이 OSM 으로 덮인 것 (단지 외곽선)
            for c in inside:
                if c[0] != n: vUsedBy.setdefault(c[0], [])
            continue
        if inside and sum(c[1] for c in inside) >= 0.35:
            stats['osmSplit'] += 1
            gid = len(rivals); rivals.append((gid, oo, [c[0] for c in cand if c[2] >= 0.3]))
            for c in cand:
                if c[2] >= 0.3: vGroups.setdefault(c[0], []).append(gid)
            for c in inside: vUsedBy.setdefault(c[0], []).append(oo)
            rest = oo['p'].difference(shapely.union_all([V[c[0]]['p'] for c in inside]))
            for g in (rest.geoms if hasattr(rest, 'geoms') else [rest]):
                if isinstance(g, Polygon) and g.area >= 40 and g.area / max(1e-6, g.minimum_rotated_rectangle.area) > 0.35:
                    g2 = g.buffer(-0.3).buffer(0.3)
                    if isinstance(g2, Polygon) and g2.area >= 40:
                        osmKeep.append({**oo, 'p': g2, 'a': g2.area, 'remain': True, 'group': gid}); stats['osmRemain'] += 1
            continue
        mx = max([c[1] for c in cand], default=0)
        if mx < 0.2:
            osmKeep.append(oo); stats['osmOnly'] += 1
        else:
            gid = len(rivals); rivals.append((gid, oo, [c[0] for c in cand if c[1] >= 0.2 or c[2] >= 0.3]))
            for c in cand:
                if c[1] >= 0.2: vUsedBy.setdefault(c[0], []).append(oo)
                if c[1] >= 0.2 or c[2] >= 0.3: vGroups.setdefault(c[0], []).append(gid)
            stats['osmDropped'] += 1
    # ── 건물 만들기
    def emit(p, rec):
        c = p.centroid
        rec['in'] = in_tile(key, c.x, c.y)
        # 타일 밖 건물은 겨루기에 든 것만 (점수 매기기용 — 내보내지는 않음)
        if not rec['in'] and rec.get('groups') is None and rec.get('group') is None and rec.get('rival') is None: return
        rec['p'] = p; rec['cx'] = c.x; rec['cz'] = c.y
        out.append(rec)
    for n, o in enumerate(V):
        if n in vWeak: continue
        v = o['v']; osms = vUsedBy.get(n, [])
        if n in podV:
            rem = o['p'].difference(shapely.union_all([x['p'] for x in podV[n]]).buffer(0.3))
            ymd = v.get('ymd') or ''
            for g in (rem.geoms if hasattr(rem, 'geoms') else [rem]):
                g = g.buffer(-0.3).buffer(0.3) if isinstance(g, Polygon) else None
                if isinstance(g, Polygon) and g.area >= 40:
                    emit(g, {'h': 12.0, 'minH': 0.0, 'kind': vw_kind(v) or 'yes', 'fl': 0, 'name': None, 'year': int(ymd[:4]) if ymd[:4].isdigit() else 0, 'use': v.get('use'), 'st': v.get('st'),
                             'flags': F_ROUGH | F_FP_VW | F_REMAIN | F_H_GUESS, 'src': f"{v.get('id')}~pod", 'osm': [], 'roofTag': None, 'matTag': None, 'bTag': None, 'colTag': None,
                             'linked': (vw_kind(v) or 'yes') not in ('apartments', 'residential'), 'groups': None})   # 아파트 단지는 탑 사이가 맨땅일 수 있어 항공이 정함, 주상복합·업무는 기단으로 남김
            stats['vwPodium'] = stats.get('vwPodium', 0) + 1
            continue
        if any(x.get('hasParts') for x in osms): stats['vwUnderParts'] = stats.get('vwUnderParts', 0) + 1; continue
        kind = vw_kind(v)
        ot = osms[0]['t'] if len(osms) == 1 else {}
        if not kind:
            b = ot.get('building')
            kind = b if b and b not in ('yes', 'building') else None
        fl = int(v.get('fl') or 0); h16 = v.get('h') or 0
        flags = F_ROUGH | F_FP_VW
        h = None
        if h16 and 2 <= h16 <= 600 and (fl == 0 or 2.2 <= h16 / fl <= 8): h = h16; flags |= F_H_A16
        elif fl > 0: h = floors_height(kind, fl); flags |= F_H_FL
        else:
            oh = num(ot.get('height')) or num(ot.get('building:height'))
            ol = num(ot.get('building:levels'))
            if oh: h = oh; flags |= F_H_OSM
            elif ol: h = ol * 3.1 + 0.6; flags |= F_H_OSM
            else: h = guess_height(kind, o['a']); flags |= F_H_GUESS
        name = v.get('nm') or ot.get('name')
        if v.get('nm') and v.get('dong') and v['dong'] not in v['nm']: name = f"{v['nm']} {v['dong']}"
        ymd = v.get('ymd') or ''
        year = int(ymd[:4]) if ymd[:4].isdigit() else 0
        emit(o['p'], {'h': h, 'minH': 0.0, 'kind': kind or 'yes', 'fl': fl, 'name': name, 'year': year, 'use': v.get('use'), 'st': v.get('st'), 'pnu': v.get('pnu'), 'reg': v.get('reg'),
                      'flags': flags, 'src': v.get('id'), 'osm': [x['o']['id'] for x in osms][:4], 'roofTag': ot.get('roof:shape'), 'matTag': ot.get('roof:material'), 'bTag': ot.get('building'), 'colTag': ot.get('building:colour'),
                      'linked': o['linked'], 'groups': vGroups.get(n)})
    # 겨루는 OSM 외곽선 전체 (tile.py 가 이기면 남기고 대장 동들을 뺌)
    for gid, oo, vs in rivals:
        osmKeep.append({**oo, 'rival': gid})
    for oo in osmKeep:
        if oo.get('hasParts'): continue
        t = oo['t']
        oh = num(t.get('height')) or num(t.get('building:height')); ol = num(t.get('building:levels'))
        b = t.get('building'); kind = b if b and b not in ('yes', 'building') else 'yes'
        flags = F_ROUGH | F_FP_OSM | (F_REMAIN if oo.get('remain') else 0)
        if oh: h = oh; flags |= F_H_OSM
        elif ol: h = ol * 3.1 + 0.6; flags |= F_H_OSM
        else: h = guess_height(kind, oo['a']); flags |= F_H_GUESS
        minH = num(t.get('min_height')) or ((num(t.get('building:min_level')) or 0) * 3.1)
        sd = str(t.get('start_date') or '')[:4]
        emit(oo['p'], {'h': h, 'minH': minH or 0.0, 'kind': kind, 'fl': int(ol or 0), 'name': t.get('name'), 'year': int(sd) if sd.isdigit() else 0, 'use': None, 'st': None,
                       'flags': flags, 'src': oo['o']['id'], 'osm': [oo['o']['id']], 'roofTag': t.get('roof:shape'), 'matTag': t.get('roof:material'), 'bTag': t.get('building'), 'colTag': t.get('building:colour'), 'linked': False,
                       'group': oo.get('group'), 'rival': oo.get('rival')})
    # 덩어리가 다 덮지 못한 외곽선의 나머지 = 저층부 (영등포 타임스퀘어: 덩어리는 두 탑뿐이라 저층부가 통째로 사라졌음) → 추정 높이로
    for oo in O:
        if not oo.get('hasParts'): continue
        rem = oo['p'].difference(oo['partsU'].buffer(0.3)) if oo.get('partsU') is not None else oo['p']
        if rem.is_empty or rem.area < max(100.0, 0.15 * oo['a']): continue
        t = oo['t']; b = t.get('building'); kind = b if b and b not in ('yes', 'building') else 'yes'
        for k, q in enumerate(list(rem.geoms) if hasattr(rem, 'geoms') else [rem]):
            if q.geom_type != 'Polygon' or q.area < 40: continue
            stats['podium'] = stats.get('podium', 0) + 1
            emit(q, {'h': guess_height(kind, q.area), 'minH': 0.0, 'kind': kind, 'fl': 0, 'name': t.get('name'), 'year': 0, 'use': None, 'st': None,
                     'flags': F_ROUGH | F_FP_OSM | F_REMAIN | F_H_GUESS, 'src': f"{oo['o']['id']}~p{k}", 'osm': [oo['o']['id']], 'roofTag': None, 'matTag': None, 'bTag': b, 'colTag': None, 'linked': False})
    # building:part (높이 있는 것만: 탑·저층부 덩어리) — 겹친 건물 위에 덧붙임 (그 건물보다 높은 부분만 의미)
    for pp in P:
        t = pp['t']
        oh = num(t.get('height')) or num(t.get('building:height')); ol = num(t.get('building:levels'))
        if not oh and not ol: continue
        h = oh or (ol * 3.1 + 0.6)
        rh = num(t.get('roof:height'))
        if rh and t.get('roof:shape') not in (None, 'flat') and rh < h: h -= 0.5 * rh   # 경사 지붕 덩어리: 상자 하나로는 지붕 높이의 가운데까지 (롯데 유리 지붕 조각 554.5 m / 지붕 354.5 m → 377 m)
        minH = num(t.get('min_height')) or ((num(t.get('building:min_level')) or 0) * 3.1)
        stats['parts'] += 1
        emit(pp['p'], {'h': h, 'minH': minH or 0.0, 'kind': 'part', 'fl': int(ol or 0), 'name': t.get('name'), 'year': 0, 'use': None, 'st': None,
                       'flags': F_ROUGH | F_FP_OSM | F_PART | F_H_OSM, 'src': pp['o']['id'], 'osm': [pp['o']['id']], 'roofTag': t.get('roof:shape'), 'matTag': t.get('roof:material'), 'bTag': t.get('building'), 'colTag': t.get('building:colour')})
    # ── 스마트서울맵 2D 기본도 건물 (base2d.py --extract, 서울시 수치지도 그림): 대장·OSM 어느 바닥(뺀 것 포함)과도 20% 넘게 겹치지 않는 25 m² 넘는 동만.
    #    tile.py 가 항공으로 확인된 것만 남김 (기본도가 철거 전 그림일 수 있음). 높이는 heights.py 'air-prior' (메인 2026-12-11)
    B2 = read_nd(os.path.join(DATA, 'base2d', f'{key}.ndjson')) if BASE2D else []
    if B2:
        allP = rawV + [o['p'] for o in O] + [o['p'] for o in P]
        tr = STRtree(allP) if allP else None
        for n, q in enumerate(B2):
            p = poly_of(q['r'])
            if p is None or p.area < 25: continue
            cov = 0.0
            if tr is not None:
                for j in tr.query(p, predicate='intersects'): cov += p.intersection(allP[int(j)]).area
            if cov >= 0.05 * p.area: continue          # 자료 바닥에 걸친 조각은 그 건물의 일부(덧붙은 동·옥탑)인 일이 많음 (시험 6 타일)
            mrr = p.minimum_rotated_rectangle
            ex = mrr.exterior.coords; sides = sorted(math.dist(ex[k], ex[k + 1]) for k in range(2))
            if sides[0] < 3.0 or p.area < 0.5 * mrr.area: continue   # 짧은 변 3 m 미만(차·컨테이너·선형 지물), 꺾인 띠
            import base2d
            op = base2d.ortho_poly(p)
            if op < 0.6 or (p.area < 80 and op < 0.75): continue   # 작은 조각은 더 반듯해야 (시험 6 타일 48 동 중 유령 3: 바위 둔덕·틈 조각·옥상 원형 구조물, 모두 80 m² 미만·비뚤)   # 직교성 0.6 미만 (부지 면·굽은 선형 지물, 메인 2026-12-11) — 기본도 건물 90% 가 넘음, 분홍 체육 부지색은 0.7 (base2d.shape_ok)
            stats['base2d'] = stats.get('base2d', 0) + 1
            emit(p, {'h': guess_height('yes', p.area), 'minH': 0.0, 'kind': 'yes', 'fl': 0, 'name': None, 'year': 0, 'use': None, 'st': None,
                     'flags': F_ROUGH | F_ADDED_AIR | F_H_GUESS, 'src': f'b2d:{key}:{n}', 'osm': [], 'roofTag': None, 'matTag': None, 'bTag': None, 'colTag': None,
                     'linked': False, 'b2d': True, 'added': 1})
    # ── 국토지리정보원 1:5,000 연속수치지도 건물 (ngii.py, 사용자가 받음 2026-12-11): 층수(NMLY)·종류 채우기 + 우리에게 없는 동 더하기 (small[6]=3)
    if NGII:
        import ngii
        Fd = {'ROUGH': F_ROUGH, 'ADDED_AIR': F_ADDED_AIR, 'H_GUESS': F_H_GUESS, 'H_FL': F_H_FL}
        ngii.additions(key, rawV + [o['p'] for o in O] + [o['p'] for o in P], stats, emit, floors_height, guess_height, Fd)
        ngii.enrich(out, key, stats, floors_height, guess_height, F_H_GUESS, F_H_FL, F_PART)
    return out, stats

if __name__ == '__main__':
    import sys, time
    t0 = time.time()
    out, st = merge_tile(sys.argv[1])
    print(len(out), st, f'{time.time() - t0:.1f}s')
