# HD 차로 사슬 → 주행 띠 노선표 (hdroads 세션, 메인 심사 2026-12-12: "도로는 1.2 m 주행 띠로만 판정")
#  python -I drive-routes.py <blocks dir> <out routes.json> --circle cx,cz,r [--core core.json] [--mode all|repr] [--min 30]
#  · HD A2 차로 링크를 끝↔시작(≤ 1 m, 방향 이어짐)으로 이어 사슬. 교차로 안 링크(LinkType 1)는 가장 곧게 이어지는 것 하나로 건넘
#  · mode repr: 방향별 찻길마다 중앙선 쪽 차로(LaneNo 1) + 가장자리 차로(오른쪽 3.5 m 에 같은 방향 차로 없음)만 — mode all: 모든 차로
#  · 시험판 원 가장자리 15 m 와 복제 핵심부(R + 2) 안은 자름. min m 보다 짧은 사슬은 버림
#  결과 = rv-drive 형식 { routes: [ { tag, pts: [[x, z] …], note } ] } (차로 가운데, 가는 방향)
import sys, os, json, math, argparse, collections
import numpy as np
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from batch import load, blocks
from common import cumlen, resample


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--circle', required=True)
    ap.add_argument('--core'); ap.add_argument('--mode', default='repr'); ap.add_argument('--min', type=float, default=30)
    a = ap.parse_args()
    cx, cz, R = map(float, a.circle.split(','))
    core = json.load(open(a.core, encoding='utf8')) if a.core else None
    seen = set(); A = []
    for n in blocks(a.src):
        for e in load(f'{a.src}/{n}', 'A2'):
            if e['kind'] != 'line' or e['id'] in seen:
                continue
            seen.add(e['id'])
            P = e['parts'][0][:, [0, 2]]
            if len(P) < 2 or cumlen(P)[-1] < 0.5:
                continue
            A.append(dict(id=e['id'], P=P, lt=e['attr'].get('LinkType', ''), lane=e['attr'].get('LaneNo', ''), road=e['attr'].get('RoadNo', '')))
    ok = lambda x, z: math.hypot(x - cx, z - cz) < R - 15 and not (core and math.hypot(x - core['cx'], z - core['cz']) < core['R'] + 2)
    A = [e for e in A if any(ok(*p) for p in e['P'][[0, len(e['P']) // 2, -1]])]
    n = len(A)
    tan = lambda P, end: (lambda v: v / (np.linalg.norm(v) + 1e-9))(P[-1] - P[-2] if end else P[1] - P[0])
    # 가장자리 차로: 링크 가운데에서 오른쪽(진행 방향 기준, 우측 통행) 3.5 m 에 같은 방향 차로 링크가 없음
    S = []; SI = []; SD = []
    for i, e in enumerate(A):
        s, _ = resample(e['P'], 2.0)
        d = np.gradient(s, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        S.append(s); SI.append(np.full(len(s), i)); SD.append(d)
    S = np.vstack(S); SI = np.concatenate(SI); SD = np.vstack(SD); KS = cKDTree(S)

    def edge_lane(e):
        P = e['P']; m = len(P) // 2
        k = max(1, min(m, len(P) - 1)); v = P[k] - P[k - 1]; v /= np.linalg.norm(v) + 1e-9
        mid = (P[k] + P[k - 1]) / 2; right = np.array([-v[1], v[0]])      # 지도 x 오른쪽·z 남쪽: 진행 (vx, vz) 의 오른쪽 = (−vz, vx)
        q = mid + right * 3.5
        for j in KS.query_ball_point(q, 1.5):
            if SD[j] @ v > 0.9 and A[SI[j]]['lt'] != '1':
                return False
        return True
    if a.mode == 'repr':
        pick = [i for i, e in enumerate(A) if e['lt'] in ('6', '4') and (e['lane'] == '1' or edge_lane(e))]
    else:
        pick = [i for i, e in enumerate(A) if e['lt'] in ('6', '4')]
    pickset = set(pick)
    starts = cKDTree(np.array([e['P'][0] for e in A]))
    def succ(i, allow_junction):
        e = A[i]; p = e['P'][-1]; t = tan(e['P'], True); best = None
        for j in starts.query_ball_point(p, 1.0):
            if j == i:
                continue
            f = A[j]
            if f['lt'] == '1' and not allow_junction:
                continue
            if f['lt'] != '1' and j not in pickset:
                continue
            c = float(tan(f['P'], False) @ t)
            if c > 0.5 and (best is None or c > best[0]):
                best = (c, j)
        return best[1] if best else None
    has_pred = set()
    nxt = {}
    for i in pick:
        j = succ(i, True)
        if j is None:
            continue
        if A[j]['lt'] == '1':          # 교차로 안: 건너 다음 고른 차로로 이어지면만
            k = succ(j, False)
            if k is None:
                continue
            nxt[i] = (j, k); has_pred.add(k)
        else:
            nxt[i] = (None, j); has_pred.add(j)
    routes = []; used = set()
    for i in pick:
        if i in has_pred or i in used:
            continue
        seq = [i]; used.add(i)
        while seq[-1] in nxt:
            jx, k = nxt[seq[-1]]
            if k in used:
                break
            if jx is not None:
                seq.append(jx)
            seq.append(k); used.add(k)
        P = np.vstack([A[q]['P'] if t == 0 else A[q]['P'][1:] for t, q in enumerate(seq)])
        # 원 가장자리·핵심부 안 잘라 조각으로
        keep = np.array([ok(x, z) for x, z in P])
        k = 0
        while k < len(P):
            if not keep[k]:
                k += 1; continue
            m = k
            while m + 1 < len(P) and keep[m + 1]:
                m += 1
            Q = P[k:m + 1]
            if len(Q) >= 2 and cumlen(Q)[-1] >= a.min:
                routes.append(dict(pts=[[round(float(x), 2), round(float(z), 2)] for x, z in resample(Q, 2.0)[0]],
                                   km=round(float(cumlen(Q)[-1]) / 1000, 3), lanes=[A[q]['lane'] for q in seq if A[q]['lt'] != '1'][:3], road=A[seq[0]]['road'], first=A[seq[0]]['id']))
            k = m + 1
    # 회로(사슬 고리)로 남은 것
    for i in pick:
        if i not in used:
            Q = A[i]['P']
            if all(ok(x, z) for x, z in Q) and cumlen(Q)[-1] >= a.min:
                routes.append(dict(pts=[[round(float(x), 2), round(float(z), 2)] for x, z in resample(Q, 2.0)[0]], km=round(float(cumlen(Q)[-1]) / 1000, 3), lanes=[A[i]['lane']], road=A[i]['road'], first=A[i]['id']))
    routes.sort(key=lambda r: -r['km'])
    for k, r in enumerate(routes):
        r['tag'] = f"L{k:03d}"; r['note'] = f"road {r['road']} lane {','.join(r['lanes'])} {r['km']} km {r['first']}"
    json.dump(dict(mode=a.mode, circle=a.circle, routes=routes), open(a.out, 'w', encoding='utf8'), ensure_ascii=False)
    km = sum(r['km'] for r in routes)
    print(json.dumps(dict(mode=a.mode, links=n, picked=len(pick), routes=len(routes), km=round(km, 1), frames_5m=int(km * 1000 / 5) + len(routes))))


if __name__ == '__main__':
    main()
