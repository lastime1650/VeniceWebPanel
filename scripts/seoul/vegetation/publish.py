# 식생 타일을 public/seoul-veg/<판>/ 으로 내기 — 판 하나를 data/ 에서 다 만든 뒤 폴더 이름 바꾸기 한 번으로 들임 (원자적)
#  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/vegetation/publish.py <work dir> <판 이름>
#  왜 판 폴더인가 (2026-12-12 veg 세션 잼): vite dev(5173) 는 이미 지켜보는 폴더에 이름 바꾸기로 들어온 새 파일을 못 봄 (재시작 전까지 SPA html 을 줌).
#   새로 생긴 폴더는 통째로 훑어서 봄 → 판마다 새 폴더. 로더(vegetation.ts VEG_VER)가 판 이름을 앎. 지난 판은 다음 판이 자리 잡은 뒤 지움.
import sys, os, json, glob, shutil
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
W, VER = sys.argv[1], sys.argv[2]
P = os.path.join(ROOT, 'public', 'seoul-veg'); dst = os.path.join(P, VER)
if os.path.exists(dst): sys.exit(f'{dst} exists — use a new version name')
st = os.path.join(ROOT, 'data', 'seoul', 'veg-work', f'stage-{VER}'); shutil.rmtree(st, ignore_errors=True); os.makedirs(st)
ci = json.load(open(os.path.join(W, 'cover-index.json'), encoding='utf8'))
ti = json.load(open(os.path.join(W, 'trees-index.json'), encoding='utf8'))
n = 0
for sub, pat in (('cover', '*.json.gz'), ('walkgreen', '*.json.gz'), ('trees', '*.bin'), ('canopy', '*.bin')):
    os.makedirs(os.path.join(st, sub), exist_ok=True)
    for f in glob.glob(os.path.join(W, sub, pat)): shutil.copy2(f, os.path.join(st, sub, os.path.basename(f))); n += 1
FAR = os.path.join(ROOT, 'data', 'seoul', 'veg-work', 'far')   # 먼 산 래스터 (far-bake.py, 지역 전체 한 장)
if os.path.exists(os.path.join(FAR, 'far.png')):
    os.makedirs(os.path.join(st, 'far')); shutil.copy2(os.path.join(FAR, 'far.png'), os.path.join(st, 'far', 'far.png')); shutil.copy2(os.path.join(FAR, 'far.json'), os.path.join(st, 'far', 'far.json')); n += 2
idx = {'v': 1, 'ver': VER, 'tile': 1000,
       'cover': {'v': 1, 'tile': 1000, 'cls': ci['cls'], 'tiles': ci['tiles']},
       'trees': {'v': 1, 'tile': 1000, 'sp': ti['sp'], 'tiles': ti['tiles']},
       'canopy': ti['canopy'],
       'walkgreen': sorted(os.path.basename(f)[:-8] for f in glob.glob(os.path.join(W, 'walkgreen', '*.json.gz'))),
       'attribution': '식생: 환경부 세분류 토지피복지도 2025; 산림청 1:5,000 임상도; © OpenStreetMap contributors (ODbL); 국토지리정보원 1:5,000 연속수치지도; High Resolution Canopy Height Maps — WRI & Meta, CC BY 4.0 (Maxar imagery); ESA WorldCover 2021 © ESA, CC BY 4.0; Copernicus DEM GLO-30'}
os.makedirs(os.path.join(st, 'meta'))   # index 는 하위 폴더에 (새 판 폴더 바로 밑 .json 은 vite dev 가 늦게/못 봄 — 2026-12-12 잼)
json.dump(idx, open(os.path.join(st, 'meta', 'index.json'), 'w', encoding='utf8'), ensure_ascii=False)
os.makedirs(P, exist_ok=True)
os.rename(st, dst)   # 한 번에 들임
old = [d for d in os.listdir(P) if d != VER and os.path.isdir(os.path.join(P, d))]
print(n + 1, 'files →', dst, '| older versions (delete after the loader moves):', old)
