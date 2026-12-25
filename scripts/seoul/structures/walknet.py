# 도보 네트워크 (OA-21208) 에서 교량·고가도로 표시 링크만 → data/seoul/structures-work/walk_bridge.pkl (지도 좌표 꺾은선)
import csv, re, math, glob, pickle, numpy as np
f = glob.glob('C:/VeniceWeb/data/seoul/src/seoul-open/*도보*네트워크*.csv')[0]
KX = 111320 * math.cos(37.5025 * math.pi / 180); KZ = 110574
out = []
for row in csv.reader(open(f, encoding='cp949')):
    if row[0] != 'LINK' or not row[4]: continue
    if row[16] != '1' and row[14] != '1': continue        # 교량, 고가도로
    if not row[6].startswith('1'): continue                # 보행자 통행
    v = np.array([[float(a) for a in p.split()] for p in re.findall(r'[-\d.]+ [-\d.]+', row[4])])
    out.append(dict(xz=np.c_[(v[:, 0] - 127.115) * KX, -(v[:, 1] - 37.5025) * KZ], bridge=row[16] == '1', elevated=row[14] == '1', id=row[5]))
pickle.dump(out, open('C:/VeniceWeb/data/seoul/structures-work/walk_bridge.pkl', 'wb'))
print(len(out), sum(o['bridge'] for o in out), sum(o['elevated'] for o in out))
