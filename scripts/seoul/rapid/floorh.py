# 구별 층고 중앙값 (GIS건물통합정보 A16 ÷ A26, 둘 다 있고 2.2–6 m 인 동) → data/seoul/rapid/floorh.json
#  층수만 아는 동의 높이 = 층수 × 그 구 중앙값 (메인 2026-12-11: 층고 3.25 m 를 구별 중앙값으로 보정)
import os, glob, json, collections, statistics
D = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'data', 'seoul', 'rapid')
R = collections.defaultdict(list)
for f in glob.glob(os.path.join(D, 'vw', '*.ndjson')):
    for l in open(f, encoding='utf8'):
        v = json.loads(l)
        if not str(v.get('pnu', '')).startswith('11'): continue
        h, fl = v.get('h') or 0, v.get('fl') or 0
        if h > 0 and fl > 0 and 2.2 <= h / fl <= 6: R[v['sgg']].append(h / fl)
out = {g: round(statistics.median(a), 3) for g, a in sorted(R.items()) if len(a) >= 200}
allv = [x for a in R.values() for x in a]
out['_all'] = round(statistics.median(allv), 3)
json.dump(out, open(os.path.join(D, 'floorh.json'), 'w'), indent=1)
print(len(allv), out)
