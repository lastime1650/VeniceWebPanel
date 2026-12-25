# 근거 있는 높이 채우기 (메인 세션 2026-12-11): 높이 자료 없이 추정으로 선 것 중
#   · OSM 에만 있는 아파트 탑 (추정 40 m — 실제 75~120 m 가 흔함: 개포·이문·신정·둔촌)
#   · 1,500 m² 넘는 업무·상업 등 큰 건물 (기본값 10 m — 마곡)
#  출처 순서: ① 같은 단지·필지 안 다른 동 (층수·높이 아는 것) ② 공동주택 단지 공개자료 (무료·무로그인 자료 없음 → 건너뜀)
#            ③ 항공 그림자 길이 (shadow.py, 태양 고도는 같은 타일 대장 높이 아는 건물로 맞춤)
#  건물마다 b['hSrc'] = 'complex' | 'parcel' | 'shadow' 와 근거값을 남기고, 타일 stats 의 heights 목록으로 기록
import math
import numpy as np
import shapely
import cv2
from merge import F_H_GUESS, F_H_A16, F_H_FL, F_H_OSM, F_PART, F_FP_OSM, floors_height
import shadow
import re, os
import register
register.REG_OK = os.path.isdir(register.DIR)

def dong_no(s):
    m = re.search(r'(\d{2,4})', str(s or ''))
    return m.group(1).lstrip('0') if m else None

F_H_EST = 32768     # 높이: 근거로 추정 (같은 단지 다른 동·그림자) — F_H_GUESS 는 그대로 둠 (추정임)
APT = ('apartments', 'residential')
LOW = ('house', 'villa', 'industrial', 'warehouse', 'garage', 'greenhouse', 'shed', 'hut', 'church', 'temple', 'roof', 'carport', 'part', 'detached', 'stadium')

def target(b):
    if not b['flags'] & F_H_GUESS or b['flags'] & F_PART: return None
    a = b['p'].area
    if b['kind'] in APT and a >= 250 and b['h'] >= 30: return 'apt'
    if b['kind'] not in APT and b['kind'] not in LOW and a >= 1500 and b['h'] <= 12: return 'big'
    return None

def known(b):
    return bool(b['flags'] & (F_H_A16 | F_H_FL | F_H_OSM)) and not b['flags'] & F_H_GUESS and not b['flags'] & F_PART

def is_new(b):
    return (b['year'] or 0) >= 2005 or (b['flags'] & F_FP_OSM and not b.get('linked'))

def air_prior(recs, stats):
    """2D 기본도에서 더한 동 ('air-prior', 메인 2026-12-11): 100 m 안 같은 크기대(면적 ½–2배) 자료 건물(대장 높이·층수)의 층수 중앙값.
    25–80 m² 는 1층, 80–200 m² 는 2층을 넘지 않음. 이웃이 없으면 1·2·3층."""
    A = [b for b in recs if b.get('b2d')]
    if not A: return
    K = [o for o in recs if not o.get('b2d') and (o['fl'] or 0) > 0 and o['flags'] & (F_H_A16 | F_H_FL) and not o['flags'] & F_PART]
    tree = shapely.STRtree([o['p'].centroid for o in K]) if K else None
    log = stats.setdefault('heights', [])
    for b in A:
        a = b['p'].area
        fls = [K[int(j)]['fl'] for j in tree.query(b['p'].centroid.buffer(100))] if tree is not None else []
        fls = [f for f, o in zip(fls, [K[int(j)] for j in tree.query(b['p'].centroid.buffer(100))]) if 0.5 * a <= o['p'].area <= 2 * a] if tree is not None else []
        fl = int(np.median(fls)) if fls else (1 if a < 80 else 2 if a < 200 else 3)
        if a < 80: fl = 1
        elif a < 200: fl = min(fl, 2)
        fl = max(1, fl)
        h = floors_height('house' if fl <= 2 else 'yes', fl)
        b['h'] = b['minH'] + h; b['fl'] = fl; b['hSrc'] = 'air-prior'
        log.append([b['src'], 'air-prior', round(h, 1), len(fls)])

