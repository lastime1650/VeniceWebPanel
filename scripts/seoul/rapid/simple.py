# 자료로만 판정하는 신속 건물 (사용자 '단순화해', 메인 2026-12-11)
#  원천: GIS건물통합정보 12월판 (data/seoul/rapid/vw, extract-vw.mjs) + NGII 1:5,000 N3A_B0010000 (data/seoul/rapid/ngii, ngii.py)
#        + 건축물대장 표제부 (refs/rapid/register, 이미 받은 것 — register.py)
#  있음 판정 (사진 안 씀):
#    · GIS 와 NGII 둘 다 → 유지 (small[5] = 1)
#    · GIS 만, 대장 속성(사용승인일 또는 층수) 있음 → 유지 (2)
#    · NGII 만 (주택·다세대·아파트·일반·온실) → 유지, F_ADDED_AIR + small[6] = 3 (3)
#    · GIS 만, 속성 없음 → 유령 후보 (4) — GHOST_DROP 이 참일 때만 뺌 (무작위 50 항공 판정으로 정함)
#    · 서울 밖 (NGII 없음) → 유지 (5)
#    · GIS 만 + 승인 2024 전 + NGII 건물에 20 % 넘게 덮임 → NGII 가 이김 (뺌)
#  짝짓기: A21(참조체계연계키) = NGII UFID 가 먼저, 아니면 겹친 넓이 ≥ 작은 쪽의 50 %
#    (12월판 A21 은 옛 판 UFID 라 2024 NGII 와 0.1 % 만 같음 → 거의 모두 넓이로 짝지음)
#  바닥: 짝지은 자리는 NGII 도형 + GIS 속성, GIS 만 남은 자리는 GIS 도형. 2024 뒤 승인 GIS 동은 GIS 도형이 이김
#  높이 우선순위 (small[7] 출처): 대장 API 높이 2 > GIS A16 3 > 층수 × 구 층고 (대장·GIS A26 4, NGII NMLY 1) > 온실 표준 6 > 용도 기본값 5
#    GIS 층수와 NGII 층수가 2 층 넘게 다르고 GIS 승인이 2024 전이면 GIS 가 옛 건물에 붙은 것으로 보고 NGII 층수를 씀 (도곡동 957 꼴)
#  지붕 색·꼴만 항공에서 (모양새일 뿐 있음 판정은 안 함) — 건물 id 별로 data/seoul/rapid/roofcache 에 저장해 다시 돌릴 때 재사용
#  옛 판정 단계 (기본도 래스터, 맨 바닥 색 규칙, 비닐하우스 모양, 마을 예외, 재건축·철거지·겹침 빼기, OSM 겨루기)는 tile.py 에 남겨 두고 안 씀
import os, sys, json, math, time, collections
import numpy as np
import shapely
sys.path.insert(0, os.path.dirname(__file__))
import merge, register, ngii, tile
from merge import (read_nd, poly_of, vw_kind, guess_height, F_ROUGH, F_FP_VW, F_H_A16, F_H_FL, F_H_GUESS, F_ADDED_AIR, F_AIR_OK, F_AIR_MISS, F_ROOF_AIR, F_NEW)

DATA = merge.DATA
OUT = os.path.join(DATA, 'out')
STATS = os.path.join(DATA, 'stats')
ROOFC = os.path.join(DATA, 'roofcache')
FLOORH = json.load(open(os.path.join(DATA, 'floorh.json')))
GHOST_DROP = False
GHOST_ROAD_DROP = False   # 찻길 위 유령 후보 빼기: 서울 무작위 50 에서 실제 집 3 + 모호 5 → 5 % 넘어 끔 (2026-12-11)
NGII_YEAR = 2024
KEEP_NGII = {'BDK001': 'house', 'BDK002': 'villa', 'BDK003': 'apartments', 'BDK004': None, 'BDK006': 'greenhouse'}
EX_BOTH, EX_GIS, EX_NGII, EX_GHOST, EX_OUT = 1, 2, 3, 4, 5
DBG = None   # 점검용: 리스트를 넣으면 재건축 확정 동의 근거를 모음
HS_NGII, HS_REG, HS_A16, HS_FL, HS_USE, HS_GH, HS_REBUILT = 1, 2, 3, 4, 5, 6, 7   # 7 = GIS 옛 속성 의심 → 대장 캐시(없으면 NGII 층수)

def year_of(s):
    try: y = int(str(s or '')[:4]); return y if 1800 < y < 2100 else 0
    except Exception: return 0

