# 신속 서울 건물 3단계: 1 km 타일 하나 → public/seoul-bld/<tile>.bin (+ data/seoul/rapid/stats/<tile>.json)
#  1) merge.py 로 건물 목록 (브이월드 + OSM)
#  2) 항공 확인 (스마트서울맵, 이 PC 캐시): 건물 바닥 테두리를 항공 경계(밝기 기울기)에 맞춰 봄 — 기울어진 높은 건물은 지붕이 밀려 보이므로
#     높이에 맞춰 넓힌 범위에서 가장 잘 맞는 자리를 찾음. 맞으면 AIR_OK, 못 찾으면 AIR_MISS
#     · 미연결 브이월드 바닥 / OSM 만 있는 건물인데 못 찾으면 → 뺌 (옛 바닥·없어진 건물)
#     · 대장 연결 건물은 못 찾아도 남김 (나무·그늘에 가림, 항공 뒤에 지은 건물) — AIR_MISS 로 표시해 정밀 단계에서 봄
#  3) 지붕: 찾은 지붕 자리의 색 → 지붕 색 종류 번호(초록 우레탄·회색 콘크리트·밝은 판·어두운 판·붉은 기와·푸른 강판), 작은 주택은 박공/모임지붕 판정
#     — 항공 사진의 픽셀은 결과에 들어가지 않음 (종류 번호만)
#  4) 외벽 종류 (용도·층수·사용승인 연도) → 런타임 facade.ts 스타일 (사무 큰 건물은 1995년 뒤 유리 커튼월, 그 전 석재 격자)
#  결과는 먼저 data/seoul/rapid/out/ 에 씀 → publish.mjs 가 render-lock 아래에서 public/seoul-bld/ 로 옮김 (public 쓰기는 잠금 아래에서만)
#  python scripts/seoul/rapid/tile.py <tile> [<tile> …] [--level 14] [--no-air] [--fetch]
import os, sys, json, math, struct, time
import numpy as np
import cv2
import shapely
import shapely.affinity
import shapely.ops
import heights
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bare
BARE = True
import shapely.prepared
from shapely.geometry import LineString, Polygon
sys.path.insert(0, os.path.dirname(__file__))
import air
from merge import (water_of, merge_tile, DATA, ROOT, F_ROUGH, F_FP_VW, F_FP_OSM, F_H_A16, F_H_FL, F_H_OSM, F_H_GUESS, F_AIR_OK, F_AIR_MISS,
                   F_ROOF_AIR, F_PART, F_REMAIN, F_ADDED_AIR, F_NEW, F_REPLACED_REG)

OUT = os.path.join(DATA, 'out')   # 준비 자리 (public/seoul-bld 로는 publish.mjs 가 잠금 아래에서)
STATS = os.path.join(DATA, 'stats')
VERSION = 1
Q = 0.05                     # 좌표 양자화 (m)
AIR_YEAR = 2025              # 항공사진 촬영 연도 (대략 — 이보다 새로 승인된 건물은 사진에 없을 수 있음)

# 종류 번호 (rapidBuildings.ts KINDS 와 같은 순서)
KINDS = ['yes', 'apartments', 'villa', 'house', 'retail', 'office', 'commercial', 'school', 'church', 'industrial', 'warehouse', 'hotel', 'hospital',
         'social', 'civic', 'sports', 'garage', 'part', 'detached', 'residential', 'university', 'kindergarten', 'public', 'government', 'train_station',
         'shed', 'garages', 'hut', 'kiosk', 'college', 'chapel', 'cathedral', 'terrace', 'semidetached_house', 'factory', 'dormitory', 'service',
         'transportation', 'greenhouse', 'temple', 'stadium', 'toilets']
KIND_IX = {k: i for i, k in enumerate(KINDS)}
# 외벽 스타일 (facade.ts FACADE) + 변형(16 단위: 1 유리 커튼월, 2 석재 격자)
GENERIC, APT, VILLA, SHOP, OFFICE, HOUSE, SCHOOL, INDUSTRIAL, CHURCH = range(9)
GLASS, STONE = 16, 32
# 지붕 모양
ROOF_FLAT, ROOF_GABLE, ROOF_HIP = 0, 1, 2
# 지붕 색 종류 (rapidBuildings.ts ROOF_COLS 와 같음)
RC_UNKNOWN, RC_GREEN, RC_GREY, RC_LIGHT, RC_DARK, RC_RED, RC_BLUE, RC_GIWA = range(8)   # GIWA = 기와 재질 (항공 화소 아님)

def facade_class(b):
    k, h, fl, y = b['kind'], b['h'] - b['minH'], b['fl'], b['year']
    if k == 'apartments' or (k == 'residential' and h > 18): return APT
    if k in ('villa', 'residential', 'dormitory'): return VILLA
    if k in ('house', 'detached', 'semidetached_house', 'terrace'): return HOUSE
    if k in ('school', 'university', 'kindergarten', 'college', 'civic', 'social', 'public', 'government'): return SCHOOL
    if k in ('industrial', 'warehouse', 'garage', 'garages', 'shed', 'factory'): return INDUSTRIAL
    if k in ('church', 'chapel', 'cathedral'): return CHURCH
    if k in ('office', 'commercial', 'hotel', 'hospital', 'train_station'):
        if h >= 24: return OFFICE | (GLASS if (y >= 1995 or (y == 0 and h >= 60)) else STONE)
        return SHOP
    if k == 'retail': return SHOP if h < 24 else OFFICE | (GLASS if y >= 1995 else STONE)
    return GENERIC

def roof_shape_tag(t):
    t = (t or '').lower()
    return ROOF_GABLE if t in ('gabled', 'gable', 'saltbox') else ROOF_HIP if t in ('hipped', 'hip', 'pyramidal', 'half-hipped', 'hipped-and-gabled') else ROOF_FLAT if t == 'flat' else None

