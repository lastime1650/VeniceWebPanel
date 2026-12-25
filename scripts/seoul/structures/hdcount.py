# 정밀도로지도 구조물 구간(A3 RoadType, A4, C3) 개수 세기 — 설계용
import sys, os, pickle, collections, numpy as np
els = pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb'))
C = collections.Counter
a3 = [e for e in els if e['lay'] in ('A3', 'A3N')]
print('A3', len(a3), C((e['lay'], e['kind']) for e in a3))
print('A3 Kind/RoadType', C((e['attr'].get('Kind'), e['attr'].get('RoadType')) for e in a3 if e['lay']=='A3'))
print('A3N keys', a3[-1]['attr'].keys() if any(e['lay']=='A3N' for e in a3) else None)
print('A3N types', C(tuple((k, v) for k, v in e['attr'].items() if k.lower().endswith('type') or k=='Kind') for e in a3 if e['lay']=='A3N').most_common(10))
a4 = [e for e in els if e['lay'] == 'A4']
print('A4', len(a4), C(e['attr'].get('SubType') for e in a4))
c3 = [e for e in els if e['lay'] in ('C3',)]
def L(e): return sum(np.linalg.norm(np.diff(p[:, [0, 2]], axis=0), axis=1).sum() for p in e['parts'])
d = collections.defaultdict(float)
for e in c3: d[e['attr'].get('Type')] += L(e)
print('C3 km by Type', {k: round(v/1000, 1) for k, v in d.items()})
# A3 RoadType 별 길이: 구간 다각형 또는 선
rt = collections.defaultdict(lambda: [0, 0.0])
for e in a3:
    if e['lay'] != 'A3': continue
    k = e['attr'].get('RoadType'); rt[k][0] += 1; rt[k][1] += L(e)
print('A3 RoadType count, perimeter/2 km', {k: (v[0], round(v[1]/2000, 1)) for k, v in rt.items()})
print('A3 kinds geom', C(e['kind'] for e in a3))
