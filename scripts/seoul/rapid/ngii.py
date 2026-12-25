# 국토지리정보원 1:5,000 연속수치지도 (서울, 사용자가 받음 2026-12-11) 건물 N3A_B0010000 → 1 km 타일
#  원본: data/seoul/src/ngii/contin5000/x_N3A_B0010000/*.shp|dbf (EPSG:5179, DBF cp949) — 이 PC 에만, 라이선스 미확인 (메인)
#  결과: data/seoul/rapid/ngii/<tx_tz>.ndjson  {"r": [[x,z,…], 구멍…], "fl": 층수, "nm": 이름, "an": 주기('103동'), "k": KIND, "s": SERV, "bj": 법정동, "fm": FMTA, "id": UFID}
#  python scripts/seoul/rapid/ngii.py --tile        (전체 한 번)
#  python scripts/seoul/rapid/ngii.py --codes       (KIND·SERV 코드별 개수·넓이·이름 보기)
import os, sys, json, math, struct, collections
import numpy as np
import shapely
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import air

SRC = 'C:/VeniceWeb/data/seoul/src/ngii/contin5000/x_N3A_B0010000/N3A_B0010000'
OUT = 'C:/VeniceWeb/data/seoul/rapid/ngii'

def dbf_fields():
    f = open(SRC + '.dbf', 'rb'); h = f.read(32); n, hl, rl = struct.unpack('<IHH', h[4:12]); fl = []
    while True:
        d = f.read(32)
        if d[0] == 0x0D: break
        fl.append((d[:11].split(b'\0')[0].decode(), chr(d[11]), d[16]))
    return n, hl, rl, fl

def records():
    """(꼭짓점 고리들 [N×2 EN], 속성 dict) 를 차례로"""
    n, hl, rl, fl = dbf_fields()
    dt = np.dtype([('del', 'S1')] + [(nm, f'S{ln}') for nm, t, ln in fl])
    D = np.memmap(SRC + '.dbf', dtype=dt, mode='r', offset=hl, shape=(n,))
    shx = np.fromfile(SRC + '.shx', dtype='>i4', offset=100).reshape(-1, 2)
    shp = np.memmap(SRC + '.shp', dtype='u1', mode='r')
    for i in range(n):
        off = int(shx[i, 0]) * 2 + 8
        st = struct.unpack_from('<i', shp, off)[0]
        if st not in (5, 15, 25): continue
        nparts, npts = struct.unpack_from('<ii', shp, off + 36)
        parts = np.frombuffer(shp, '<i4', nparts, off + 44)
        P = np.frombuffer(shp, '<f8', npts * 2, off + 44 + 4 * nparts).reshape(-1, 2)
        rings = [P[parts[k]:(parts[k + 1] if k + 1 < nparts else npts)] for k in range(nparts)]
        r = D[i]
        a = {nm: r[nm].decode('cp949', 'replace').strip() for nm, t, ln in fl}
        yield rings, a

def to_local(ring):
    X, Z = air.en_to_local(ring[:, 0], ring[:, 1])
    return np.stack([X, Z], 1)

def tile_all():
    os.makedirs(OUT, exist_ok=True)
    buf = collections.defaultdict(list); n = 0
    for rings, a in records():
        L = [to_local(r) for r in rings if len(r) >= 4]
        if not L: continue
        # 바깥 고리 = 넓이가 가장 큰 것 (ESRI: 시계 방향 바깥), 나머지는 구멍
        ar = [abs(float(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))) / 2 for q in L]
        o = int(np.argmax(ar)); L = [L[o]] + [q for k, q in enumerate(L) if k != o]
        cx, cz = L[0][:, 0].mean(), L[0][:, 1].mean()
        key = f'{math.floor(cx / 1000)}_{math.floor(cz / 1000)}'
        fl = int(a['NMLY']) if a['NMLY'].strip().lstrip('-').isdigit() else 0
        buf[key].append(json.dumps({'r': [np.round(q[:-1] if np.allclose(q[0], q[-1]) else q, 2).ravel().tolist() for q in L], 'a': round(ar[o], 1), 'fl': fl,
                                    'nm': a['NAME'] or None, 'an': a['ANNO'] or None, 'k': a['KIND'], 's': a['SERV'], 'bj': a['BJCD'], 'fm': a['FMTA'], 'id': a['UFID']},
                                   ensure_ascii=False))
        n += 1
        if n % 100000 == 0: print(n, flush=True)
    for key, L in buf.items():
        open(os.path.join(OUT, f'{key}.ndjson'), 'w', encoding='utf8').write('\n'.join(L) + '\n')
    print('done', n, 'tiles', len(buf))

def codes():
    K = collections.defaultdict(lambda: [0, 0.0, collections.Counter(), collections.Counter()])
    for rings, a in records():
        q = rings[0]; ar = abs(float(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))) / 2
        for c in ('K:' + a['KIND'], 'S:' + a['SERV']):
            e = K[c]; e[0] += 1; e[1] += ar
            if a['NAME'] and len(e[2]) < 400: e[2][a['NAME']] += 1
            e[3][a['NMLY']] += 1
    F = collections.Counter()
    for c, (n, ar, nm, fl) in sorted(K.items()):
        print(c, n, f'{ar / max(n, 1):.0f}m2', 'fl', fl.most_common(4), 'names', [x for x, _ in nm.most_common(6)])

if __name__ == '__main__':
    if '--tile' in sys.argv: tile_all()
    if '--codes' in sys.argv: codes()
    if '--fmta' in sys.argv:
        c = collections.Counter(a['FMTA'][:3] for _, a in records()); print(c.most_common(30))

