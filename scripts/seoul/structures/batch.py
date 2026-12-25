# 서울 전체 일괄: 3 km 블록마다 build.py 의 구조물 함수 → 블록 조각 (parts/<bx>_<bz>.pkl) → 타일로 합침 (out/)
#  python -I batch.py <out_dir> [parts|merge|all]
#  - 구조물은 중심점이 속한 블록 하나에서만 만든다 (build.py 의 블록 소유 규칙). 요소는 블록 ± 2 km 를 읽어 다리가 잘리지 않게.
#  - 빈 RAM 5 GB 아래면 블록 사이에서 기다림. 우선순위 BELOW_NORMAL (Windows).
#  - public 에는 올리지 않음 (메인: 3 차 시험판 합격 뒤).
import sys, os, time, math, pickle, json, gc
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import build as B
from geom import Store
from shapely.geometry import Polygon, LineString, box as sbox
from shapely.ops import unary_union

NBLOCKS = [10 ** 9]
BLOCK = 3000; MARGIN = 2000; MIN_FREE = 3.0   # 실행: RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 batch.py <out> all (줄은 빈 RAM 6 GB 넘을 때 시작)


def below_normal():
    try:
        import psutil
        psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    except Exception as e:
        print('priority:', e)


def free_gb():
    import psutil
    return psutil.virtual_memory().available / 1e9


def wait_ram():
    """블록 경계: 빈 RAM < MIN_FREE 면 종료 (멈춤은 메모리를 풀지 못함 — 메인 2026-12-12). 다음 실행이 남은 블록부터 이어 감 (parts/*.pkl 있으면 건너뜀)"""
    if free_gb() < MIN_FREE:
        print(f'RAM {free_gb():.1f} GB < {MIN_FREE} at block boundary - exit, resume later', flush=True)
        sys.exit(3)


def ram_watchdog():
    """블록 한가운데: 빈 RAM < 2 GB 면 바로 종료 (그 블록 조각은 안 남음 → 다음 실행이 다시 만듦)"""
    import threading
    def run():
        while True:
            if free_gb() < 2.0:
                print(f'RAM {free_gb():.1f} GB < 2.0 inside block - abort', flush=True); os._exit(4)
            time.sleep(3)
    threading.Thread(target=run, daemon=True).start()


KEEP = {'A2': ('LinkType', 'LaneNo'), 'A3': ('Kind', 'RoadType'), 'C3': ('Type',)}
SLIM = 'C:/VeniceWeb/data/seoul/structures-work/elements-slim.pkl'


def slim_elements():
    """구조물 생성에 쓰는 층만 (A2 차로 링크, A3 구간, C3 방호시설) + 속성 몇 개 → 가벼운 사본 (전체 605 MB 를 매번 읽지 않음)"""
    if os.path.exists(SLIM):
        return pickle.load(open(SLIM, 'rb'))
    full = pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb'))
    out = []
    for e in full:
        if e['lay'] not in KEEP: continue
        out.append(dict(lay=e['lay'], set=e['set'], kind=e['kind'], id=e['id'], parts=[p.astype('float32').astype('float64') for p in e['parts']],
                        attr={k: e['attr'].get(k, '') for k in KEEP[e['lay']]}))
    del full; gc.collect()
    with open(SLIM + '.part', 'wb') as fh: pickle.dump(out, fh, protocol=5)
    os.replace(SLIM + '.part', SLIM)
    return out