# ── 항공 확인
class AirCheck:
    def __init__(self, M):
        self.M = M
        g = cv2.cvtColor(M.img, cv2.COLOR_RGB2GRAY).astype(np.float32)
        g = cv2.GaussianBlur(g, (0, 0), 0.8 * (0.25 / M.res) ** 0.5 + 0.4)
        gx, gy = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3), cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
        mag = np.sqrt(gx * gx + gy * gy)
        mag[~M.have] = 0
        self.edge = np.minimum(mag, np.percentile(mag[M.have], 99) if M.have.any() else 1)
        # 색: 이 항공 모자이크는 초록 색조가 있음 (2026-12-11 양재: 아스팔트 RGB 104,135,111, 흰 지붕 186,213,202) — 곱하기 이득으로는
        #  흰색이 분홍으로 넘어가서(톤 곡선이 채널마다 다름) 원래 HSV 에서 '색조만큼의 채도'를 무채색으로 봄 (roof_colour)
        self.hsv = cv2.cvtColor(M.img, cv2.COLOR_RGB2HSV)
        self.lab = cv2.cvtColor(M.img, cv2.COLOR_RGB2LAB)
        self.gray = cv2.cvtColor(M.img, cv2.COLOR_RGB2GRAY)
        self.green = None

    def shade(self, b):
        """그늘 지표: 바닥 둘레 0.5~4 m 고리의 어두운 10% 밝기 ÷ 안쪽 중앙 밝기. 선 건물은 자기 그늘·벽이 둘레에 있어 낮음(중앙 0.2~0.45),
        철거지 맨땅의 옛 바닥은 둘레도 같은 땅이라 높음(0.56~0.78) — 서초 -12_1·-3_4, 마포 -14_-6 손 고침 표본 (2026-12-11)"""
        M = self.M
        H, W = self.gray.shape
        inner = b['p'].buffer(-0.75)
        if inner.is_empty: return None
        x0, z0, x1, z1 = b['p'].bounds
        c, r = M.px([x0 - 5, x1 + 5, x0 - 5, x1 + 5], [z0 - 5, z0 - 5, z1 + 5, z1 + 5])
        c0, c1, r0, r1 = int(max(0, min(c))), int(min(W, max(c) + 1)), int(max(0, min(r))), int(min(H, max(r) + 1))
        if c1 - c0 < 4 or r1 - r0 < 4 or not M.have[r0:r1, c0:c1].all(): return None
        mr = np.zeros((r1 - r0, c1 - c0), np.uint8); mi = mr.copy()
        def fill(poly, val, m):
            for p in (list(poly.geoms) if hasattr(poly, 'geoms') else [poly]):
                if p.is_empty: continue
                cc, rr = M.px(*np.asarray(p.exterior.coords).T)
                cv2.fillPoly(m, [np.stack([cc - c0, rr - r0], 1).round().astype(np.int32)], val)
        fill(b['p'].buffer(4), 1, mr); fill(b['p'].buffer(0.5), 0, mr); fill(inner, 1, mi)
        g = self.gray[r0:r1, c0:c1]
        gi, gr = g[mi.astype(bool)], g[mr.astype(bool)]
        if len(gi) < 6 or len(gr) < 10: return None
        return float(np.percentile(gr, 10)) / (max(float(np.median(gi)), float(np.median(gr))) + 1)   # 짙은 기와 지붕(안쪽 어두움)에도 맞게 둘 중 밝은 쪽으로 나눔

    def check(self, b):
        """→ (점수 비, 지붕 밀림 dx, dz m, 지붕 픽셀 마스크 정보) 또는 None (사진 밖)"""
        M = self.M
        ext = np.asarray(b['p'].exterior.coords)
        c, r = M.px(ext[:, 0], ext[:, 1])
        H, W = self.edge.shape
        h = b['h']
        # 높이 추정(40 m)인 OSM 아파트 탑은 실제 75~120 m 라 지붕이 더 밀림 → 찾는 범위를 끝까지 (개포 -5_2: 새 탑이 '못찾음'으로 빠졌음, 2026-12-11)
        if b['flags'] & F_H_GUESS and b['kind'] in ('apartments', 'residential') and b['p'].area >= 250: h = max(h, 120)
        win = int(round(min(25.0, 2.0 + 0.22 * h) / M.res))
        c0, r0 = int(math.floor(c.min())) - win - 2, int(math.floor(r.min())) - win - 2
        c1, r1 = int(math.ceil(c.max())) + win + 3, int(math.ceil(r.max())) + win + 3
        if c0 < 1 or r0 < 1 or c1 > W - 1 or r1 > H - 1: return None   # 밀린 지붕 자리(±1 px)도 그림 안
        if not M.have[r0:r1, c0:c1].all(): return None
        tw, th = c1 - c0 - 2 * win, r1 - r0 - 2 * win
        if tw < 3 or th < 3: return None
        tpl = np.zeros((th, tw), np.float32)
        pts = np.stack([c - c0 - win, r - r0 - win], 1).round().astype(np.int32)
        cv2.polylines(tpl, [pts], True, 1.0, 1)
        if tpl.sum() < 8: return None
        crop = self.edge[r0:r1, c0:c1]
        res = cv2.matchTemplate(crop, tpl, cv2.TM_CCORR)
        res /= tpl.sum()
        peak = float(res.max())
        iy, ix = np.unravel_index(int(res.argmax()), res.shape)
        med = float(np.median(res))
        # 가장자리 둘레의 평균 경계 세기 대비 (흐린 사진·그늘 보정)
        ratio = peak / (med + 1e-3)
        dxp, dyp = ix - win, iy - win
        # 지붕 자리 (밀린 바닥) 마스크
        mask = np.zeros((th + 2, tw + 2), np.uint8)
        cv2.fillPoly(mask, [pts + 1], 1)
        er = max(1, int(round(0.75 / M.res)))
        mask = cv2.erode(mask, np.ones((3, 3), np.uint8), iterations=er)
        rr0, cc0 = r0 + win + dyp - 1, c0 + win + dxp - 1
        sub_hsv = self.hsv[rr0:rr0 + th + 2, cc0:cc0 + tw + 2]
        sub_lab = self.lab[rr0:rr0 + th + 2, cc0:cc0 + tw + 2]
        sel = mask.astype(bool)
        if sel.sum() < 6: sel = np.zeros_like(sel); sel[(th + 2) // 2, (tw + 2) // 2] = True
        # 밀림 (픽셀 → 미터, 5179 격자 ≈ 지도 축: 열 +x 동, 행 +z 남)
        return {'ratio': ratio, 'peak': peak, 'dx': dxp * M.res, 'dz': dyp * M.res, 'hsv': sub_hsv[sel], 'lab': sub_lab[sel],
                'mask': mask, 'gray': cv2.cvtColor(np.ascontiguousarray(M.img[rr0:rr0 + th + 2, cc0:cc0 + tw + 2]), cv2.COLOR_RGB2GRAY), 'pts': pts + 1, 'win': win}

def roof_colour(hsv, lab):
    """지붕 색 종류 (원래 항공 HSV, OpenCV: H 0..180, S·V 0..255). 무채색 물체도 초록 색조로 S 30~65 (H 60~80) → S 80 넘어야 색 있음
    표본 (양재): 회색 콘크리트 (136,168,150) S48 · 흰 판 (186,213,202) S32 · 아스팔트 (104,135,111) S59 · 초록 우레탄 (78,150,120) S122 ·
    청록·하늘 칠 (89,175,185) H93 S131 · 붉은 기와 (220,148,106) H10 S131. 그늘에 든 지붕(V 중앙값 < 60)은 모름(0)"""
    if len(hsv) < 6: return RC_UNKNOWN
    Hh, S, V = hsv[:, 0].astype(int), hsv[:, 1].astype(int), hsv[:, 2].astype(int)
    lit = V >= np.percentile(V, 30)
    if lit.sum() >= 5: Hh, S, V = Hh[lit], S[lit], V[lit]
    v = float(np.median(V))
    if v < 60: return RC_UNKNOWN
    warm = ((Hh < 25) | (Hh >= 160)) & (S > 50)        # 붉은 쪽은 색조와 반대라 낮은 채도도 색
    cool = (Hh >= 25) & (Hh < 160) & (S > 80)
    if warm.mean() > 0.5: return RC_RED
    if cool.mean() > 0.5:
        h = float(np.median(Hh[cool]))
        if 50 <= h < 92: return RC_GREEN
        if 92 <= h < 135: return RC_BLUE
        if h < 50: return RC_RED if h < 30 else RC_GREY   # 노란 기 (베이지) → 회색
    if v >= 195: return RC_LIGHT
    if v < 95: return RC_DARK
    return RC_GREY

def pitched(b, chk):
    """작은 건물의 박공 판정: 긴 축으로 나눈 두 쪽 밝기 차이 (해가 한쪽 경사만 비춤)"""
    if chk is None: return None
    mask, gray = chk['mask'], chk['gray']
    ys, xs = np.nonzero(mask)
    if len(xs) < 30: return None
    pts = np.stack([xs, ys], 1).astype(np.float32)
    rect = cv2.minAreaRect(pts)
    (cx, cy), (w, h), ang = rect
    if min(w, h) < 4: return None
    a = math.radians(ang + (0 if w >= h else 90))   # 긴 축 방향
    ux, uy = math.cos(a), math.sin(a)
    side = (xs - cx) * (-uy) + (ys - cy) * ux        # 긴 축에 수직인 거리
    g = gray[ys, xs].astype(np.float32)
    A, B = g[side > 0.6], g[side < -0.6]
    if len(A) < 10 or len(B) < 10: return None
    diff = abs(float(np.median(A)) - float(np.median(B))) / (float(np.median(g)) + 10)
    return diff

RES = [0.25]   # 지금 타일의 항공 해상도 (m/px) — 문턱이 해상도마다 다름
def air_thr(b):
    # 0.25 m (단계 14) 문턱을 손으로 맞춤 (양재); 0.5 m (단계 13) 는 같은 타일에서 14 판정과 가장 잘 맞는 값 (일치 90%, 2026-12-11)
    if RES[0] > 0.4: return 1.4 if b['p'].length > 40 else 1.6
    return 1.55 if b['p'].length > 40 else 1.75

# ── 기와지붕 (메인 세션 2026-12-11): 지붕색은 항공에서 뽑지 않고 기와 재질. 근거 = 대장 구조(목구조 ≤2층) 또는 OSM roof:material=roof_tiles / building=hanok·temple·shrine
WOOD_ST = ('일반목구조', '목구조', '통나무구조')
def is_giwa(b):
    """기와 근거 (메인 세션 2026-12-11): OSM roof_tiles·hanok·temple·shrine, 또는 대장 목구조 ≤2층 (창고·공장 꼴 제외).
    목구조는 항공이 칠한 색 중 '밝음·붉음'을 또렷이 볼 때만 그 색을 둔다. 짙은 기와는 초록 색조 때문에 초록·파랑·회색으로 읽히고(은평한옥마을,
    경복궁 전각) 처마 그늘에 테가 약해 '못찾음'이 많아(북촌·익선) 그 경우는 모두 기와로 본다. 승인 연도는 보지 않음 (한옥은 대개 연도 없음·1930~60년대)"""
    if b.get('matTag') == 'roof_tiles' or b.get('bTag') in ('hanok', 'temple', 'shrine'): return True
    if b.get('st') not in WOOD_ST or (b.get('fl') or 1) > 2 or b['kind'] in ('warehouse', 'shed', 'garage', 'industrial', 'greenhouse'): return False
    return not (b['flags'] & F_AIR_OK and b.get('roofCol', RC_UNKNOWN) in (RC_LIGHT, RC_RED))

def trad_height(b):
    """전통 목조 건물 (궁궐 전각·사찰): 층수 공식(1층 5 m)은 큰 전각에 맞지 않음 → 짧은 변에 비례하는 용마루 높이 (rough, 표준 한옥 단면 비례: 용마루 ≈ 3 + 0.55 × 측면 폭, 5~20 m)"""
    r = b['p'].minimum_rotated_rectangle
    xs, zs = r.exterior.coords.xy
    w = min(math.hypot(xs[1] - xs[0], zs[1] - zs[0]), math.hypot(xs[2] - xs[1], zs[2] - zs[1]))
    return max(5.0, min(20.0, 3.0 + 0.55 * w))

# ── 재건축 단지의 옛 필지 바닥 (메인 세션 2026-12-11, 은평 -16_-12 · 종로 경희궁자이 · 마포 아현):
#    새 단지 = 새 탑(아파트 10층·30 m 이상, 2005년 이후 승인 또는 대장에 없는 OSM 동) 3개 이상이 60 m 안에 모인 곳.
#    단지 면 = 탑들 30 m 버퍼를 합쳐 28 m 줄인 것 (탑 사이 마당은 메우고 단지 밖 길가 건물은 안 건드림). 그 안에서 탑보다 옛것(승인 연도 < 단지 연도 − 3, 또는 연도 없음)이고
#    항공 확인이 아니거나 높이가 추정인 바닥은 뺀다. 같은 때 지은 관리동·상가(연도 가까움)는 남음.
def redevelop_drop(recs, lost, ok_of):
    tw = []
    for b in recs:
        if id(b) in lost or b['flags'] & F_PART: continue
        tall = (b['h'] - b['minH']) >= 30 or (b['fl'] or 0) >= 10
        apt = b['kind'] in ('apartments', 'residential', 'yes')
        new = (b['year'] or 0) >= 2005 or ((b['flags'] & F_FP_OSM) and not b.get('linked'))
        if tall and apt and new: tw.append(b)
    if len(tw) < 3: return []
    zone = shapely.union_all([b['p'].buffer(30) for b in tw]).buffer(-28)   # 닫힘: 60 m 안의 탑 사이는 메우고 바깥은 탑 테 2 m 까지만
    parts = list(zone.geoms) if hasattr(zone, 'geoms') else [zone]
    out = []
    for z in parts:
        inz = [b for b in tw if b['p'].intersects(z)]
        if len(inz) < 3: continue
        # 단지 바깥줄(탑과 둘레길 사이)까지: 탑 꼭짓점의 오목 껍질 + 5 m
        pts = shapely.MultiPoint([c for b in inz for c in b['p'].exterior.coords])
        z = z.union(shapely.concave_hull(pts, ratio=0.4).buffer(5))
        yrs = sorted(b['year'] for b in inz if b['year'])
        zy = yrs[len(yrs) // 2] if yrs else 2005
        zp = shapely.prepared.prep(z)
        for b in recs:
            if id(b) in lost or b in inz or b['flags'] & F_PART: continue
            if not zp.contains(b['p'].representative_point()): continue
            if b['p'].intersection(z).area < 0.6 * b['p'].area: continue
            y = b['year'] or 0
            if (b['h'] - b['minH']) >= 30: continue
            vw = bool(b['flags'] & F_FP_VW)
            if vw and (y == 0 or y < zy - 10):
                out.append(b)          # 대장의 옛 동: 단지가 덮은 자리 → 항공 '확인'이어도 뺌 (마당·그늘 결에 잘못 확인됨, 종로 경희궁자이 · 서초 -8_4)
            elif (y == 0 or y < zy - 3) and (not ok_of(b) or b['flags'] & F_H_GUESS):
                out.append(b)          # 연도 가까운 것·OSM 동은 항공으로 못 찾을 때만
    return out

# ── 철거지·공사장의 옛 바닥 (서초 방배·내곡, 마포 아현, 종로 세운 — 맨땅 결에 '확인'으로 잘못 남음):
#    옛 대장 바닥(승인 < 항공 해) 중 그늘 지표가 높은 것(≥0.55)이, 30 m 안 옛 바닥 6개 이상의 그늘 지표 중앙이 0.62 이상인 동네에 있으면 뺌.
#    선 동네는 중앙 0.2~0.45 라 걸리지 않음. 비닐하우스·온실은 원래 그늘이 약해 제외. 30 m 넘는 것도 제외.
CLEAR_KINDS_SKIP = ('greenhouse', 'part')
def cleared_drop(recs, lost, ac):
    cand = [b for b in recs if id(b) not in lost and b['flags'] & F_FP_VW and b['kind'] not in CLEAR_KINDS_SKIP
            and (b['h'] - b['minH']) < 30 and (b['year'] or 0) < AIR_YEAR - 1 and b.get('st') not in WOOD_ST]   # 한옥 골목(익선동)은 둘레가 밝은 마당이라 제외
    for b in cand: b['shade'] = ac.shade(b)
    cand = [b for b in cand if b['shade'] is not None]
    if len(cand) < 6: return []
    tree = shapely.STRtree([b['p'].centroid for b in cand])
    out = []
    for b in cand:
        if b['shade'] < 0.55: continue
        nb = [cand[k] for k in tree.query(b['p'].centroid.buffer(30))]
        if len(nb) < 6: continue
        if float(np.median([n['shade'] for n in nb])) >= 0.62: out.append(b)
    return out

# ── 보안 가림 (용산 미군기지 등: 항공에 가짜 숲·호수를 덮음) → '항공 없음'으로 (대장 건물은 확인 못 한 채 남김, 옛 바닥으로 빼지 않음).
#    150 m 안에 항공 판정한 건물 12개 이상 (기지 건물은 성김), 그중 70% 넘게 못찾음 (가짜 결에 우연히 '확인'되는 것도 있어서), 그 지붕 자리 색 중앙이 짙은 초록(H 45~85, V < 100) — 진짜 숲·동네는 이렇게 몰려 못찾지 않음
#    (용산 -12_-4 못찾음 중앙 V 82 · 은평 북한산 가장자리 116 · 내곡 철거지 135, 2026-12-11)
def masked_area(recs, stats, ac):
    B = [b for b in recs if b['chk'] is not None and not b['flags'] & F_PART]
    if len(B) < 15: return
    # 결(라플라시안·구조 텐서)로 가짜 숲과 진짜 숲을 가르려 했으나 갈리지 않음 (2026-12-11) — 숲 속 군 시설도 가림 대상이라 대장 바닥을 남기는 쪽으로 둠
    miss = np.array([b['ratio'] < air_thr(b) for b in B])
    hsv = np.array([np.median(b['chk']['hsv'], 0) if len(b['chk']['hsv']) else (0, 0, 255) for b in B], float)
    tree = shapely.STRtree([b['p'].centroid for b in B])
    hit = []
    for k, b in enumerate(B):
        if not miss[k]: continue
        nb = tree.query(b['p'].centroid.buffer(150))
        if len(nb) < 12 or miss[nb].mean() < 0.7: continue
        h = np.median(hsv[nb][miss[nb]], 0)
        if 45 <= h[0] <= 85 and h[2] < 100: hit.append(b)
    for b in hit:
        b['chk'] = None; b['ratio'] = None
    stats['masked'] = sum(1 for b in hit if b.get('in'))

# ── 매끈한 면: 8 m 창 안 밝기 표준편차 < 2 가 3,000 m² 넘게 이어진 곳 — 물(한강) 아니면 보안 붓칠 가림(용산 기지·KIST·구의 정수장·당인리 발전소, 2026-12-11).
#    빽빽한 동네·운동장·비닐하우스 들은 안 걸림 (-8_1·-11_-8·-3_4 0%). 붓칠 덩이 경계는 결이 생겨 15 m 닫기 + 구멍 메우기.
#    OSM 물 면 안 = 물, 밖 = 가림 → 가림 안 건물은 '항공 없음' (출처 있는 바닥을 항공으로 판정하지 않음)
#    처음엔 '둘레와 같은 색·결 없음'이면 뺐으나(blank) 서울 전체에서 걸린 15개 중 14개가 가림 속 실제 시설이라 버림 (강동 1_-7 '한강 위 덩어리'도 강변 가림 땅)
def smooth_mask(ac):
    M = ac.M
    g = ac.gray.astype(np.float32)
    k = int(round(8 / M.res)) | 1
    m = cv2.blur(g, (k, k)); sd = np.sqrt(np.maximum(cv2.blur(g * g, (k, k)) - m * m, 0))
    sm = ((sd < 2.0) & M.have).astype(np.uint8)
    sm = cv2.morphologyEx(sm, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(sm, 8)
    keep = np.zeros(n, bool); keep[1:] = st[1:, 4] * M.res * M.res >= 3000
    big = keep[lab].astype(np.uint8)
    if not big.any(): return None
    c = int(round(15 / M.res)) | 1
    big = cv2.morphologyEx(big, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (c, c)))
    # 구멍 메우기: 덩이 안의 5,000 m² 밑 구멍만 (덩이 경계 결). 처음엔 (0,0) 에서 채워 모서리가 가림이면 타일 전체가 '항공 없음'이 됐음 (강서 -28_-7)
    cnt, hier = cv2.findContours(big, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hier is not None:
        for k, hc in enumerate(hier[0]):
            if hc[3] >= 0 and cv2.contourArea(cnt[k]) * M.res * M.res < 5000:
                cv2.drawContours(big, cnt, k, 1, -1)
    return (big > 0) & M.have

def frac_in(ac, mask, p):
    """바닥 p 의 항공 화소 중 mask 안 비율"""
    M = ac.M; H, W = mask.shape
    x0, z0, x1, z1 = p.bounds
    c, r = M.px([x0, x1], [z0, z1])
    c0, c1, r0, r1 = int(max(0, min(c) - 1)), int(min(W, max(c) + 2)), int(max(0, min(r) - 1)), int(min(H, max(r) + 2))
    if c1 - c0 < 2 or r1 - r0 < 2: return 0.0
    m = np.zeros((r1 - r0, c1 - c0), np.uint8)
    for q in (list(p.geoms) if hasattr(p, 'geoms') else [p]):
        if q.is_empty or q.geom_type != 'Polygon': continue
        cc, rr = M.px(*np.asarray(q.exterior.coords).T)
        cv2.fillPoly(m, [np.stack([cc - c0, rr - r0], 1).round().astype(np.int32)], 1)
    sel = m > 0
    return float(mask[r0:r1, c0:c1][sel].mean()) if sel.any() else 0.0

def water_raster(ac, water):
    M = ac.M; H, W = ac.gray.shape
    m = np.zeros((H, W), np.uint8)
    if water is None: return m > 0
    for q in (list(water.geoms) if hasattr(water, 'geoms') else [water]):
        if q.is_empty or q.geom_type != 'Polygon': continue
        cc, rr = M.px(*np.asarray(q.exterior.coords).T)
        cv2.fillPoly(m, [np.stack([cc, rr], 1).round().astype(np.int32)], 1)
        for h in q.interiors:
            cc, rr = M.px(*np.asarray(h.coords).T)
            cv2.fillPoly(m, [np.stack([cc, rr], 1).round().astype(np.int32)], 0)
    return m > 0

def flat_blank(ac, b):
    """바닥 안쪽 항공이 둘레(3~15 m 밖)와 같은 색(Lab 거리 < 6)이고 결이 없음(L 표준편차 < 5) — 지붕이 안 보이는 물 위 면 (여의도 w1441742055: 4.1·4.2)"""
    M = ac.M
    H, W = ac.gray.shape
    x0, z0, x1, z1 = b['p'].bounds
    c, r = M.px([x0 - 16, x1 + 16, x0 - 16, x1 + 16], [z0 - 16, z0 - 16, z1 + 16, z1 + 16])
    c0, c1, r0, r1 = int(max(0, min(c))), int(min(W, max(c) + 1)), int(max(0, min(r))), int(min(H, max(r) + 1))
    if c1 - c0 < 8 or r1 - r0 < 8 or not M.have[r0:r1, c0:c1].all(): return False
    def mask(poly):
        m = np.zeros((r1 - r0, c1 - c0), np.uint8)
        for q in (list(poly.geoms) if hasattr(poly, 'geoms') else [poly]):
            if q.is_empty: continue
            cc, rr = M.px(*np.asarray(q.exterior.coords).T)
            cv2.fillPoly(m, [np.stack([cc - c0, rr - r0], 1).round().astype(np.int32)], 1)
        return m > 0
    mi, mo = mask(b['p'].buffer(-2)), mask(b['p'].buffer(15).difference(b['p'].buffer(3)))
    if mi.sum() < 20 or mo.sum() < 20: return False
    lab = ac.lab[r0:r1, c0:c1].astype(np.float32)
    li, lo = np.median(lab[mi], 0), np.median(lab[mo], 0)
    return float(np.linalg.norm(li - lo)) < 6 and float(lab[mi][:, 0].std()) < 5

def _crop_masks(ac, polys, pad=16):
    M = ac.M; H, W = ac.gray.shape
    x0, z0, x1, z1 = shapely.union_all([q for q in polys if not q.is_empty]).bounds
    c, r = M.px([x0 - pad, x1 + pad, x0 - pad, x1 + pad], [z0 - pad, z0 - pad, z1 + pad, z1 + pad])
    c0, c1, r0, r1 = int(max(0, min(c))), int(min(W, max(c) + 1)), int(max(0, min(r))), int(min(H, max(r) + 1))
    if c1 - c0 < 8 or r1 - r0 < 8 or not M.have[r0:r1, c0:c1].all(): return None
    out = []
    for poly in polys:
        m = np.zeros((r1 - r0, c1 - c0), np.uint8)
        for q in (list(poly.geoms) if hasattr(poly, 'geoms') else [poly]):
            if q.is_empty or q.geom_type != 'Polygon': continue
            cc, rr = M.px(*np.asarray(q.exterior.coords).T)
            cv2.fillPoly(m, [np.stack([cc - c0, rr - r0], 1).round().astype(np.int32)], 1)
        out.append(m > 0)
    return (r0, r1, c0, c1), out

def _band(p, th, d=3.0):
    """바닥을 방위 th(도, 0 = 북, 시계) 쪽으로 d m 민 것 − 바닥 (그 쪽 바깥 띠)"""
    a = math.radians(th)
    return shapely.affinity.translate(p, math.sin(a) * d, -math.cos(a) * d).difference(p.buffer(0.5))

def shadow_dir(ac, recs):
    """이 타일 항공의 그림자 방위: 높이 아는 10 m 넘는 대장 건물들 바깥 띠가 가장 어두운 쪽 (15° 간격)"""
    if getattr(ac, 'sdir', None) is not None: return ac.sdir
    K = [b for b in recs if b['flags'] & (F_H_A16 | F_H_FL) and (b['h'] - b['minH']) >= 10 and 60 <= b['p'].area <= 3000][:150]
    best, bv = None, 0
    L = ac.lab[..., 0].astype(np.float32)
    acc = np.zeros(24); cnt = np.zeros(24)
    for b in K:
        cm = _crop_masks(ac, [_band(b['p'], t * 15) for t in range(24)])
        if cm is None: continue
        (r0, r1, c0, c1), ms = cm
        Lc = L[r0:r1, c0:c1]
        v = np.array([np.median(Lc[m]) if m.sum() >= 6 else np.nan for m in ms])
        if np.isnan(v).any(): continue
        acc += v - np.roll(v, 12); cnt += 1
    ac.sdir = int(np.argmin(acc / np.maximum(1, cnt))) * 15 if cnt.max() >= 10 else None
    return ac.sdir

def roof_evidence(ac, b, sdir):
    """2D 기본도에서 더할 동의 항공 증거: 빈 땅이 아님(안 ↔ 둘레 Lab 거리 ≥ 8) + 그림자(그림자 쪽 띠가 해 쪽 띠보다 L 10 넘게 어두움)"""
    p = b['p']
    cm = _crop_masks(ac, [p.buffer(-1), p.buffer(12).difference(p.buffer(3)), _band(p, sdir), _band(p, sdir + 180)] if sdir is not None else [p.buffer(-1), p.buffer(12).difference(p.buffer(3))])
    if cm is None: return {'blank': True, 'shadow': False}
    (r0, r1, c0, c1), ms = cm
    lab = ac.lab[r0:r1, c0:c1].astype(np.float32)
    if ms[0].sum() < 8 or ms[1].sum() < 8: return {'blank': True, 'shadow': False}
    blank = float(np.linalg.norm(np.median(lab[ms[0]], 0) - np.median(lab[ms[1]], 0))) < 8
    sh = False
    if sdir is not None and ms[2].sum() >= 4 and ms[3].sum() >= 4:
        sh = float(np.median(lab[ms[3]][:, 0]) - np.median(lab[ms[2]][:, 0])) > 10
    # 나무: 이 항공은 초록 색조가 있어 지붕도 초록 기운 9–25. 겨울 나무 갓은 32–35 에 결이 매끈(5×5 밝기 퍼짐 가운데 16),
    #  옥상은 설비로 결이 거칠고(22–45) 방수 칠 초록 지붕은 훨씬 초록(55–94) — 시험 6 타일 66동 (2026-12-11)
    rgb = ac.M.img[r0:r1, c0:c1][ms[0]].astype(np.float32)
    exg = float(np.median(rgb[:, 1] - (rgb[:, 0] + rgb[:, 2]) / 2))
    Lc = lab[..., 0]; mu = cv2.blur(Lc, (5, 5)); sd = np.sqrt(np.maximum(0, cv2.blur(Lc * Lc, (5, 5)) - mu * mu))
    veg = 28 < exg < 50 and float(np.median(sd[ms[0]])) < 20
    # 철거 터·공사장: 둘레가 밝은 맨땅 (cleared_drop 과 같은 그늘 지표) 또는 둘레 3–12 m 의 45% 넘게 모래색(L > 165, b > 138; 고척 공사장 0.57, 집 0.0–0.28)
    shade = ac.shade(b)
    ring = lab[ms[1]]
    sand = float(((ring[:, 0] > 165) & (ring[:, 2] > 138)).mean())
    return {'blank': blank or veg or sand >= 0.45 or (shade is not None and shade >= 0.62), 'shadow': sh}

WEAK_MODE = 'overlap'   # 'drop' = 예전 (못찾은 미연결 바닥 모두 뺌)

def analyse(recs, M, stats, dropped=None, key=None):
    """recs: merge_tile 결과 (타일 밖 겨루기 상대 포함, b['in']) → 이 타일에 낼 건물"""
    ac = AirCheck(M) if M is not None else None
    RES[0] = M.res if M is not None else 0.25
    for b in recs:
        b['chk'] = ac.check(b) if ac else None
        b['ratio'] = b['chk']['ratio'] if b['chk'] is not None else None
    if ac is not None: masked_area(recs, stats, ac)
    # 물 위 OSM 면 + 붓칠 가림 (smooth_mask 설명)
    water = water_of(key) if key else None
    sm = smooth_mask(ac) if ac is not None else None
    wr = water_raster(ac, water) if (ac is not None and water is not None) else None
    onW = set()
    for b in recs:
        p = b['p']
        osmOnly = b['flags'] & F_FP_OSM and not b['flags'] & (F_PART | F_FP_VW) and not b.get('linked') and not b.get('name') and b['flags'] & F_H_GUESS and b.get('rival') is None
        if osmOnly and water is not None and p.intersection(water).area >= 0.6 * p.area:
            # 물 면 안 + (안쪽 항공이 둘레 물과 같음 | 항공 없으면 1,000 m² 넘는 building=yes). 선착장·수상 시설처럼 지붕이 보이면 둠
            #  (처음엔 매끈한 면 마스크로 봤으나 구멍 메우기가 물에 둘러싸인 수상 건물까지 덮어 뚝섬·여의도 선착장 3동을 뺐음)
            if (ac is not None and b['chk'] is not None and flat_blank(ac, b)) or (b['chk'] is None and p.area >= 1000 and b.get('bTag') in ('yes', None)):
                onW.add(id(b)); b['onWater'] = True
                if b.get('in'): stats['onWater'] = stats.get('onWater', 0) + 1
                continue
        if sm is not None and b['chk'] is not None:
            blur = sm & ~wr if wr is not None else sm
            if frac_in(ac, blur, p) >= 0.5:
                b['chk'] = None; b['ratio'] = None
                if b.get('in'): stats['blurred'] = stats.get('blurred', 0) + 1
    # ── 겨루기: OSM 외곽선 ↔ 대장 동들 (merge.py rivals). 항공이 없으면 대장이 이김
    lost = set()
    gids = sorted({b['rival'] for b in recs if b.get('rival') is not None})
    for g in gids:
        O = next(b for b in recs if b.get('rival') == g)
        Vs = [b for b in recs if b.get('groups') and g in b['groups']]
        rems = [b for b in recs if b.get('group') == g]
        sc = [(v['ratio'], v['p'].area) for v in Vs if v['ratio'] is not None]
        vScore = sum(r * a for r, a in sc) / sum(a for _, a in sc) if sc else 0.0
        vOk = any(v['ratio'] is not None and v['ratio'] >= air_thr(v) for v in Vs)
        oR = O['ratio'] or 0.0
        # 재건축 꼴: 새 OSM 탑(30 m+)이 낮은 옛 대장 동 여럿(또는 10년 넘게 옛것)을 덮음 → 옛 동이 마당·그늘 결로 '확인'돼도 탑이 이김 (종로 경희궁자이: 탑 20동 중 10동이 이렇게 사라짐)
        oTall = (O['h'] - O['minH']) >= 30 or (O['fl'] or 0) >= 10
        vMaxH = max((v['h'] - v['minH']) for v in Vs) if Vs else 0
        vOld = Vs and O['year'] and all((v['year'] or 0) and v['year'] < O['year'] - 10 for v in Vs)
        redev = oTall and vMaxH < 0.5 * (O['h'] - O['minH']) and (len(Vs) >= 2 or vOld)
        if ac is not None and (redev or oR >= air_thr(O) and (not vOk or oR >= 1.15 * vScore)):   # 재건축 꼴은 항공 점수와 무관 (기울어진 탑은 점수 낮음; 공사 중이어도 옛 동은 이미 없음)
            for v in Vs:   # 외곽선 안에 절반 넘게 든 대장 동만 짐 (국립중앙박물관 29,120 m² 가 2,599 m² OSM 조각에 통째로 지던 것, 용산 -12_-3)
                if v['p'].intersection(O['p']).area >= 0.5 * v['p'].area: lost.add(id(v))
            for v in rems: lost.add(id(v))
            stats['osmWins'] = stats.get('osmWins', 0) + (1 if O['in'] else 0)
            O['flags'] |= F_REPLACED_REG
        else:
            lost.add(id(O))
            stats['regWins'] = stats.get('regWins', 0) + (1 if O['in'] else 0)
    # ── 겹친 건물 (재건축 단지: 대장에 옛 동이 남고 새 동은 OSM 에만 — 양재 -8_1, 1979년 12층 판상형 ↔ 2020년 31층, 서로 8~33% 겹침):
    #    항공으로 못 찾은 건물이 찾은 건물들에 바닥 15% 넘게 덮이고 그것들보다 옛것이면 뺌 (타워+저층부처럼 둘 다 찾은 겹침은 둠)
    if ac is not None:
        okB = [b for b in recs if id(b) not in lost and not b['flags'] & F_PART and b['ratio'] is not None and b['ratio'] >= air_thr(b)]
        tree = shapely.STRtree([b['p'] for b in okB]) if okB else None
        if tree is not None:
            for b in recs:
                if id(b) in lost or b['flags'] & F_PART or b['ratio'] is None or b['ratio'] >= air_thr(b): continue
                nb = [okB[k] for k in tree.query(b['p'], predicate='intersects')]
                if not nb: continue
                cov = b['p'].intersection(shapely.union_all([n['p'] for n in nb])).area / b['p'].area
                newest = max((n['year'] or 0) for n in nb)
                if cov >= 0.15 and ((b['year'] or 0) <= newest or (b['year'] or 0) == 0):
                    lost.add(id(b)); stats['overlap'] = stats.get('overlap', 0) + (1 if b['in'] else 0)
                    if dropped is not None and b['in']: dropped.append(b)
    if ac is not None:
        for b in redevelop_drop(recs, lost, lambda b: b['ratio'] is not None and b['ratio'] >= air_thr(b)):
            lost.add(id(b)); b['redev'] = True; stats['redevelop'] = stats.get('redevelop', 0) + (1 if b['in'] else 0)
            if dropped is not None and b['in']: dropped.append(b)
    if ac is not None:
        for b in cleared_drop(recs, lost, ac):
            lost.add(id(b)); b['cleared'] = True; stats['cleared'] = stats.get('cleared', 0) + (1 if b['in'] else 0)
            if dropped is not None and b['in']: dropped.append(b)
    for b in recs:
        if id(b) in onW:
            lost.add(id(b))
            if dropped is not None and b.get('in'): dropped.append(b)
    keep = []
    for b in recs:
        if not b.get('in') or id(b) in lost: continue
        chk = b.pop('chk'); f = b['flags']
        # 2D 기본도에서 더한 동: 항공으로 확인된 것만 (가림·항공 없음·못찾음이면 뺌 — 확실한 것만, 메인 2026-12-11)
        if b.get('b2d'):
            ev = roof_evidence(ac, b, shadow_dir(ac, recs)) if (ac is not None and chk is not None and chk['ratio'] >= air_thr(b)) else None
            #  항공 확인 + 빈 땅 아님 + 그림자 (테두리 점수만으로는 철거 터·나무·수영장 10/60 이 남았음, 시험 6 타일 2026-12-11)
            if ev is None or ev['blank'] or not ev['shadow']:
                stats['b2dDrop'] = stats.get('b2dDrop', 0) + 1
                if dropped is not None: dropped.append(b)
                continue
        b['air'] = 0
        if chk is not None:
            ok = chk['ratio'] >= air_thr(b)
            b['air'] = int(min(255, round(chk['ratio'] * 40)))
            if ok:
                f |= F_AIR_OK; stats['airOk'] += 1
            else:
                f |= F_AIR_MISS; stats['airMiss'] += 1
                weak = not b.get('linked') and not (f & F_PART)
                if weak and (b.get('ngiiAdd') or not (f & F_H_A16 or f & F_H_FL)):   # NGII 로 더한 동도 약한 바닥 규칙을 그대로 (메인)
                    if WEAK_MODE == 'drop':
                        stats['droppedWeak'] += 1
                        if dropped is not None: b['flags'] = f; dropped.append(b)
                        continue
                    b['_weak'] = True
            # 지붕 색·모양 (확인된 것만)
            if ok:
                b['roofCol'] = roof_colour(chk['hsv'], chk['lab']); f |= F_ROOF_AIR
                b['shift'] = (chk['dx'], chk['dz'])
                area = b['p'].area
                small = area < 300 and (b['h'] - b['minH']) <= 9.5 and b['fl'] <= 2 and b['kind'] in ('house', 'detached', 'yes', 'villa', 'retail', 'shed', 'garage', 'warehouse', 'church', 'temple', 'hut')
                if small and b['roofCol'] in (RC_RED, RC_DARK, RC_GREY):   # 파랑·초록(방수 칠)은 평지붕에만 (메인 세션 2026-12-11)
                    d = pitched(b, chk)
                    if d is not None and d > (0.28 if b['roofCol'] == RC_GREY else 0.2):
                        r = b['p'].minimum_rotated_rectangle
                        xs, zs = r.exterior.coords.xy
                        e1 = math.hypot(xs[1] - xs[0], zs[1] - zs[0]); e2 = math.hypot(xs[2] - xs[1], zs[2] - zs[1])
                        b['roof'] = ROOF_HIP if max(e1, e2) / max(0.1, min(e1, e2)) < 1.35 else ROOF_GABLE
                        stats['pitched'] += 1
        else:
            stats['airNone'] += 1
        b['flags'] = f
        # 경기장: OSM 외곽선 하나(안쪽 고리 없음)가 그라운드까지 덮어 10 m 덩어리로 섬 (목동 야구장·종합운동장, 양천 -21_-4) →
        #  안쪽(테에서 25 m 안)이 항공에서 잔디·인조잔디(초록)면 관람석 고리만 남김. 고척돔처럼 지붕 덮인 것은 그대로
        if ac is not None and 'stadium' in str(b.get('bTag') or b['kind']) and not b['p'].interiors and b['p'].area >= 6000:
            inner = b['p'].buffer(-25)
            if not inner.is_empty and inner.area >= 0.25 * b['p'].area:
                if ac.green is None:
                    hh, ss = ac.hsv[..., 0].astype(int), ac.hsv[..., 1].astype(int)
                    ac.green = (hh >= 35) & (hh <= 90) & (ss > 50) & ac.M.have
                if frac_in(ac, ac.green, inner) >= 0.3:
                    ring = b['p'].difference(inner)
                    if ring.geom_type == 'Polygon': b['p'] = ring; stats['stadiumRing'] = stats.get('stadiumRing', 0) + 1
        if is_giwa(b):
            b['roofCol'] = RC_GIWA; stats['giwa'] = stats.get('giwa', 0) + 1
            if b.get('roof', ROOF_FLAT) == ROOF_FLAT: b['roof'] = ROOF_HIP   # 표준 한옥 팔작 (rough: 모임 지붕꼴), 항공이 박공으로 본 것은 맞배
            if b['p'].area >= 250 and (b['fl'] or 1) <= 2 and b['p'].area >= 0.8 * b['p'].minimum_rotated_rectangle.area: b['h'] = max(b['h'], trad_height(b) + b['minH'])   # 한 채짜리 큰 전각만
        tag = roof_shape_tag(b.get('roofTag'))
        if tag is not None: b['roof'] = tag
        if b['year'] and b['year'] > AIR_YEAR: f |= F_NEW
        b['flags'] = f
        keep.append(b)
    for b in recs: b.pop('chk', None)
    # 대장 미연결·못찾음 바닥: 남은 다른 건물과 30% 넘게 겹칠 때만 뺌 (새 건물 밑 옛 필지 바닥 — 양재 86 m 타워 자리 13개).
    #  홀로 선 것은 남김: 백사마을·상계 산비탈처럼 무허가·미등재 집이 빽빽한 동네는 지붕 대비가 낮아 못찾음이 많아 수천 동이 지워졌음 (노원 보고 2026-12-11).
    #  철거지·재건축 터의 옛 바닥은 cleared_drop·redevelop_drop 이 먼저 뺌
    #  단, '마을' 안에서만 (40 m 안 미연결 바닥 12개 이상): 서울 전체 무작위 50개를 보니 마을 밖은 주차장·도로·숲 위 유령이 반 (실제 집 ~30%),
    #  백사·상계는 94% 가 12개 이상, 무작위 표본은 대부분 0~6개 (2026-12-11)
    W = [b for b in keep if b.pop('_weak', False)]
    if W:
        solid = [b for b in keep if b not in W]
        tr = shapely.STRtree([b['p'] for b in solid]) if solid else None
        UL = [b['p'].centroid for b in recs if b['flags'] & F_FP_VW and not b.get('linked')]
        utr = shapely.STRtree(UL) if UL else None
        # 재개발로 선 아파트 단지 안이면 마을이 아님 — 아현 -14_-6: 남긴 397 중 무작위 20 의 13 이 새 단지 보도·정원 위 옛 조각
        #  두 번째 표본: 2000 년 무렵 중층 단지 마당에도 남음 → 아파트 동(5 층·15 m 넘는) 무엇이든 40 m 안이면 마을 아님
        #  세 번째: 아현 단지 탑이 OSM 덩어리(part, 50~87 m)라 빠졌음 → 30 m 넘는 것은 무엇이든
        NT = [b['p'] for b in keep if (b['kind'] in ('apartments', 'residential') and (b['h'] - b['minH']) >= 15) or b['h'] >= 30]
        ttr = shapely.STRtree(NT) if NT else None
        gone = set()
        for b in W:
            ov = 0.0
            if tr is not None:
                for n in tr.query(b['p'], predicate='intersects'):
                    ov += b['p'].intersection(solid[int(n)]['p']).area
            village = utr is not None and len(utr.query(b['p'].centroid.buffer(40))) - 1 >= 12 and not (ttr is not None and len(ttr.query(b['p'].buffer(40))))
            if ov >= 0.3 * b['p'].area or not village:
                gone.add(id(b))
                if b.get('in'): stats['droppedWeak'] += 1
                if dropped is not None: dropped.append(b)
            else:
                stats['weakKept'] = stats.get('weakKept', 0) + 1
        keep = [b for b in keep if id(b) not in gone]
    # 맨 바닥(속성 없는 브이월드) 유령: 찻길 위 · 기본도에 없고 항공도 지붕 아님 (bare.py, 거리뷰 대조 2026-12-11)
    BF = {'PART': F_PART, 'FP_VW': F_FP_VW, 'H_A16': F_H_A16, 'H_FL': F_H_FL, 'H_OSM': F_H_OSM}
    if BARE and key: keep = bare.ghosts(keep, key, ac, stats, dropped, BF, roof_evidence, shadow_dir, roof_colour)
    heights.fill(keep, ac, stats)    # 40 m 추정 OSM 탑·10 m 기본값 큰 건물 → 같은 단지·필지 / 그림자 (heights.py)
    if BARE: bare.greenhouses(keep, stats, BF)
    return keep

# ── 손 고침 (에이전트·검토가 항공에서 또렷이 본 것만): data/seoul/rapid/fix/<tile>.json
#  { "drop": ["<src>", …], "h": {"<src>": 45.0}, "kind": {"<src>": "apartments"},
#    "add": [{"ring": [[x, z], …], "h": 9, "kind": "house", "why": "항공에 있고 자료에 없음"}], "note": "…" }
#  src = 브이월드 GIS건물통합식별번호 또는 OSM id (w123 / r45) — find.py 로 찾음. add 는 F_ADDED_AIR | F_H_GUESS (inferred)
FIX = os.path.join(DATA, 'fix')
def apply_fix(key, recs, stats):
    f = os.path.join(FIX, f'{key}.json')
    if not os.path.exists(f): return recs
    fx = json.load(open(f, encoding='utf8'))
    drop = set(fx.get('drop', [])); hs = fx.get('h', {}); ks = fx.get('kind', {})
    out = []
    for b in recs:
        if b['src'] in drop: stats['fixDrop'] = stats.get('fixDrop', 0) + 1; continue
        if b['src'] in hs: b['h'] = float(hs[b['src']]); b['flags'] = (b['flags'] & ~(F_H_A16 | F_H_FL | F_H_OSM | F_H_GUESS)) | F_H_GUESS
        if b['src'] in ks: b['kind'] = ks[b['src']]
        out.append(b)
    for a in fx.get('add', []):
        p = Polygon(a['ring'])
        if not p.is_valid or p.area < 5: continue
        c = p.centroid
        out.append({'p': p, 'cx': c.x, 'cz': c.y, 'h': float(a.get('h', 7)), 'minH': 0.0, 'kind': a.get('kind', 'yes'), 'fl': int(a.get('fl', 0)), 'name': a.get('name'),
                    'year': 0, 'use': None, 'st': None, 'flags': F_ROUGH | F_ADDED_AIR | F_H_GUESS, 'src': f"fix:{key}:{len(out)}", 'osm': [], 'roofCol': int(a.get('roofCol', 0)), 'roof': int(a.get('roof', 0))})
        stats['fixAdd'] = stats.get('fixAdd', 0) + 1
    return out

# ── 이진 타일 쓰기 (rapidBuildings.ts parseTile 과 같은 형식)
def simplify(p):
    q = p.simplify(0.15, preserve_topology=True)
    return q if isinstance(q, Polygon) and q.area > 0 else p

# ── 안쪽 고리(중정·경기장 그라운드) 쪼개기: 화면 쪽(rapidBuildings.ts → 칸 건물 RawB)은 바깥 고리만 그려 구멍이 메워짐
#    (목동종합운동장·올림픽 주경기장이 꽉 찬 덩어리로 섰음, 양천 보고 2026-12-11) → 구멍 중심을 지나는 선으로 잘라 구멍 없는 조각 여럿으로.
#    조각마다 꼭짓점 평균(화면이 칸을 고르는 점)이 이 타일 안이어야 함 — 아니면 그대로 둠
def split_holes(p, depth=0):
    if not p.interiors or depth > 8: return [p]
    hc = Polygon(p.interiors[0]).centroid
    x0, z0, x1, z1 = p.bounds
    line = LineString([(hc.x, z0 - 1), (hc.x, z1 + 1)]) if (x1 - x0) >= (z1 - z0) else LineString([(x0 - 1, hc.y), (x1 + 1, hc.y)])
    try: parts = [g for g in shapely.ops.split(p, line).geoms if g.geom_type == 'Polygon' and g.area > 0.5]
    except Exception: return [p]
    if len(parts) < 2: return [p]
    out = []
    for g in parts: out += split_holes(g, depth + 1)
    return out

def split_hole_recs(key, recs, stats):
    i, j = map(int, key.split('_'))
    out = []
    for b in recs:
        p = b['p']
        if p.geom_type != 'Polygon' or not p.interiors or max(Polygon(h).area for h in p.interiors) < 20:
            out.append(b); continue
        pieces = split_holes(p)
        def vin(g):
            co = np.asarray(g.exterior.coords)[:-1]; mx, mz = co.mean(0)
            return i * 1000 <= mx < (i + 1) * 1000 and j * 1000 <= mz < (j + 1) * 1000
        if len(pieces) < 2 or any(g.interiors for g in pieces) or not all(vin(g) for g in pieces):
            out.append(b); continue
        stats['holeSplit'] = stats.get('holeSplit', 0) + 1
        for g in pieces: out.append({**b, 'p': g})
    return out

def write_tile(key, recs, out_dir=OUT):
    i, j = map(int, key.split('_'))
    ox, oz = i * 1000 + 500, j * 1000 + 500
    rings, ringStart, verts, vertStart = [], [0], [], [0]
    names, nameIx = [], {}
    n = len(recs)
    hs, mins, flags, years = np.zeros(n, np.uint16), np.zeros(n, np.uint16), np.zeros(n, np.uint16), np.zeros(n, np.uint16)
    small = np.zeros((n, 8), np.uint8)
    nm = np.full(n, -1, np.int32)
    for k, b in enumerate(recs):
        p = simplify(b['p'])
        for ring in [p.exterior, *p.interiors]:
            co = np.asarray(ring.coords)[:-1]
            # 바깥 고리 반시계(지도 x-z, z 남쪽) 맞춤은 런타임이 함
            q = np.round((co - [ox, oz]) / Q).astype(np.int32)
            q = np.clip(q, -32767, 32767).astype(np.int16)
            verts.append(q); vertStart.append(vertStart[-1] + len(q))
        ringStart.append(vertStart.__len__() - 1)
        hs[k] = min(65535, int(round(b['h'] * 10))); mins[k] = min(65535, int(round(b['minH'] * 10)))
        flags[k] = b['flags'] & 0xFFFF; years[k] = b['year'] or 0
        small[k] = [KIND_IX.get(b['kind'], 0), b.get('fc', 0), min(255, b['fl'] or 0), b.get('roof', 0), b.get('roofCol', 0), b.get('air', 0), b.get('added', 0), b.get('hs', 0)]   # small[7] 높이 출처: 1 = NGII 층수
        if b.get('name'):
            s = b['name']
            if s not in nameIx: nameIx[s] = len(names); names.append(s)
            nm[k] = nameIx[s]
    V = np.concatenate(verts) if verts else np.zeros((0, 2), np.int16)
    sb = json.dumps(names, ensure_ascii=False).encode('utf8')
    nRings = len(vertStart) - 1
    parts = [struct.pack('<IHHiiIIII', 0x444C4253, VERSION, 0, ox, oz, n, nRings, len(V), len(sb))]
    def pad(b): return b + b'\0' * ((-len(b)) % 4)
    parts.append(np.asarray(ringStart, np.uint32).tobytes())
    parts.append(np.asarray(vertStart, np.uint32).tobytes())
    parts.append(pad(V.astype('<i2').tobytes()))
    parts.append(pad(hs.tobytes())); parts.append(pad(mins.tobytes())); parts.append(pad(flags.tobytes())); parts.append(pad(years.tobytes()))
    parts.append(small.tobytes()); parts.append(nm.astype('<i4').tobytes()); parts.append(pad(sb))
    os.makedirs(out_dir, exist_ok=True)
    data = b''.join(parts)
    tmp = os.path.join(out_dir, f'{key}.bin.tmp')
    open(tmp, 'wb').write(data); os.replace(tmp, os.path.join(out_dir, f'{key}.bin'))
    return len(data)

def run_tile(key, level=14, use_air=True, fetch=False, out_dir=OUT, dropped=None, write=True):
    t0 = time.time()
    recs, mst = merge_tile(key)
    stats = {'tile': key, 'merge': mst, 'n0': len(recs), 'airOk': 0, 'airMiss': 0, 'airNone': 0, 'droppedWeak': 0, 'pitched': 0}
    M = None
    if use_air:
        i, j = map(int, key.split('_'))
        x0, z0, x1, z1 = i * 1000, j * 1000, (i + 1) * 1000, (j + 1) * 1000
        # 타일 밖으로 뻗은 건물·기울어진 지붕 몫 여유
        if fetch: air.fetch(level, x0 - 80, z0 - 80, x1 + 80, z1 + 80, verbose=False)
        M = air.Mosaic(level, x0 - 80, z0 - 80, x1 + 80, z1 + 80, fetch=False)
        if not M.have.any(): M = None
    recs = analyse(recs, M, stats, dropped, key)
    recs = apply_fix(key, recs, stats)
    for b in recs: b['fc'] = facade_class(b)
    by = lambda bit: sum(1 for b in recs if b['flags'] & bit)
    stats.update({'n': len(recs), 'hA16': by(F_H_A16), 'hFloors': by(F_H_FL), 'hOsm': by(F_H_OSM), 'hGuess': by(F_H_GUESS), 'fpVw': by(F_FP_VW), 'fpOsm': by(F_FP_OSM),
                  'parts': by(F_PART), 'remain': by(F_REMAIN), 'new': by(F_NEW), 'regH': sum(1 for b in recs if b.get('reg') == 'h'), 'regLink': sum(1 for b in recs if b.get('reg') == 'link'), 'added2d': sum(1 for b in recs if b.get('b2d')), 'greenhouse': stats.get('greenhouse', 0), 'ngiiFl': stats['merge'].get('ngiiFl', 0), 'ngiiAdd': stats['merge'].get('ngiiAdd', 0), 'ngiiKind': stats['merge'].get('ngiiKind', 0), 'level': level if M is not None else None,
                  'roofCols': np.bincount([b.get('roofCol', 0) for b in recs], minlength=7).tolist() if recs else [0] * 7, 'sec': round(time.time() - t0, 1)})
    recs = split_hole_recs(key, recs, stats)
    if not write: return stats, recs
    stats['bytes'] = write_tile(key, recs, out_dir)
    os.makedirs(STATS, exist_ok=True)
    json.dump(stats, open(os.path.join(STATS, f'{key}.json'), 'w', encoding='utf8'), ensure_ascii=False)
    return stats, recs

if __name__ == '__main__':
    a = sys.argv[1:]
    lv = int(a[a.index('--level') + 1]) if '--level' in a else 14
    keys = [x for x in a if '_' in x and not x.startswith('--')]
    for k in keys:
        st, _ = run_tile(k, lv, use_air='--no-air' not in a, fetch='--fetch' in a)
        print(json.dumps({kk: st[kk] for kk in ('tile', 'n0', 'n', 'airOk', 'airMiss', 'airNone', 'droppedWeak', 'pitched', 'hA16', 'hFloors', 'hOsm', 'hGuess', 'roofCols', 'bytes', 'sec')}))
