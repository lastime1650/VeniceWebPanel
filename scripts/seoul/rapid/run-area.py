# 신속 서울 건물: 구(또는 타일 목록) 하나를 끝까지 — 항공 받기(건물 있는 칸만) → tile.py → 검토 그림 → 구 요약
#  python scripts/seoul/rapid/run-area.py <구 이름 | tx_tz,tx_tz,…> [--level 13] [--force] [--max-minutes 9] [--no-review]
#  python scripts/seoul/rapid/run-area.py --assign        (구 ↔ 타일 배정표 data/seoul/rapid/gu-tiles.json 다시 만들기)
#  · 다시 부르면 이어서 함 (stats 가 있는 타일은 건너뜀, --force 면 다시). --max-minutes 를 넘기면 그 타일까지 하고 멈춤 → 다시 부르면 됨
#  · 결과: data/seoul/rapid/out/<tile>.bin (publish.mjs 가 잠금 아래 public 으로), stats/<tile>.json, areas/<구>.json,
#          refs/rapid/review/<구>/<tile>.jpg (항공 위 결과, 0.25 배)
#  · 항공 캐시: refs/satellite/rapid/<단계>/ (이 PC 전용). 받는 속도는 모든 프로세스 합쳐 AIR_RATE (기본 3/s)
import os, sys, json, math, time, glob
sys.path.insert(0, os.path.dirname(__file__))
import air
from merge import merge_tile, read_nd, poly_of, DATA, ROOT
import tile as T

GU = {
    '11110': '종로구', '11140': '중구', '11170': '용산구', '11200': '성동구', '11215': '광진구', '11230': '동대문구', '11260': '중랑구', '11290': '성북구', '11305': '강북구',
    '11320': '도봉구', '11350': '노원구', '11380': '은평구', '11410': '서대문구', '11440': '마포구', '11470': '양천구', '11500': '강서구', '11530': '구로구', '11545': '금천구',
    '11560': '영등포구', '11590': '동작구', '11620': '관악구', '11650': '서초구', '11680': '강남구', '11710': '송파구', '11740': '강동구',
}
ASSIGN = os.path.join(DATA, 'gu-tiles.json')