# ── 파이프라인에서 쓰기 (merge.py): 1:5,000 측량 건물로 층수·종류 채우기, 우리 자료에 없는 동 더하기
DIR = OUT
KIND_OF = {'BDK001': 'house', 'BDK002': 'villa', 'BDK003': 'apartments', 'BDK006': 'greenhouse'}   # BDK004 일반건물 → 그대로 ('yes')
BLD_KINDS = ('BDK001', 'BDK002', 'BDK003', 'BDK004', 'BDK006')   # BDK005 무벽(평균 21 m², 25만)·BDK008 소규모·BDK007 공사중은 층수·더하기에 안 씀
_cache = {}

def near(key, rng=1):
    """둘레 (2rng+1)² 타일의 NGII 다각형 [(poly, rec)] — 서울 밖(파일 없음)이면 None"""
    import merge
    i, j = map(int, key.split('_')); out = []; any_ = False
    for a in range(-rng, rng + 1):
        for b in range(-rng, rng + 1):
            k = f'{i + a}_{j + b}'
            if k not in _cache:
                f = os.path.join(DIR, f'{k}.ndjson')
                L = []
                if os.path.exists(f):
                    for q in merge.read_nd(f):
                        p = merge.poly_of(q['r'])
                        if p is not None: L.append((p, q))
                    _cache[k] = L
                else: _cache[k] = None
                if len(_cache) > 60: _cache.pop(next(iter(_cache)))
            if _cache.get(k) is not None: any_ = True; out += _cache[k]
    return out if any_ else None

def enrich(out, key, stats, floors_height, guess_height, F_H_GUESS, F_H_FL, F_PART):
    """우리 건물마다 NGII 덮임(1.5 m 넓혀, 모든 종류) 'ngii' 를 적고, 높이가 추정(H_GUESS)인 동은 NGII 층수(NMLY)로 채움.
       층수: 우리 넓이의 15% 넘게 겹친 NGII 건물(BDK001–004·006) 중 가장 높은 층 (탑+저층부를 나눠 그린 곳), 단 NGII 가 합쳐 50% 넘게 덮을 때만.
       종류: 우리가 'yes' 면 가장 크게 겹친 NGII 종류 (단독·다세대·아파트·온실)"""
    N = near(key)
    if N is None: return
    tr = shapely.STRtree([p for p, _ in N])
    for b in out:
        if b['flags'] & F_PART: continue
        p = b['p']; q = p.buffer(1.5)
        hits = [(N[int(k)], p.intersection(N[int(k)][0]).area) for k in tr.query(q, predicate='intersects')]
        b['ngii'] = sum(q.intersection(n[0]).area for n, _ in hits) / max(p.area, 1e-6)
        if b.get('b2d'): continue
        bld = [(n, a) for n, a in hits if n[1].get('k') in BLD_KINDS and a > 0]
        if not bld: continue
        big = max(bld, key=lambda t: t[1])
        if b['kind'] == 'yes' and big[1] >= 0.5 * p.area and KIND_OF.get(big[0][1].get('k')):
            b['kind'] = KIND_OF[big[0][1]['k']]; stats['ngiiKind'] = stats.get('ngiiKind', 0) + 1
            if b['kind'] == 'greenhouse' and b['flags'] & F_H_GUESS: b['h'] = b.get('minH', 0) + guess_height('greenhouse', p.area)
        if not b['flags'] & F_H_GUESS or b['kind'] == 'greenhouse': continue
        if sum(a for _, a in bld) < 0.5 * p.area: continue
        fl = max([(n[1].get('fl') or 0) for n, a in bld if a >= 0.15 * p.area], default=0)
        if fl <= 0: continue
        b['fl'] = fl; b['h'] = b.get('minH', 0) + floors_height(b['kind'], fl)
        b['flags'] = (b['flags'] & ~F_H_GUESS) | F_H_FL; b['hs'] = 1
        stats['ngiiFl'] = stats.get('ngiiFl', 0) + 1

def additions(key, allP, stats, emit, floors_height, guess_height, F):
    """이 타일(무게중심) NGII 건물 중 우리 바닥(뺀 것 포함)과 10% 넘게 겹치지 않는 25 m² 넘는 동 → 더함 (small[6]=3).
       항공 확인·약한 바닥 규칙은 tile.py 가 그대로 (b['ngiiAdd'])"""
    import merge
    f = os.path.join(DIR, f'{key}.ndjson')
    if not os.path.exists(f): return
    tr = shapely.STRtree(allP) if allP else None
    for q in merge.read_nd(f):
        if q.get('k') not in BLD_KINDS: continue
        p = merge.poly_of(q['r'])
        if p is None or p.area < 25: continue
        cov = sum(p.intersection(allP[int(j)]).area for j in tr.query(p, predicate='intersects')) if tr is not None else 0.0
        if cov >= 0.1 * p.area: continue
        kind = KIND_OF.get(q['k'], 'yes'); fl = q.get('fl') or 0
        if kind == 'greenhouse' or fl <= 0: h, flags, hs = guess_height(kind, p.area), F['ROUGH'] | F['ADDED_AIR'] | F['H_GUESS'], 0
        else: h, flags, hs = floors_height(kind, fl), F['ROUGH'] | F['ADDED_AIR'] | F['H_FL'], 1
        stats['ngiiAdd'] = stats.get('ngiiAdd', 0) + 1
        emit(p, {'h': h, 'minH': 0.0, 'kind': kind, 'fl': fl if hs else 0, 'name': q.get('nm'), 'year': 0, 'use': None, 'st': None, 'flags': flags,
                 'src': f"ngii:{q.get('id')}", 'osm': [], 'roofTag': None, 'matTag': None, 'bTag': None, 'colTag': None,
                 'linked': False, 'ngiiAdd': True, 'added': 3, 'hs': hs, 'ngii': 1.0})
