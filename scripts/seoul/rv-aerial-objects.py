# 거리 시설·식생을 스마트서울맵 항공사진(EPSG:5179, 0.25 m) 위에 겹쳐 그리기 — 평면 검증용 (항공 = 평면 기준, 거리뷰 = 모습 기준)
#  python -I scripts/seoul/rv-aerial-objects.py <area> <out.jpg> [cx cz half_m] [--shift dE dN]
#  지도 x,z → 경위도 (KX 근사, 지도와 같은 식) → EPSG:5179 → 화소. --shift: 정합 이동 (m)
import sys, json, math, glob
from PIL import Image, ImageDraw
from pyproj import Transformer
area, out = sys.argv[1], sys.argv[2]
num = [a for a in sys.argv[3:] if not a.startswith('--')]
sh = sys.argv.index('--shift') if '--shift' in sys.argv else -1
dE, dN = (float(sys.argv[sh + 1]), float(sys.argv[sh + 2])) if sh >= 0 else (0, 0)
if sh >= 0: num = [a for a in num if a not in (sys.argv[sh + 1], sys.argv[sh + 2])]
g = json.load(open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.json'))
im = Image.open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.jpg').convert('RGB')
T = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True)
KX = 111320 * math.cos(math.radians(37.5025))
def px0(x, z):
    E, N = T.transform(127.115 + x / KX, 37.5025 - z / 110574)
    return ((E + dE - g['west_E']) / g['res_m'], (g['north_N'] - (N + dN)) / g['res_m'])
OX, OY, SC = 0, 0, 1
if len(num) >= 3:   # 잘라서 4배 키운 뒤 그림 (선이 0.25 m 화소보다 가늘게)
    cx, cz, hm = map(float, num[:3]); X0, Y0 = px0(cx, cz); r0 = hm / g['res_m']
    OX, OY, SC = int(X0 - r0), int(Y0 - r0), 4
    im = im.crop((OX, OY, OX + int(2 * r0), OY + int(2 * r0))); im = im.resize((im.width * SC, im.height * SC), Image.LANCZOS)
def px(x, z):
    X, Y = px0(x, z); return ((X - OX) * SC, (Y - OY) * SC)
d = ImageDraw.Draw(im)
spec = json.load(open(f'public/replica/{area}.json', encoding='utf-8'))
objs = list(spec['objects'])
for part in spec.get('parts', []):
    try: objs += json.load(open(f'public/replica/{part}', encoding='utf-8')).get('objects', [])
    except Exception: pass
def poly(pts, col, w=2, close=False):
    P = [px(x, z) for x, z in pts]
    if close: P.append(P[0])
    d.line(P, fill=col, width=w)
def circ(x, z, r_m, col, w=2):
    X, Y = px(x, z); r = r_m / g['res_m'] * SC; d.ellipse([X - r, Y - r, X + r, Y + r], outline=col, width=w)
# 자료 가로수 (서울시 OA-23040) + treeFix
idx = json.load(open('public/seoul-trees/index.json', encoding='utf-8')); fix = spec.get('treeFix', [])
CR = {'느티나무': 0.75, '은행나무': 0.4, '양버즘나무': 0.7, '칠엽수': 0.55, '소나무': 0.6, '메타세쿼이아': 0.3}
for f in glob.glob('public/seoul-trees/*_*.json'):
    t = json.load(open(f))['t']
    for i in range(0, len(t), 3):
        x, z, s = t[i], t[i + 1], idx['species'][t[i + 2]]
        X, Y = px(x, z)
        if not (-50 <= X < im.width + 50 and -50 <= Y < im.height + 50): continue
        fx = next((q for q in fix if abs(q['x'] - x) < 1.5 and abs(q['z'] - z) < 1.5), None)
        h = (fx or {}).get('h') or 9.0
        circ(x, z, ((fx or {}).get('cw') or h * CR.get(s, 0.7)) / 2, (255, 230, 0) if fx else (255, 150, 0)); d.ellipse([X - 2, Y - 2, X + 2, Y + 2], fill=(255, 0, 0))
for o in objs:
    k = o.get('kind')
    if k == 'tree' and 'x' in o: circ(o['x'], o['z'], (o.get('h', 10) * 0.7) / 2, (0, 255, 255)); continue
    if k == 'railing': poly(o['line'], (255, 0, 255), 3); continue
    if k in ('hedgeBed', 'glassWell', 'lawn', 'planter') and o.get('ring'): poly(o['ring'], (0, 255, 0), 3, True); continue
    if 'x' in o and 'z' in o:
        X, Y = px(o['x'], o['z']); d.rectangle([X - 3, Y - 3, X + 3, Y + 3], outline=(0, 160, 255), width=2)
for isl in spec.get('islands', []):
    r = isl.get('ring') or isl.get('outline')
    if r: poly(r, (255, 255, 255), 2, True)
im.save(out, quality=90); print('saved', out, im.size)