def storey(sgg):
    return FLOORH.get(str(sgg or '')[:5], FLOORH['_all'])

def ok_a16(h, fl):
    return 2 <= h <= 600 and (not fl or 1.8 <= h / fl <= 10)

def reg_for(pnu, area):
    """같은 필지 대장 표제부 중 건축면적이 이 바닥과 가장 가까운 동 (비 0.67–1.5) → (높이 또는 None, 지상층수)"""
    if not pnu or not str(pnu).startswith('11'): return None
    best = None
    for r in register._load(str(pnu)[:10]).get(str(pnu), []):
        fl = int(r.get('grndFlrCnt') or 0); ra = register._area(r)
        if fl <= 0 or ra <= 0: continue
        q = abs(math.log(ra / area))
        if q < math.log(1.5) and (best is None or q < best[0]): best = (q, r)
    if best is None: return None
    r = best[1]
    return (float(r['heit']) if register._ok_h(r) else None, int(r.get('grndFlrCnt') or 0), year_of(register._ymd(r.get('useAprDay'))))

def load3(folder, key):
    out = []
    for k in merge.neighbourhood(key):
        for r in read_nd(os.path.join(DATA, folder, f'{k}.ndjson')): r['_tile'] = k; out.append(r)
    return out

def run_tile(key, level=13, use_air=True, write=True, out_dir=OUT, dropped=None):
    t0 = time.time()
    st = collections.Counter()
    V = load3('vw', key)
    seoulV = [v for v in V if str(v.get('pnu', '')).startswith('11')]
    register.enrich(seoulV, lambda v: v.get('ba') or (poly_of(v['r']).area if poly_of(v['r']) is not None else 0), st)
    N = load3('ngii', key)
    for v in V: v['p'] = poly_of(v['r'])
    V = [v for v in V if v['p'] is not None and v['p'].area >= 1.0]
    for n in N: n['p'] = poly_of(n['r'])
    N = [n for n in N if n['p'] is not None and n['p'].area >= 1.0]
    have_ngii = bool(N)
    # 짝짓기: NGII 건물(주택·다세대·아파트·일반·온실) 마다 가장 많이 겹친 GIS 동 — 겹친 넓이가 어느 한쪽의 50 % 이상이면 짝
    #  (A21 = UFID 가 같으면 먼저. 12월판 A21 은 옛 판 UFID 라 2024 NGII 와 0.1 % 만 같음)
    #  짝지은 자리의 바닥은 NGII (2024 측량: 옛 GIS 외곽선 하나가 여러 집을 덮거나, NGII 쌍둥이 부분이 겹쳐 서던 것 — 아현·개포·마곡 시험, 항공 맞춤은 둘이 같음)
    NB = [n for n in N if n['k'] in KEEP_NGII]
    for n in N: n['_v'] = None
    for v in V: v['_ns'] = []
    gtr = shapely.STRtree([v['p'] for v in V]) if V else None
    vid = {v.get('u'): v for v in V if v.get('u')}
    for n in NB:
        v = vid.get(n['id'])
        if v is not None: n['_v'] = v; v['_ns'].append(n); st['match_key'] += 1 if n['_tile'] == key else 0; continue
        if gtr is None: continue
        best = None
        for k in gtr.query(n['p'], predicate='intersects'):
            v = V[int(k)]; ia = v['p'].intersection(n['p']).area
            if ia >= 0.5 * min(v['p'].area, n['p'].area) and (best is None or ia > best[0]): best = (ia, v)
        if best: n['_v'] = best[1]; best[1]['_ns'].append(n); st['match_area'] += 1 if n['_tile'] == key else 0
    ntr = shapely.STRtree([n['p'] for n in NB]) if NB else None
    NM = [n for n in N if n['k'] in ('BDK005', 'BDK008')]          # 벽 없는 지붕 구조물·소형 구조물: 바닥으로는 안 쓰지만 GIS 동이 있다는 근거
    mtr = shapely.STRtree([n['p'] for n in NM]) if NM else None
    NC = [n for n in N if n['k'] == 'BDK007']                       # 공사 중: 옛 GIS 동이 그 위면 헐린 것
    ctr = shapely.STRtree([n['p'] for n in NC]) if NC else None
    recs = []
    i, j = map(int, key.split('_'))
    mine = lambda b: b['_tile'] == key
    def gis_newer(v): return year_of(v.get('ymd')) >= NGII_YEAR
    def heights(kind, area, fl_g, fl_n, a16, reg, y, sgg, own, stale=None):
        """→ (h, 출처, 높이 표시, 쓸 층수). own = GIS 대장 높이를 이 바닥에 써도 되나 (GIS 동이 이 NGII 하나에만 해당)"""
        if stale is None: stale = fl_g > 0 and fl_n > 0 and abs(fl_g - fl_n) >= 2 and y < NGII_YEAR
        if stale: st['staleGis'] += 1
        if own and reg and not stale: return a16, HS_REG, F_H_A16, fl_g
        if own and a16 > 0 and not stale and ok_a16(a16, fl_g): return a16, HS_A16, F_H_A16, fl_g
        if kind == 'greenhouse' and max(fl_g, fl_n) <= 1: return guess_height(kind, area), HS_GH, F_H_GUESS, 1   # 온실: 단동 3 m · 연동 4.5 m (층수 × 층고보다 먼저)
        if stale or (fl_n > 0 and not own): return fl_n * storey(sgg), HS_NGII, F_H_FL, fl_n
        if fl_g > 0: return fl_g * storey(sgg), HS_FL, F_H_FL, fl_g
        if fl_n > 0: return fl_n * storey(sgg), HS_NGII, F_H_FL, fl_n
        if kind == 'greenhouse': return guess_height(kind, area), HS_GH, F_H_GUESS, 0
        return guess_height(kind, area), HS_USE, F_H_GUESS, 0
    # NGII 바닥 (짝 있음 = 둘 다, 없음 = NGII 만)
    for n in NB:
        if not mine(n): continue
        v = n['_v']
        if v is not None and gis_newer(v): st['ngiiUnderNewGis'] += 1; continue      # 2024 뒤 승인 GIS 동이 그 자리 → GIS 바닥을 씀
        if v is None and ntr is not None and gtr is not None:
            # 짝은 없지만 2024 뒤 GIS 동에 30 % 넘게 덮임 → 새 건물로 바뀐 자리
            if any(gis_newer(V[int(k)]) and V[int(k)]['p'].intersection(n['p']).area >= 0.3 * n['p'].area for k in gtr.query(n['p'], predicate='intersects')):
                st['ngiiUnderNewGis'] += 1; continue
        fl_n = int(n['fl'] or 0)
        if v is not None:
            kind = vw_kind(v) or KEEP_NGII[n['k']] or 'yes'
            if n['k'] == 'BDK006' or (v.get('use') == '동.식물관련시설' and int(v.get('fl') or 0) <= 1 and not (v.get('h') or 0)): kind = 'greenhouse'
            own = max(v['_ns'], key=lambda q: q['p'].area) is n          # GIS 동 하나가 NGII 여럿을 덮으면 대장 높이는 가장 큰 것에만
            y = year_of(v.get('ymd'))
            fl_g = int(v.get('fl') or 0); ba = float(v.get('ba') or 0)
            # 대장 (메인 순위: 대장 > A16 > 층수 × 층고). 같은 필지 표제부 중 넓이가 가장 가까운 동.
            #  표본 확인 2026-12-12: '더 새 대장' 의 다수가 같은 필지의 다른 동 (캠퍼스·단지: 웨스틴 29F → 6F, 한진 20F → 7F, 관리동 → 20F)
            #  → 더 새 대장은 NGII 2024 층수와 ±1 층 맞거나 NGII 측량 뒤(2025~) 승인일 때만 다시 지은 것으로 봄.
            #  대장 짝 거절 표본 20/20 은 대장 = GIS (같은 층·승인) 이고 NGII 층수가 틀린 쪽 (8F → 1F 등) → 대장이 GIS 를 확인하면 NGII 로 바꾸지 않음.
            rh = reg_for(v.get('pnu'), n['p'].area) if own else None
            newer = rh is not None and rh[2] > y + 1
            if own and ((ba > 0 and abs(n['p'].area - ba) > 0.2 * max(n['p'].area, ba)) or newer): st['rebuiltSignal'] += 1
            if newer and not (rh[2] > NGII_YEAR or (fl_n > 0 and abs((rh[1] or 0) - fl_n) <= 1)):
                st['regNewerOther'] += 1; rh = None; newer = False
            regFl = (rh[1] or 0) if rh is not None else 0
            confirm = rh is not None and not newer and regFl == fl_g          # 대장이 GIS 층수를 확인
            regFix = rh is not None and not newer and regFl > 0 and regFl != fl_g and (fl_n == 0 or abs(regFl - fl_n) <= 1)   # 같은 때 대장이 GIS 와 다르고 NGII 와 맞음
            stale = own and not confirm and not regFix and fl_g > 0 and fl_n >= fl_g + 2 and y < NGII_YEAR   # NGII 가 더 높을 때만 (표본: NGII 가 낮게 바꾼 것은 대부분 틀림 — 현대슈퍼빌 46F → 14F, 다솜금호 24F → 1F)
            if confirm and fl_g > 0 and fl_n > 0 and abs(fl_g - fl_n) >= 2: st['regKeepsGis'] += 1
            if fl_g > 0 and 0 < fl_n <= fl_g - 2 and not regFix: st['ngiiLowerIgnored'] += 1
            h, hs, hf, fl = heights(kind, n['p'].area, fl_g, fl_n, float(v.get('h') or 0), v.get('reg') == 'h', y, v.get('sgg'), own, stale)
            h0, hs0, fl0, y0 = h, hs, fl, y
            if newer or regFix:
                if newer: y = rh[2]; st['rebuiltReg'] += 1
                else: st['rebuiltRegFix'] += 1
                fl = regFl or fl
                h, hf = (rh[0], F_H_A16) if rh[0] else (fl * storey(v.get('sgg')), F_H_FL)
                hs = HS_REBUILT
            elif stale:
                hs = HS_REBUILT; st['rebuiltNgii'] += 1
            if (newer or regFix or stale): st['rebuiltConfirmed'] += 1
            if DBG is not None and (newer or regFix or stale):
                c = n['p'].centroid
                DBG.append({'key': key, 'x': round(c.x, 1), 'z': round(c.y, 1), 'pnu': v.get('pnu'), 'nm': v.get('nm'), 'area': round(n['p'].area), 'ba': ba,
                            'gisFl': fl_g, 'gisH': float(v.get('h') or 0), 'gisY': y0, 'ngiiFl': fl_n, 'ngiiKind': n['k'], 'reg': rh, 'regRejected': False,
                            'newer': newer, 'h0': round(h0, 1), 'hs0': hs0, 'fl0': fl0, 'h': round(h, 1), 'fl': fl, 'year': y, 'via': 'reg' if newer else ('regfix' if regFix else 'ngii')})
            ex = EX_BOTH; st['both'] += 1; added = 0; fx = F_ROUGH | F_FP_VW
            rid, nm, stc = v['id'] + ('' if own else '|' + n['id']), v.get('nm') or n.get('nm'), v.get('st')
        else:
            kind = KEEP_NGII[n['k']] or 'yes'; y = 0
            h, hs, hf, fl = heights(kind, n['p'].area, 0, fl_n, 0, False, 0, n.get('bj'), False)
            ex = EX_NGII; st['ngiiOnly'] += 1; added = 3; fx = F_ROUGH | F_ADDED_AIR
            rid, nm, stc = 'n:' + n['id'], n.get('nm'), None
        recs.append({'id': rid, 'p': n['p'], 'h': h, 'minH': 0.0, 'flags': fx | hf, 'year': y, 'kind': kind, 'fl': fl, 'st': stc, 'name': nm, 'ex': ex, 'hs': hs, 'added': added})
    for n in N:
        if mine(n) and n['k'] not in KEEP_NGII: st['ngiiSkip_' + n['k']] += 1
    # GIS 바닥 (NGII 짝이 없거나 2024 뒤 승인)
    for v in V:
        if not mine(v): continue
        seoul = str(v.get('pnu', '')).startswith('11'); y = year_of(v.get('ymd')); fl_g = int(v.get('fl') or 0)
        if v['_ns'] and not gis_newer(v): continue
        minor = None
        if v['_ns']: ex = EX_GIS; st['gisNew'] += 1
        elif not seoul or not have_ngii: ex = EX_OUT; st['outside'] += 1
        else:
            covB = sum(v['p'].intersection(NB[int(k)]['p']).area for k in ntr.query(v['p'], predicate='intersects')) / v['p'].area if ntr is not None else 0
            cov = covB + (sum(v['p'].intersection(NC[int(k)]['p']).area for k in ctr.query(v['p'], predicate='intersects')) / v['p'].area if ctr is not None else 0)
            rr = reg_for(v.get('pnu'), v['p'].area)
            if rr is not None and rr[2] > y + 1 and covB < 0.2 and (rr[2] > NGII_YEAR or cov - covB >= 0.3):   # 표본: 2003·2004 대장으로 주차장에 19F 를 세우던 것 → 측량 뒤 승인 또는 공사 중 자리만   # NGII 건물이 이미 그 자리면 NGII 바닥이 섬 (겹쳐 세우지 않음)
                # 대장에 이 필지의 더 새 건물(넓이 맞음)이 있음 → 다시 지은 것: GIS 도형 + 대장 속성 (STAY77: NGII 2024 는 공사 중, 대장 2020 10F)
                st['rebuiltRescue'] += 1; y = rr[2]
                h = rr[0] or rr[1] * storey(v.get('sgg'))
                if DBG is not None:
                    c = v['p'].centroid; a16 = float(v.get('h') or 0)
                    DBG.append({'key': key, 'x': round(c.x, 1), 'z': round(c.y, 1), 'pnu': v.get('pnu'), 'nm': v.get('nm'), 'area': round(v['p'].area), 'ba': float(v.get('ba') or 0),
                                'gisFl': fl_g, 'gisH': a16, 'gisY': year_of(v.get('ymd')), 'ngiiFl': None, 'ngiiKind': 'BDK007' if cov > covB else None, 'reg': rr, 'regRejected': False,
                                'newer': True, 'h0': round(a16 if ok_a16(a16, fl_g) else fl_g * storey(v.get('sgg')), 1), 'hs0': None, 'fl0': fl_g, 'h': round(h, 1), 'fl': rr[1], 'year': y, 'via': 'rescue'})
                recs.append({'id': v['id'], 'p': v['p'], 'h': h, 'minH': 0.0, 'flags': F_ROUGH | F_FP_VW | (F_H_A16 if rr[0] else F_H_FL), 'year': y, 'kind': vw_kind(v) or 'yes',
                             'fl': rr[1], 'st': v.get('st'), 'name': v.get('nm'), 'ex': EX_GIS, 'hs': HS_REBUILT, 'added': 0})
                continue
            if cov >= 0.2 and not gis_newer(v): st['gisOldUnderNgii'] += 1; continue    # 옛 동 자리에 NGII 2024 건물·공사장 → NGII 가 이김
            minor = None
            if mtr is not None:
                for k in mtr.query(v['p'], predicate='intersects'):
                    m = NM[int(k)]; ia = v['p'].intersection(m['p']).area
                    if ia >= 0.5 * min(v['p'].area, m['p'].area): minor = m; break
            if minor is not None: ex = EX_BOTH; st['bothMinor_' + minor['k']] += 1
            elif v.get('ymd') or fl_g > 0: ex = EX_GIS; st['gisAttr'] += 1
            else: ex = EX_GHOST; st['ghostCand'] += 1
            if ex == EX_GHOST and GHOST_DROP: st['ghostDrop'] += 1; continue
        kind = vw_kind(v) or ('shed' if minor is not None else 'yes')
        if v.get('use') == '동.식물관련시설' and fl_g <= 1 and not (v.get('h') or 0): kind = 'greenhouse'
        h, hs, hf, fl = heights(kind, v['p'].area, fl_g, 0, float(v.get('h') or 0), v.get('reg') == 'h', y, v.get('sgg'), True)
        recs.append({'id': v['id'], 'p': v['p'], 'h': h, 'minH': 0.0, 'flags': F_ROUGH | F_FP_VW | hf, 'year': y, 'kind': kind, 'fl': fl, 'st': v.get('st'),
                     'name': v.get('nm'), 'ex': ex, 'hs': hs, 'added': 0})
    # 유령 후보 중 OSM 찻길 위(넓이 50 % 이상)인 것만 뺌 — 자료(OSM 도로)로만 판정, 서울 무작위 50 으로 정밀도를 잼
    G = [b for b in recs if b['ex'] == EX_GHOST]
    if G and GHOST_ROAD_DROP:
        import bare
        x0, z0 = i * 1000 - 50, j * 1000 - 50
        R = bare.carriageways(x0, z0, x0 + 1100, z0 + 1100)
        if R:
            rtr0 = shapely.STRtree(R); gone = set()
            for b in G:
                ks = rtr0.query(b['p'], predicate='intersects')
                if len(ks) and b['p'].intersection(shapely.union_all([R[int(k)] for k in ks])).area >= 0.5 * b['p'].area:
                    gone.add(id(b)); st['ghostRoad'] += 1
                    if dropped is not None: dropped.append(b)
            recs = [b for b in recs if id(b) not in gone]
    # 겹침 점검 (세기만): 남은 바닥끼리 작은 쪽 20 % 넘게 겹침
    if recs:
        rtr = shapely.STRtree([b['p'] for b in recs])
        for a, b in rtr.query([b['p'] for b in recs], predicate='intersects').T:
            if a < b and recs[a]['p'].intersection(recs[b]['p']).area >= 0.2 * min(recs[a]['p'].area, recs[b]['p'].area): st['overlapPairs'] += 1
    # 지붕 색·꼴 (항공, 모양새만)
    roof_appearance(key, recs, level, st) if use_air else None
    for b in recs:
        if tile.is_giwa(b):
            b['roofCol'] = tile.RC_GIWA; st['giwa'] += 1
            if b.get('roof', tile.ROOF_FLAT) == tile.ROOF_FLAT: b['roof'] = tile.ROOF_HIP
        if b['year'] and b['year'] > tile.AIR_YEAR: b['flags'] |= F_NEW
        b['air'] = b['ex']           # small[5] = 있음 판정 갈래 (옛 항공 점수 자리)
        b['fc'] = tile.facade_class(b)
        st['hs%d' % b['hs']] += 1
    stats = {'tile': key, 'pipeline': 'simple', **st, 'n': len(recs), 'sec': 0}
    recs = tile.split_hole_recs(key, recs, stats)
    stats['n'] = len(recs)
    if not write: return stats, recs
    stats['bytes'] = tile.write_tile(key, recs, out_dir)
    stats['sec'] = round(time.time() - t0, 1)
    os.makedirs(STATS, exist_ok=True)
    json.dump(stats, open(os.path.join(STATS, f'{key}.json'), 'w', encoding='utf8'), ensure_ascii=False)
    return stats, recs