def assign():
    """타일마다 서울 건물이 가장 많은 구. 서울 건물이 30 동 넘거나 타일 건물의 10% 넘으면 서울 타일 (경계 타일의 경기 몫도 같이 지음)"""
    out = {}
    for f in glob.glob(os.path.join(DATA, 'vw', '*.ndjson')):
        key = os.path.basename(f)[:-7]
        cnt, tot = {}, 0
        for v in read_nd(f):
            tot += 1
            g = GU.get(str(v.get('sgg', ''))[:5])
            if g: cnt[g] = cnt.get(g, 0) + 1
        seoul = sum(cnt.values())
        if seoul and (seoul >= 30 or seoul >= 0.1 * tot):
            out[key] = {'gu': max(cnt, key=cnt.get), 'seoul': seoul, 'all': tot, 'by': cnt}
    byGu = {}
    for k, v in out.items(): byGu.setdefault(v['gu'], []).append(k)
    json.dump({'tiles': out, 'gu': {g: sorted(ts) for g, ts in sorted(byGu.items())}}, open(ASSIGN, 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    print({g: len(ts) for g, ts in byGu.items()}, 'tiles', len(out))

def needed_air(key, level):
    """이 타일 건물들(+기울어진 지붕 찾는 범위)이 닿는 항공 타일만"""
    recs, _ = merge_tile(key)
    s = air.tile_m(level)
    need = set()
    for b in recs:
        x0, z0, x1, z1 = b['p'].bounds
        m = min(25.0, 2.0 + 0.22 * b['h']) + 3
        E, N = air.local_to_en([x0 - m, x1 + m, x0 - m, x1 + m], [z0 - m, z0 - m, z1 + m, z1 + m])
        for x in range(int((min(E) - air.E0) // s), int((max(E) - air.E0) // s) + 1):
            for y in range(int((min(N) - air.N0) // s), int((max(N) - air.N0) // s) + 1):
                need.add((x, y))
    return need

def fetch_list(level, tiles, threads=4):
    from concurrent.futures import ThreadPoolExecutor
    todo = [t for t in tiles if not os.path.exists(air.tile_path(level, *t)) and not os.path.exists(air.tile_path(level, *t) + '.none')]
    with ThreadPoolExecutor(threads) as ex: list(ex.map(lambda t: air.get_tile(level, *t), todo))
    return len(todo)

def run(name, level=13, force=False, max_min=1e9, review=True):
    t0 = time.time()
    if ',' in name or '_' in name: keys, gu = name.split(','), 'tiles'
    else:
        if not os.path.exists(ASSIGN): assign()
        A = json.load(open(ASSIGN, encoding='utf8'))
        keys, gu = A['gu'].get(name, []), name
        if not keys: print('no tiles for', name); return
    owner = {}   # 타일 → 구 (목록으로 돌려도 stats·그림은 제 구 이름으로)
    if os.path.exists(ASSIGN):
        for g, ks in json.load(open(ASSIGN, encoding='utf8'))['gu'].items():
            for k in ks: owner.setdefault(k, g)
    done, rows = 0, []
    for key in keys:
        kgu = owner.get(key, gu) if gu == 'tiles' else gu
        sf = os.path.join(T.STATS, f'{key}.json')
        if os.path.exists(sf) and not force:
            rows.append(json.load(open(sf, encoding='utf8'))); continue
        if (time.time() - t0) / 60 > max_min:
            print(f'시간 끝: {done} 타일 함, 남은 타일 {len(keys) - len(rows)} — 다시 부르면 이어서', flush=True); break
        ta = time.time()
        got = fetch_list(level, needed_air(key, level))
        dropped = []
        st, recs = T.run_tile(key, level, use_air=True, fetch=False, dropped=dropped)
        st['airFetched'] = got; st['gu'] = kgu
        json.dump(st, open(sf, 'w', encoding='utf8'), ensure_ascii=False)
        if review:
            try:
                import review as R
                R.review(key, level, None, 0.25 if level >= 14 else 0.5, False, os.path.join(ROOT, 'refs', 'rapid', 'review', kgu, f'{key}.jpg'), recs=recs, dropped=dropped)
            except Exception as e: print('review fail', key, e)
        rows.append(st); done += 1
        print(f"{key}: {st['n']} 동 · 항공 확인 {st['airOk']} 못찾음 {st['airMiss']} · 옛바닥 뺌 {st['droppedWeak']} 겹침 뺌 {st.get('overlap', 0)} 재건축 뺌 {st.get('redevelop', 0)} 철거지 뺌 {st.get('cleared', 0)} 가림 {st.get('masked', 0)}+{st.get('blurred', 0)} 물위 {st.get('onWater', 0)} 기와 {st.get('giwa', 0)} · 높이 추정 {st['hGuess']} · 항공 {got}장 · {time.time() - ta:.0f}s", flush=True)
    tot = {k: sum(r.get(k, 0) or 0 for r in rows) for k in ('n', 'airOk', 'airMiss', 'airNone', 'droppedWeak', 'overlap', 'redevelop', 'cleared', 'masked', 'blurred', 'onWater', 'giwa', 'regWins', 'osmWins', 'pitched', 'hA16', 'hFloors', 'hOsm', 'hGuess', 'fpVw', 'fpOsm', 'fixDrop', 'fixAdd')}
    summ = {'gu': gu, 'tiles': len(keys), 'tilesDone': len(rows), 'level': level, 'totals': tot, 'at': time.strftime('%Y-%m-%d %H:%M')}
    os.makedirs(os.path.join(DATA, 'areas'), exist_ok=True)
    if gu == 'tiles': print(json.dumps(summ, ensure_ascii=False)); return   # 타일 목록 실행은 구 요약을 덮지 않음
    json.dump(summ, open(os.path.join(DATA, 'areas', f'{gu}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(json.dumps(summ, ensure_ascii=False))

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--assign': assign(); sys.exit()
    lv = int(a[a.index('--level') + 1]) if '--level' in a else 13
    mm = float(a[a.index('--max-minutes') + 1]) if '--max-minutes' in a else 1e9
    run(a[0], lv, '--force' in a, mm, '--no-review' not in a)
