# floor-diff.json 의 새 floorAbs 를 yangjae.json underpass 의 tunnel·ramps 5번째 값에만 씀 (원자, 수정 시각 확인). 다른 값은 그대로.
import json, os, sys
sys.path.insert(0, 'scripts/render'); from atomic_write import atomic_write_text
P = 'public/replica/yangjae.json'; m0 = float(sys.argv[1]); assert abs(os.path.getmtime(P) - m0) < 1e-3, 'yangjae.json changed since check'
s = open(P, encoding='utf8').read(); d = json.loads(s); U = d['underpass'][0]
F = json.load(open('refs/terrain/core/tunnel/floor-diff.json', encoding='utf8'))['points']
new = {(p['seg'], p['i']): p['new'] for p in F}
T, R0, R1 = U['tunnel'], U['ramps'][0]['line'], U['ramps'][1]['line']; ch = 0
for i, p in enumerate(T): assert len(p) == 5; p[4] = new[('T', i)]; ch += 1
for i, p in enumerate(R0): p[4] = new[('T', 0)] if i == 0 else new[('R0', i)]; ch += 1
for i, p in enumerate(R1): p[4] = new[('T', len(T) - 1)] if i == 0 else new[('R1', i)]; ch += 1
U['floorAbs']['note'] += ' | 2026-12-14 terrain-core (오케스트레이터 승인): 5번째 값 = HD 차로 Z (C-ITS 18) 에 맞춘 종단 (덮개·안쪽 K≥15, 바깥 45 m 볼록 4·오목 6, 바깥 두 점 그대로). 지하 파노 고도는 GPS 를 잃어 1.1–2.0 m 높았음. refs/terrain/core/tunnel/floor-diff.md'
U['floorAbs']['method'] = 'HD 차로 Z (C-ITS 18, 축 7 m 안 최저 6점 가운데값) 를 꺾임 상한 최소제곱으로 맞춤 (scripts/seoul/terrain/tunnelfloor.py 15 4 6); 이전 방법(지하 파노 14곳 등위 회귀)은 백업 backup/terrain-core-20261214-1615-yangjae/'
out = json.dumps(d, indent=1, ensure_ascii=False); atomic_write_text(P, out); print('changed points', ch, 'bytes', len(out))
