# work/elements.pkl → work/roads.pkl (노면 생성에 필요한 층만: B2 A2 B3 C3 A3, 필요한 속성만) — 메모리 줄이기
import sys, pickle, numpy as np
KEEP = {'B2': ('Type', 'Kind', 'L_LinkID', 'R_LinkID'), 'A2': ('LinkType', 'MaxSpeed', 'LaneNo', 'RoadType'), 'B3': ('Type', 'Kind', 'LinkID'),
        'C3': ('Type', 'IsCentral'), 'A3': ('Kind', 'RoadType'), 'A1': ('NodeType',)}
src, dst = sys.argv[1], sys.argv[2]
E = pickle.load(open(src, 'rb'))
out = []
for e in E:
    k = KEEP.get(e['lay'])
    if k is None:
        continue
    a = {x: e['attr'].get(x, '') for x in k}; a['ID'] = e['attr'].get('ID', '')
    out.append(dict(lay=e['lay'], set=e['set'], grp=e['grp'], sec=e['sec'], kind=e['kind'], parts=e['parts'], attr=a, date=e['date'], id=e['id']))
del E
pickle.dump(out, open(dst, 'wb'), protocol=5)
print(len(out))
