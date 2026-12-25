# 건축HUB 건축물대장 표제부 (공공데이터포털, 사용자 키) → refs/rapid/register/<시군구><법정동>.ndjson (응답 캐시, 다시 부르지 않음)
#  키: C:/VeniceWeb/.secrets/datagokr.key (건물 세션과 같이 씀 — 출력·복사·로그 금지)
#  하루 호출: --max-calls (기본 8000) 에서 멈춤 — 건물 세션 몫 하루 500 건 이상 남김 (메인 2026-12-11)
#  법정동 목록 = 브이월드 바닥들의 PNU 앞 10자리. 100 건씩, 천천히(0.15 s), 이미 받은 동은 건너뜀.
#  python -I scripts/seoul/rapid/register-fetch.py [--only 1165010200]
import os, sys, json, glob, time, urllib.request, urllib.parse
ROOT = 'C:/VeniceWeb/data/seoul/rapid'
OUT = 'C:/VeniceWeb/refs/rapid/register'
K = open('C:/VeniceWeb/.secrets/datagokr.key').read().strip()
U = 'https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo'
KEEP = ('mgmBldrgstPk', 'platGbCd', 'bun', 'ji', 'bldNm', 'dongNm', 'mainAtchGbCd', 'regstrKindCd', 'archArea', 'totArea', 'heit', 'grndFlrCnt', 'ugrndFlrCnt',
        'useAprDay', 'pmsDay', 'stcnsDay', 'mainPurpsCdNm', 'etcPurps', 'strctCdNm', 'etcStrct', 'roofCdNm', 'etcRoof', 'hhldCnt', 'fmlyCnt', 'newPlatPlc', 'platPlc', 'crtnDay')

def codes():
    S = set()
    for f in glob.glob(os.path.join(ROOT, 'vw', '*.ndjson')):
        for line in open(f, encoding='utf8'):
            i = line.find('"pnu":"')
            if i >= 0: S.add(line[i + 7:i + 17])
    return sorted(c for c in S if c.startswith('11'))

def get(sgg, bjd, page):
    q = {'sigunguCd': sgg, 'bjdongCd': bjd, 'numOfRows': '100', 'pageNo': str(page), '_type': 'json'}
    for t in range(5):
        try:
            s = urllib.request.urlopen(U + '?serviceKey=' + K + '&' + urllib.parse.urlencode(q), timeout=60).read().decode('utf8')
            j = json.loads(s)
            h = j['response']['header']
            if h.get('resultCode') != '00':
                if 'LIMIT' in str(h.get('resultMsg')).upper() or h.get('resultCode') in ('22',): raise SystemExit('daily limit reached')
                raise RuntimeError(h.get('resultMsg'))
            b = j['response']['body']
            it = (b.get('items') or {}).get('item') or []
            if isinstance(it, dict): it = [it]
            return int(b.get('totalCount') or 0), it
        except Exception as e:
            msg = str(e).replace(K, '<KEY>')[:120]
            print('  retry', sgg + bjd, page, msg, flush=True); time.sleep(3 + 5 * t)
    raise RuntimeError(f'fail {sgg}{bjd} p{page}')

def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    cap = int(sys.argv[sys.argv.index('--max-calls') + 1]) if '--max-calls' in sys.argv else 8000
    C = [only] if only else codes()
    print('dong', len(C), flush=True)
    calls = 0; t0 = time.time()
    for n, c in enumerate(C):
        f = os.path.join(OUT, c + '.ndjson')
        if os.path.exists(f): continue
        if calls >= cap: print('stop: call cap', cap, flush=True); break
        tot, it = get(c[:5], c[5:], 1); calls += 1
        rows = list(it)
        for page in range(2, (tot + 99) // 100 + 1):
            time.sleep(0.15); _, it = get(c[:5], c[5:], page); calls += 1; rows += it
        tmp = f + '.tmp'
        with open(tmp, 'w', encoding='utf8') as w:
            for r in rows: w.write(json.dumps({k: r.get(k) for k in KEEP}, ensure_ascii=False) + '\n')
        os.replace(tmp, f)
        print(n + 1, '/', len(C), c, tot, len(rows), 'calls', calls, f'{time.time() - t0:.0f}s', flush=True)
        time.sleep(0.15)
    print('done calls', calls, flush=True)

if __name__ == '__main__': main()