def fill(recs, ac, stats):
    air_prior(recs, stats)
    T = [(b, target(b)) for b in recs]
    T = [(b, t) for b, t in T if t]
    if not T: return
    log = stats.setdefault('heights', [])
    # ① 같은 단지: OSM 에만 있는 아파트 동(새 단지 — 대장에 아직 없음)을 60 m 안으로 이은 무리 안에서, OSM 층수·높이 태그가 있는 30 m 넘는 동의 중앙값.
    #    대장 동은 쓰지 않음: 60 m 사슬이 옆 단지(다른 시기·층수)까지 이어 개포 새 탑을 22 m, 이문을 45 m 로 끌어내렸음 (2026-12-11 시험)
    oa = [b for b in recs if b['kind'] in APT and b['p'].area >= 250 and b['flags'] & F_FP_OSM and not b.get('linked') and not b['flags'] & F_PART]
    if oa:
        U = shapely.union_all([b['p'].buffer(30) for b in oa])
        parts = list(U.geoms) if hasattr(U, 'geoms') else [U]
        tree = shapely.STRtree(parts)
        groups, gid = {}, {}
        for b in oa:
            hit = tree.query(b['p'].centroid, predicate='intersects')
            if len(hit): gid[id(b)] = int(hit[0]); groups.setdefault(int(hit[0]), []).append(b)
        # ⓪ 건축물대장 (사용자 공공데이터포털 키, register-fetch.py): 무리의 동 번호(OSM 이름 '311' · '311동')를
        #    둘레 법정동(300 m 안 대장 바닥들의 PNU) 필지 하나의 대장 동 이름 모음과 맞춤 — 무리 이름의 60% 넘게·2개 이상 같고, 다음 후보보다 많아야
        #    → 동마다 대장 높이(heit) 또는 층수. 대장과 같은 출처라 F_H_A16 / F_H_FL 표시.
        if register.REG_OK:
            vwp = [o for o in recs if o.get('pnu')]
            vtree = shapely.STRtree([o['p'] for o in vwp]) if vwp else None
            for g, mem in groups.items():
                names = {}
                for o in mem:
                    n = dong_no(o.get('name'))
                    if n: names.setdefault(n, []).append(o)
                if len(names) < 2 or vtree is None: continue
                cen = shapely.union_all([o['p'] for o in mem]).centroid
                codes = {vwp[int(j)]['pnu'][:10] for j in vtree.query(cen.buffer(300))}
                best = []
                for code in codes:
                    for pnu, rs in register._load(code).items():
                        D = {}
                        for r in rs:
                            n = dong_no(r.get('dongNm'))
                            if n and (r.get('grndFlrCnt') or 0) >= 3 and r.get('mainAtchGbCd') == '0': D[n] = r
                        k = len(set(names) & set(D))
                        if k >= 2 and k >= 0.6 * len(names): best.append((k, pnu, D))
                best.sort(key=lambda q: -q[0])
                if not best or (len(best) > 1 and best[1][0] == best[0][0]): continue
                k, pnu, D = best[0]
                for n, os_ in names.items():
                    r = D.get(n)
                    if not r: continue
                    for o in os_:
                        if not o['flags'] & F_H_GUESS: continue
                        fl = int(r['grndFlrCnt'])
                        if register._ok_h(r): h = float(r['heit']); bit = F_H_A16
                        else: h = floors_height('apartments', fl); bit = F_H_FL
                        o['h'] = o['minH'] + h; o['fl'] = fl; o['flags'] = (o['flags'] & ~F_H_GUESS) | bit; o['hSrc'] = 'register'
                        log.append([o['src'], 'register', round(h, 1), f"{pnu} {r.get('bldNm', '').strip()} {r.get('dongNm', '').strip()}"])
        for b, t in T:
            if t != 'apt' or gid.get(id(b)) is None or b.get('hSrc'): continue
            ref = [o for o in groups[gid[id(b)]] if o['flags'] & F_H_OSM and not o['flags'] & F_H_GUESS and (o['h'] - o['minH']) >= 30]
            if ref:
                fls = [o['fl'] for o in ref if o['fl']]
                h = floors_height('apartments', int(np.median(fls))) if fls else float(np.median([o['h'] - o['minH'] for o in ref]))
                b['h'] = b['minH'] + h; b['flags'] |= F_H_EST; b['hSrc'] = 'complex'
                log.append([b['src'], 'complex', round(h, 1), len(ref)])
    # ① 같은 필지 (대장 pnu): 큰 건물
    byPnu = {}
    for o in recs:
        if o.get('pnu') and known(o): byPnu.setdefault(o['pnu'], []).append(o)
    for b, t in T:
        if t != 'big' or b.get('hSrc') or not b.get('pnu'): continue
        ref = [o for o in byPnu.get(b['pnu'], []) if o is not b and o['p'].area >= 0.3 * b['p'].area]
        if ref:
            h = float(np.median([o['h'] - o['minH'] for o in ref]))
            b['h'] = b['minH'] + h; b['flags'] |= F_H_EST; b['hSrc'] = 'parcel'
            log.append([b['src'], 'parcel', round(h, 1), len(ref)])
    # ③ 그림자: 쓰지 않음 — 대장 높이 아는 탑으로 잰 오차 중앙 28~57% (개포 -5_2·강남 -8_1·이문 -5_-11, 2026-12-11), OSM 탑 추정이 12~114 m 로 흩어짐.
    #    shadow.py 는 남겨 둠 (그림자 겹침·기울어짐을 다루면 다시 시험)
    # ④ 통계 기본값 (근거 아님, 'prior' 로 기록): 같은 무리의 중앙 층수
    #    · OSM 에만 있는 아파트 탑 = 새 단지 → 2015 년 뒤 OSM 아파트(400 m² 넘는, 층수 태그 있는 3,237 동) 층수 중앙 19 층 (2020~22·2023~ 도 19)
    #    · 1,500 m² 넘는 건물 대장 층수 중앙 (서울): 업무 14 · 의료 8 · 교육연구 5 · 판매 5
    PRIOR_FL = {'office': 14, 'hospital': 8, 'school': 5, 'university': 5, 'college': 5, 'commercial': 5, 'retail': 5}
    for b, t in T:
        if b.get('hSrc'): continue
        g = b['h'] - b['minH']
        if t == 'apt':
            fl = 19; h = floors_height('apartments', fl)
        else:
            fl = PRIOR_FL.get(b['kind'])
            if not fl: continue
            h = floors_height(b['kind'], fl)
        if h <= g: continue
        b['h'] = b['minH'] + h; b['fl'] = b['fl'] or 0; b['hSrc'] = 'prior'
        log.append([b['src'], 'prior', round(h, 1), round(g, 1)])
