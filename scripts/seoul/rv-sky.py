# 지점마다 사진 하늘 측정 → refs/roadview/<구역>/sky.json  (rv-align 이 '사진처럼' 빛을 그날 하늘에 맞춤)
#  python scripts/seoul/rv-sky.py yangjae
#  blue = 위쪽 하늘 화소 중 파란(채도>0.12) 몫 (0.1↓ 흐림), deep = 짙은 파랑(채도>0.2) 몫: 0.45↑ 맑음+뭉게구름, 0.1↓ 연무 (blue 만으론 옅은 연무 낀 파랑과 맑은 날을 못 가름)
import json, glob, sys, numpy as np
from PIL import Image
area = sys.argv[1]; R = f'refs/roadview/{area}'
cap = json.load(open(f'{R}/captures.json', encoding='utf8')); out = {}
for rec in cap.values():
  S = []
  for f in sorted(glob.glob(f"{R}/{rec['id']}/pan-*.jpg")):
    a = np.asarray(Image.open(f).convert('RGB').resize((640, 400))).astype(float)
    top = a[:110, 60:580].reshape(-1, 3); L = top.mean(1)
    sky = top[(L > 130) & (top[:, 2] >= top[:, 0] - 4)]
    if len(sky) > 500: S.append(sky)
  if not S: continue
  s = np.concatenate(S); mx = s.max(1); sat = (mx - s.min(1)) / np.maximum(mx, 1)
  out[rec['id']] = dict(points=rec['points'], date=rec.get('photodate'), sky=s.mean(0).round(0).tolist(), blue=round(float((sat > 0.12).mean()), 2), deep=round(float((sat > 0.2).mean()), 2))
json.dump(out, open(f'{R}/sky.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(len(out), 'points →', f'{R}/sky.json')