def roof_appearance(key, recs, level, st):
    cf = os.path.join(ROOFC, f'{key}.json')
    C = json.load(open(cf)) if os.path.exists(cf) else {}
    todo = [b for b in recs if b['id'] not in C]
    if todo:
        import air
        i, j = map(int, key.split('_'))
        M = air.Mosaic(level, i * 1000 - 80, j * 1000 - 80, i * 1000 + 1080, j * 1000 + 1080, fetch=False)
        ac = tile.AirCheck(M) if M.have.any() else None
        for b in todo:
            chk = ac.check(b) if ac is not None else None
            if chk is None: C[b['id']] = None; continue
            ok = chk['ratio'] >= tile.air_thr(b)
            rc, roof = 0, 0
            if ok:
                rc = tile.roof_colour(chk['hsv'], chk['lab'])
                small = b['p'].area < 300 and b['h'] <= 9.5 and (b['fl'] or 0) <= 2 and b['kind'] in ('house', 'villa', 'yes', 'retail', 'warehouse', 'church')
                if small and rc in (tile.RC_RED, tile.RC_DARK, tile.RC_GREY):
                    d = tile.pitched(b, chk)
                    if d is not None and d > (0.28 if rc == tile.RC_GREY else 0.2):
                        r = b['p'].minimum_rotated_rectangle; xs, zs = r.exterior.coords.xy
                        e1 = math.hypot(xs[1] - xs[0], zs[1] - zs[0]); e2 = math.hypot(xs[2] - xs[1], zs[2] - zs[1])
                        roof = tile.ROOF_HIP if max(e1, e2) / max(0.1, min(e1, e2)) < 1.35 else tile.ROOF_GABLE
            C[b['id']] = [int(ok), int(rc), int(roof)]
        os.makedirs(ROOFC, exist_ok=True)
        json.dump(C, open(cf + '.tmp', 'w')); os.replace(cf + '.tmp', cf)
    for b in recs:
        c = C.get(b['id'])
        if c is None: continue
        b['flags'] |= F_AIR_OK if c[0] else F_AIR_MISS
        if c[0]:
            b['roofCol'] = c[1]; b['flags'] |= F_ROOF_AIR; st['roofAir'] += 1
            if c[2]: b['roof'] = c[2]

if __name__ == '__main__':
    a = sys.argv[1:]
    keys = [x for x in a if '_' in x and not x.startswith('--')]
    if '--all' in a: keys = json.load(open(os.path.join(DATA, 'gu-tiles.json'), encoding='utf8'))['tiles']
    if '--list' in a: keys = open(a[a.index('--list') + 1]).read().split()
    for k in keys:
        s, _ = run_tile(k, use_air='--no-air' not in a)
        print(k, json.dumps({x: s[x] for x in s if x not in ('tile', 'pipeline')}, ensure_ascii=False), flush=True)
