# 대표 표본 주행 노선 12 개 고르기 (hdroads 세션, 메인 2026-12-12): 종류별로 HD 차로 링크(A2)에서 자동으로 골라 노선표를 씀
#  python -I pick-routes.py <blocks dir> <out routes.json> --circle cx,cz,r --core core.json
#  종류: 큰길 직선 2 (버스차로 1 포함) · 큰 교차로 직진 1·좌회전 1 · T 자 교차로 1 · 차로 줄거나 늚 1 · 굽은 길 1 · 골목·좁은 길 2 (OSM 길, HD 없음)
#        · 다리·고가 1 · 지하차도·램프 1 · 시험판 경계 넘어 OSM 으로 1
#  프레임: 10 m 마다, 교차로 링크(LinkType 1) ±40 m 안은 5 m. 노선마다 frames [{d,x,z,bearing}] + 이유
import sys, os, json, math, argparse, collections, urllib.request
import numpy as np
from scipy.spatial import cKDTree
import shapely
from shapely.geometry import Polygon
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from batch import load, blocks, fix
from common import cumlen, resample


def unit(v):
    return v / (np.linalg.norm(v) + 1e-9)


def hdg(v):
    return math.degrees(math.atan2(v[0], -v[1])) % 360


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--circle', required=True); ap.add_argument('--core')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    cx, cz, R = map(float, a.circle.split(','))
    core = json.load(open(a.core, encoding='utf8')) if a.core else None
    incore = lambda p: core is not None and math.hypot(p[0] - core['cx'], p[1] - core['cz']) < core['R'] + 5
    inside = lambda p: math.hypot(p[0] - cx, p[1] - cz) < R - 15
    seen = set(); A = []; A3b = []; A3t = []
    for n in blocks(a.src):
        for e in load(f'{a.src}/{n}', 'A2'):
            if e['kind'] != 'line' or e['id'] in seen:
                continue
            seen.add(e['id']); P = e['parts'][0][:, [0, 2]]
            if len(P) >= 2 and cumlen(P)[-1] > 0.5:
                A.append(dict(id=e['id'], P=P, L=float(cumlen(P)[-1]), lt=e['attr'].get('LinkType', ''), lane=e['attr'].get('LaneNo', ''), road=e['attr'].get('RoadNo', '')))
        for e in load(f'{a.src}/{n}', 'A3'):
            if e['kind'] == 'poly' and e['attr'].get('Kind') == '1' and len(e['parts'][0]) >= 4:
                rt = e['attr'].get('RoadType'); pg = fix(Polygon(e['parts'][0][:, [0, 2]]))
                if rt in ('3', '5'): A3b.append(pg)
                if rt in ('2', '4'): A3t.append(pg)
    bridge = shapely.union_all(A3b) if A3b else None; tunnel = shapely.union_all(A3t) if A3t else None
    n = len(A)
    S0 = cKDTree(np.array([e['P'][0] for e in A])); S1 = cKDTree(np.array([e['P'][-1] for e in A]))
    tin = lambda e: unit(e['P'][1] - e['P'][0]); tout = lambda e: unit(e['P'][-1] - e['P'][-2])

    def nxt(i, want=None):
        best = None
        for j in S0.query_ball_point(A[i]['P'][-1], 1.0):
            if j == i: continue
            c = float(tin(A[j]) @ tout(A[i]))
            if want is not None and A[j]['lt'] == '1' and j != want: continue
            if c > 0.3 and (best is None or c > best[0]): best = (c, j)
        return best[1] if best else None

    def prv(i):
        best = None
        for j in S1.query_ball_point(A[i]['P'][0], 1.0):
            if j == i: continue
            c = float(tout(A[j]) @ tin(A[i]))
            if c > 0.3 and (best is None or c > best[0]): best = (c, j)
        return best[1] if best else None

    def grow(i, back, fwd):
        """링크 i 에서 뒤로 back m, 앞으로 fwd m (가장 곧게 이어지는 것)"""
        seq = [i]; L = 0
        while L < back:
            j = prv(seq[0])
            if j is None or j in seq: break
            seq.insert(0, j); L += A[j]['L']
        L = 0
        while L < fwd:
            j = nxt(seq[-1])
            if j is None or j in seq: break
            seq.append(j); L += A[j]['L']
        return seq

    def poly(seq):
        return np.vstack([A[q]['P'] if k == 0 else A[q]['P'][1:] for k, q in enumerate(seq)])

    def clip(P, allow_out=False, need=450):
        """시험판 안(allow_out 이면 밖도)·핵심부 밖인 가장 긴 조각 (need m 넘으면), 없으면 None"""
        okk = np.array([(allow_out or inside(p)) and not incore(p) for p in P])
        best = None; k = 0
        while k < len(P):
            if not okk[k]: k += 1; continue
            m = k
            while m + 1 < len(P) and okk[m + 1]: m += 1
            if m > k and (best is None or cumlen(P[k:m + 1])[-1] > cumlen(best)[-1]): best = P[k:m + 1]
            k = m + 1
        return best if best is not None and cumlen(best)[-1] >= need else None

    junc = [i for i, e in enumerate(A) if e['lt'] == '1']
    JP = np.array([A[i]['P'][len(A[i]['P']) // 2] for i in junc]); KJ = cKDTree(JP)
    routes = []; used_xy = []

    def far_from_used(P, d=250):
        return all(cKDTree(u).query(P[::5])[0].min() > d for u in used_xy)

    def add(kind, why, seq, P=None, allow_out=False):
        P = poly(seq) if P is None else P
        L = cumlen(P)
        if L[-1] > 1000:     # 1 km 로 자름 (교차로가 가운데에 오게는 호출 쪽에서)
            k = np.searchsorted(L, 1000); P = P[:k + 1]
        routes.append(dict(kind=kind, why=why, pts=P, ids=[A[q]['id'] for q in seq][:6]))
        used_xy.append(P)

    # 1) 교차로: 크기(±40 m 안 교차로 링크 수), 갈래 수(들어오는 방향 묶음)
    jinfo = []
    for k, i in enumerate(junc):
        e = A[i]; m = JP[k]
        if not inside(m) or incore(m): continue
        near = [junc[q] for q in KJ.query_ball_point(m, 40)]
        dirs = sorted({round(hdg(tin(A[q])) / 45) % 8 for q in near})
        turn = (hdg(tout(e)) - hdg(tin(e)) + 540) % 360 - 180     # − 왼쪽 (지도 z 남쪽이라 방위는 시계 방향)
        jinfo.append(dict(i=i, m=m, size=len(near), arms=len(dirs), turn=turn))

    def through(jd, kind, why):
        seq = grow(jd['i'], 450, 450); P = clip(poly(seq))
        if P is None or not far_from_used(P): return False
        mj = A[jd['i']]['P'][len(A[jd['i']]['P']) // 2]
        if np.hypot(*(P - mj).T).min() > 5: return False      # 교차로가 잘려 나감
        # 교차로가 가운데: 앞뒤 450 m 씩
        add(kind, why.format(size=jd['size'], turn=round(jd['turn'])), seq, P); return True
    big = sorted(jinfo, key=lambda d: -d['size'])
    for jd in big:
        if abs(jd['turn']) < 8 and through(jd, 'junction-straight', '큰 교차로 직진 통과 (±40 m 안 교차로 링크 {size} 개)'): break
    for jd in big:
        if -120 < jd['turn'] < -60 and through(jd, 'junction-left', '큰 교차로 좌회전 ({turn}°, 교차로 링크 {size} 개)'): break
    # T 자: 방향 묶음 3 (들어오는 방향 6 칸 = 3 갈래 × 양방향)
    for jd in sorted(jinfo, key=lambda d: -d['size']):
        if jd['size'] >= 4 and abs(jd['turn']) < 10:
            near = [junc[q] for q in KJ.query_ball_point(jd['m'], 40)]
            arms = {round(hdg(tout(A[q])) / 90) % 4 for q in near} | {round(hdg(tin(A[q])) / 90) % 4 for q in near}
            if len(arms) == 3 and through(jd, 'junction-T', 'T 자 교차로 (갈래 3) 직진 통과'): break
    # 2) 큰길 직선: 일반 링크만 700 m+, 방향 변화 < 10°, 버스 링크(LinkType 4) 하나·일반 하나
    def straight(bus):
        cands = [i for i, e in enumerate(A) if (e['lt'] == '4') == bus and e['lt'] in ('4', '6') and inside(e['P'][0]) and not incore(e['P'][0])]
        cands.sort(key=lambda i: -A[i]['L'])
        for i in cands[:400]:
            seq = grow(i, 400, 400)
            if any(A[q]['lt'] == '1' for q in seq):
                # 교차로를 넘으면 그 앞까지만
                pass
            P = clip(poly(seq), need=500)
            if P is None: continue
            h = [hdg(unit(P[k + 1] - P[k])) for k in range(0, len(P) - 1, max(1, len(P) // 20))]
            spread = max(abs((x - h[0] + 540) % 360 - 180) for x in h)
            if spread < 15 and far_from_used(P):
                add('straight-bus' if bus else 'straight', ('큰길 직선, 버스전용차로 링크 위' if bus else '큰길 직선') + f' (방향 변화 {spread:.0f}°)', seq, P); return
    straight(True); straight(False)
    # 3) 굽은 길: 교차로 없이 300–700 m 에 방향 45–120° 바뀜
    for i in sorted(range(n), key=lambda i: -A[i]['L'])[:600]:
        if A[i]['lt'] not in ('6', '4') or not inside(A[i]['P'][0]): continue
        seq = grow(i, 300, 300)
        if any(A[q]['lt'] == '1' for q in seq): continue
        P = clip(poly(seq), need=400)
        if P is None or len(P) < 12: continue
        turn = abs((hdg(unit(P[-1] - P[-6])) - hdg(unit(P[5] - P[0])) + 540) % 360 - 180)
        if 35 < turn < 150 and far_from_used(P):
            add('curve', f'굽은 길 (교차로 없이 방향 {turn:.0f}° 바뀜)', seq, P); break
    # 4) 차로 수 바뀜: 링크 끝↔다음 링크 시작에서 같은 방향 나란한 차로 수 (12 m 옆) 가 달라짐
    LS = []; LI = []; LD = []
    for i, e in enumerate(A):
        if e['lt'] == '1': continue
        s, _ = resample(e['P'], 4.0); d = np.gradient(s, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        LS.append(s); LI.append(np.full(len(s), i)); LD.append(d)
    LS = np.vstack(LS); LI = np.concatenate(LI); LD = np.vstack(LD); KL = cKDTree(LS)
    def lanes_at(p, v):
        return len({LI[k] for k in KL.query_ball_point(p, 12) if LD[k] @ v > 0.9 and abs(float((LS[k] - p) @ v)) < 3})
    for i in sorted(range(n), key=lambda i: -A[i]['L']):
        e = A[i]
        if e['lt'] != '6' or not inside(e['P'][-1]) or incore(e['P'][-1]): continue
        j = nxt(i)
        if j is None or A[j]['lt'] == '1': continue
        p0 = e['P'][-1] - tout(e) * 30; p1 = A[j]['P'][0] + tin(A[j]) * 30
        n0, n1 = lanes_at(p0, tout(e)), lanes_at(p1, tin(A[j]))
        if n0 != n1 and n0 >= 2 and n1 >= 2:
            seq = grow(i, 350, 350); P = clip(poly(seq))
            if P is not None and far_from_used(P):
                add('lane-change', f'차로 수 바뀜 ({n0} → {n1}, 30 m 앞뒤)', seq, P); break
    # 5) 다리·고가, 지하차도·램프: A3 안 100 m 넘게 지남
    def through_poly(pg, kind, why):
        if pg is None: return
        shapely.prepare(pg)
        for i in sorted(range(n), key=lambda i: -A[i]['L']):
            e = A[i]
            if e['lt'] not in ('6', '4'): continue
            s, _ = resample(e['P'], 5.0)
            inn = shapely.contains_xy(pg, s[:, 0], s[:, 1])
            if inn.sum() * 5 < 60 or not inside(s[inn][0]) or incore(s[inn][0]): continue
            seq = grow(i, 350, 350); P = clip(poly(seq), need=400)
            if P is not None and len(shapely.contains_xy(pg, P[:, 0], P[:, 1]).nonzero()[0]) > 3 and far_from_used(P, 150):
                add(kind, why + f' (링크 {e["id"]} 의 {inn.sum() * 5} m 가 A3 안)', seq, P); return
    through_poly(bridge, 'bridge', '다리·고가 (A3 교량 3·고가 5)')
    through_poly(tunnel, 'underpass', '지하차도·램프 (A3 터널 2·지하차도 4)')
    # 6) 시험판 경계 넘어 OSM 으로: 원 가장자리를 바깥으로 지나는 일반 링크, 안 500 m + 밖 300 m
    for i in sorted(range(n), key=lambda i: -A[i]['L']):
        e = A[i]
        if e['lt'] != '6': continue
        d0, d1 = math.hypot(*(e['P'][0] - [cx, cz])), math.hypot(*(e['P'][-1] - [cx, cz]))
        if not (d0 < R < d1): continue
        seq = grow(i, 500, 300); P = clip(poly(seq), True, 600)
        if P is not None and any(not inside(p) for p in P) and far_from_used(P):
            add('boundary', f'시험판 경계(r {R:.0f} m) 를 넘어 OSM 길로 (안 → 밖)', seq, P, True); break
    # 7) 골목·좁은 길 2: OSM residential·service·unclassified 중 HD 차로 링크에서 12 m 넘게 떨어진 것, 400 m+ 이어진 것
    KA = cKDTree(LS)
    got = 0; cand = []
    for ci in range(math.floor((cx - R) / 200), math.floor((cx + R) / 200) + 1):
        for cj in range(math.floor((cz - R) / 200), math.floor((cz + R) / 200) + 1):
            if math.hypot((ci + 0.5) * 200 - cx, (cj + 0.5) * 200 - cz) > R - 150: continue
            try:
                raw = json.load(urllib.request.urlopen(f'http://localhost:5173/api/seoul/chunk?cx={ci}&cz={cj}', timeout=20))
            except Exception:
                continue
            for r in raw.get('r', []):
                kind, w, pts = r[0], r[1], r[2]
                if kind not in ('residential', 'unclassified', 'living_street'): continue   # service = 주차장·건물 진입로 (R11 이 경사로 안으로 들어갔음)
                P = np.array(pts, float).reshape(-1, 2)
                if len(P) < 2 or cumlen(P)[-1] < 150: continue
                s, _ = resample(P, 5.0)
                dd, _ = KA.query(s)
                if (dd > 12).mean() > 0.9 and clip(s, need=150) is not None: cand.append((cumlen(P)[-1], kind, w, P))
    cand.sort(key=lambda c: -c[0])
    for L, kind, w, P in cand:
        if far_from_used(P, 300):
            routes.append(dict(kind='narrow', why=f'골목·좁은 길 (OSM {kind} {w} m, HD 차로 없음 — 1:5,000 도로경계면 찻길, 보도 이음·골목 입구)', pts=P[:np.searchsorted(cumlen(P), 1000) + 1], ids=[]))
            used_xy.append(P); got += 1
            if got == 2: break
    # 프레임: 10 m, 교차로 링크 ±40 m 안 5 m
    JALL = cKDTree(np.vstack([resample(A[i]['P'], 2.0)[0] for i in junc])) if junc else None
    out = []
    for k, r in enumerate(routes):
        P = np.asarray(r['pts'], float); L = cumlen(P)
        def at(d):
            d = min(max(d, 0), L[-1]); return np.array([np.interp(d, L, P[:, 0]), np.interp(d, L, P[:, 1])])
        fr = []; d = 0.0
        while d <= L[-1] + 1e-6:
            p = at(d); q = at(d + 12)
            if np.hypot(*(q - p)) < 1: q = p + (p - at(d - 2)) * 6
            fr.append(dict(d=round(d, 1), x=round(float(p[0]), 2), z=round(float(p[1]), 2), bearing=round(hdg(q - p), 1)))
            nearj = JALL is not None and len(JALL.query_ball_point(at(d + 5), 40)) > 0
            d += 5 if nearj else 10
        tag = f"R{k + 1:02d}-{r['kind']}"
        out.append(dict(tag=tag, kind=r['kind'], why=r['why'], km=round(float(L[-1]) / 1000, 2), ids=r['ids'], pts=[[round(float(x), 2), round(float(z), 2)] for x, z in P[::max(1, len(P) // 200)]], frames=fr, note=r['why']))
    json.dump(dict(circle=a.circle, routes=out), open(a.out, 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    for r in out:
        print(r['tag'], r['km'], 'km', len(r['frames']), 'frames |', r['why'])
    print('total frames', sum(len(r['frames']) for r in out))


if __name__ == '__main__':
    main()