def parts(out):
    below_normal(); ram_watchdog()
    pdir = os.path.join(out, 'parts'); os.makedirs(pdir, exist_ok=True)
    t0 = time.time()
    els = slim_elements()
    bb = np.array([np.r_[np.vstack(e['parts'])[:, [0, 2]].min(0), np.vstack(e['parts'])[:, [0, 2]].max(0)] for e in els])
    print(len(els), 'HD elements', round(time.time() - t0), 's', flush=True)
    B.load_replicas()
    c5_br = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in B.c5k('N3A_A0070000') if k == 'poly']
    c5_tn = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in B.c5k('N3A_A0110020') if k == 'poly']
    c5_fb = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in B.c5k('N3A_A0063321') if k == 'poly']
    c5_rw = [(LineString(P), a) for k, g, a in B.c5k('N3L_F0030000') for P in g if len(P) >= 2]
    c5_rc = [(LineString(P), a) for k, g, a in B.c5k('N3L_E0020000') for P in g if len(P) >= 2 and a['SCLS'] == 'E0022115']
    # 수면 = 젖은 물길 (실폭하천 ∩ 환경부 토지피복 711·712, wet.py) — 둔치·제방 비탈에는 물을 그리지 않음 (메인 2026-12-12)
    wpolys = [g for g, _ in pickle.load(open(B.WORK + '/wet_water.pkl', 'rb'))]
    # 범위: HD 요소 + 1:5,000 (서울)
    allb = [p.bounds for p, _ in c5_br] + [p.bounds for p in wpolys] + [tuple(r) for r in bb[:, [0, 1, 2, 3]]]
    X0 = math.floor(min(b[0] for b in allb) / BLOCK) * BLOCK; Z0 = math.floor(min(b[1] for b in allb) / BLOCK) * BLOCK
    X1 = math.ceil(max(b[2] for b in allb) / BLOCK) * BLOCK; Z1 = math.ceil(max(b[3] for b in allb) / BLOCK) * BLOCK
    blocks = [(x, z) for x in range(X0, X1, BLOCK) for z in range(Z0, Z1, BLOCK)]
    NBLOCKS[0] = len(blocks)
    print(f'{len(blocks)} blocks {X0},{Z0} .. {X1},{Z1}', flush=True)
    log = open(os.path.join(out, 'batch.log'), 'a', encoding='utf8')
    for k, (bx, bz) in enumerate(blocks):
        f = os.path.join(pdir, f'{bx}_{bz}.pkl')
        if os.path.exists(f): continue
        wait_ram()
        win = (bx, bz, bx + BLOCK, bz + BLOCK)
        m = (bb[:, 2] > bx - MARGIN) & (bb[:, 0] < bx + BLOCK + MARGIN) & (bb[:, 3] > bz - MARGIN) & (bb[:, 1] < bz + BLOCK + MARGIN)
        sub = [els[i] for i in np.nonzero(m)[0]]
        box_ = sbox(*win).buffer(MARGIN)
        st = Store(); feats = []; lg = []
        t1 = time.time()
        try:
            wu = unary_union([p for p in wpolys if p.intersects(box_)])
            wu = None if wu.is_empty else wu
            B.bridges(st, sub, [b for b in c5_br if b[0].intersects(box_)], wu, win, feats, lg)
            B.portals(st, sub, [t for t in c5_tn if t[0].intersects(box_)], win, feats, lg)
            if sub: B.footbridges(st, win, [b for b in c5_fb if b[0].intersects(box_)], sub, feats, lg)
            B.retaining(st, [r for r in c5_rw if r[0].intersects(box_)], win, feats, lg)
            B.rivers(st, wu, [r for r in c5_rc if r[0].intersects(box_)], win, feats, lg)
        except Exception as ex:
            import traceback
            lg.append(f'BLOCK FAILED {bx},{bz}: {ex}\n' + traceback.format_exc())
        part = dict(mesh={t: dict(d) for t, d in st.mesh.items()}, inst={t: dict(d) for t, d in st.inst.items()}, cuts=dict(st.cuts), feats=feats)
        tmp = f + '.part'
        with open(tmp, 'wb') as fh: pickle.dump(part, fh, protocol=5)
        os.replace(tmp, f)
        log.write(f'== block {bx},{bz} ({k + 1}/{len(blocks)}) {len(sub)} els {time.time() - t1:.0f} s\n' + '\n'.join(lg) + '\n'); log.flush()
        print(f'block {k + 1}/{len(blocks)} {bx},{bz}: {len(sub)} els, {len(feats)} feats, {time.time() - t1:.0f} s, RAM free {free_gb():.1f} GB', flush=True)
        del st, part, sub; gc.collect()
    print('parts done', round(time.time() - t0), 's', flush=True)


def merge(out):
    import glob
    pdir = os.path.join(out, 'parts')
    st = Store(); feats = []
    for f in sorted(glob.glob(pdir + '/*.pkl')):
        p = pickle.load(open(f, 'rb'))
        for t, d in p['mesh'].items():
            for key, rec in d.items():
                s = st.mesh[t][key]
                P, I, n = rec[0], rec[1], rec[2]
                base = s[2]   # 삼각형 번호는 조각 안에서 0 부터 → 앞선 정점 수만큼 밀기
                s[0].extend(P); s[1].extend([Ii + base for Ii in I]); s[2] += n
                if len(rec) > 3 and rec[3]:
                    while len(s) < 4: s.append([])
                    s[3].extend(rec[3])
        for t, d in p['inst'].items():
            for key, rows in d.items(): st.inst[t][key].extend(rows)
        for t, c in p['cuts'].items(): st.cuts[t].extend(c)
        feats.extend(p['feats'])
    idx = B.write_tiles(st, out)
    index = dict(version=1, builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), datum=B.DATUM, tile=B.TILE, cell=B.CELL, scope='seoul',
                 tiles=idx, feats=feats,
                 src='국토지리정보원 정밀도로지도 (노면 Z·구조물 구간·방호시설) · 1:5,000 연속수치지도 (교량·육교·터널·옹벽·하천) · 서울시 육교 공간정보 (OA-21210) · 도보 네트워크 (OA-21208, 교량 보도 근거) — 가공한 기하만, scripts/seoul/structures/batch.py')
    json.dump(index, open(os.path.join(out, 'index.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    print(f'{len(idx)} tiles, {sum(v[0] for v in idx.values()) / 1e6:.1f} MB, feats {len(feats)}')


if __name__ == '__main__':
    out = sys.argv[1]; what = sys.argv[2] if len(sys.argv) > 2 else 'all'
    os.makedirs(out, exist_ok=True)
    if what in ('parts', 'all'): parts(out)
    if what in ('merge', 'all'):
        import glob as _g
        if what == 'all' and len(_g.glob(os.path.join(out, 'parts', '*.pkl'))) < NBLOCKS[0]: print('parts not complete - no merge'); sys.exit(0)
        merge(out)
