# B3/B4 합성 시험 장면 (엔진 독립 시험 장면 = Cycles 참조와 같은 GLB): 순수 파이썬으로 glTF 2.0 GLB + meta.json
#  python scripts/render/gi-testscene.py  → docs/rendering/baselines/reference/synthetic/<name>.glb, <name>.json
#  좌표는 three 기준 (Y 위, 미터). 모든 면은 바깥 법선, 닫힌 상자 (빛샘 시험용)
import json, os, struct, math
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'docs', 'rendering', 'baselines', 'reference', 'synthetic')
os.makedirs(OUT, exist_ok=True)

GI = []   # 해석 복셀 꼴 (엔진 시험이 같은 장면을 복셀화) — 장면마다 비움
def box(x0, y0, z0, x1, y1, z1):
  GI.append({'type': 'prism', 'ring': [x0, z0, x1, z0, x1, z1, x0, z1], 'y0': y0, 'y1': y1})
  P, N = [], []
  def quad(a, b, c, d, n):
    for t in ((a, b, c), (a, c, d)):
      for v in t: P.append(v); N.append(n)
  # +x
  quad((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), (1, 0, 0))
  quad((x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (x0, y0, z0), (-1, 0, 0))
  quad((x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (0, 1, 0))
  quad((x0, y0, z1), (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (0, -1, 0))
  quad((x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (x0, y0, z1), (0, 0, 1))
  quad((x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (0, 0, -1))
  return P, N

def plane(x0, z0, x1, z1, y):
  GI.append({'type': 'field', 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'y': y})
  P, N = [], []
  for t in (((x0, y, z0), (x0, y, z1), (x1, y, z1)), ((x0, y, z0), (x1, y, z1), (x1, y, z0))):
    for v in t: P.append(v); N.append((0, 1, 0))
  return P, N

def write_glb(path, parts):
  P = np.array([p for pp, _ in parts for p in pp], np.float32); N = np.array([n for _, nn in parts for n in nn], np.float32)
  bin_ = P.tobytes() + N.tobytes()
  gl = {
    'asset': {'version': '2.0', 'generator': 'gi-testscene.py'},
    'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': 'clay'}],
    'materials': [{'name': 'clay', 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0, 'roughnessFactor': 1}}],
    'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1}, 'material': 0}]}],
    'buffers': [{'byteLength': len(bin_)}],
    'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': P.nbytes, 'target': 34962}, {'buffer': 0, 'byteOffset': P.nbytes, 'byteLength': N.nbytes, 'target': 34962}],
    'accessors': [
      {'bufferView': 0, 'componentType': 5126, 'count': len(P), 'type': 'VEC3', 'min': P.min(0).tolist(), 'max': P.max(0).tolist()},
      {'bufferView': 1, 'componentType': 5126, 'count': len(N), 'type': 'VEC3'}],
  }
  js = json.dumps(gl).encode(); js += b' ' * ((4 - len(js) % 4) % 4); bin_ += b'\0' * ((4 - len(bin_) % 4) % 4)
  with open(path, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)
  return len(P) // 3

G = 400   # 땅 반지름 (m)
scenes = {}
def grab():
  out = list(GI); GI.clear(); return out
# 1) 흰 화로: 열린 평지
scenes['furnace'] = ([plane(-G, -G, G, G, 0)], {'gi': grab(), 'pos': [0, 1.6, 0], 'target': [0, 1.0, -10], 'note': '탁 트인 평지 — 균일 하늘 1 에서 확산 조도 1 (π·L), 알베도 a 면 휘도 = a'})
# 2) 거리 협곡: 폭 16 m, 높이 24 m 건물 두 줄 (길이 200 m)
scenes['canyon'] = ([plane(-G, -G, G, G, 0), box(-38, 0, -100, -8, 24, 100), box(8, 0, -100, 38, 24, 100)],
  {'gi': grab(), 'pos': [0, 1.6, 30], 'target': [-6, 6, -20], 'note': '거리 협곡 W/H = 16/24'})
# 3) 고가 밑: 폭 20 m 상판 (y 8–9), 기둥 2
scenes['overpass'] = ([plane(-G, -G, G, G, 0), box(-10, 8, -150, 10, 9, 150), box(-1, 0, -21, 1, 8, -19), box(-1, 0, 19, 1, 8, 21)],
  {'gi': grab(), 'pos': [-14, 1.6, 4], 'target': [0, 3, -6], 'note': '고가 밑 (상판 폭 20 m, 높이 8 m, 두께 1 m)'})
# 4) 닫힌 상자 + 한쪽 벽 두께 0.3 m (빛샘: 안은 0 이어야)
scenes['closedbox'] = ([plane(-G, -G, G, G, 0), box(-10, 0, -10, 10, 0.3, 10), box(-10, 6, -10, 10, 6.3, 10), box(-10, 0.3, -10, -9.7, 6, 10), box(9.7, 0.3, -10, 10, 6, 10), box(-9.7, 0.3, -10, 9.7, 6, -9.7), box(-9.7, 0.3, 9.7, 9.7, 6, 10)],
  {'gi': grab(), 'pos': [0, 1.6, 0], 'target': [0, 1.6, -9], 'note': '닫힌 상자 (벽 0.3 m) — 안쪽 휘도 0 (빛샘 0)'})
# 5) 처마: 높이 3.5 m, 깊이 3 m 처마 + 벽
scenes['eaves'] = ([plane(-G, -G, G, G, 0), box(-50, 0, -20, 50, 12, -8), box(-50, 3.5, -8, 50, 3.8, -5)],
  {'gi': grab(), 'pos': [0, 1.6, 6], 'target': [0, 2.0, -8], 'note': '상가 처마 (높이 3.5 m, 깊이 3 m)'})

index = {}
for name, (parts, cam) in scenes.items():
  tris = write_glb(os.path.join(OUT, f'{name}.glb'), parts)
  meta = {'view': name, 'center': [0, 0, 0], 'radius': G, 'camera': {'pos': cam['pos'], 'target': cam['target'], 'fov': 60, 'aspect': 640 / 380},
          'sun': {'dir': [0.3420, 0.7660, -0.5446]}, 'tris': tris, 'meshes': 1, 'skipped': {}, 'cutTris': 0, 'treeInstances': 0, 'note': cam['note'], 'gi': cam['gi']}
  json.dump(meta, open(os.path.join(OUT, f'{name}.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
  index[name] = {'tris': tris, 'note': cam['note']}
  print(name, tris)
json.dump(index, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
