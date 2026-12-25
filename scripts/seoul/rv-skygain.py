# 지점마다 하늘 밝기 한 값(8방위 평균): 사진 하늘 / 지도 하늘 → refs/roadview/<area>/sky.json 의 gain (rv-align → setSky 의 bg 배율)
#  python scripts/seoul/rv-skygain.py yangjae   (지도 그림 _map-*.jpg 가 있어야 함; 여러 번 돌리면 gain 이 누적 보정됨)
#  하늘 화소 = 사진과 지도 둘 다 위쪽 절반, 밝고(>120) 파랑≥빨강, 지도·사진 차이가 크지 않은 곳(건물·나무 제외)
import sys, json, os, numpy as np
from PIL import Image
# 2026-12-09: lighting (gains, sky classes, LUT, auto-exposure) belongs to the render session now — this script no longer writes unless --force
if '--force' not in sys.argv: print('rv-skygain: disabled (lighting owned by render session); pass --force to run'); sys.exit(0)
area = sys.argv[1]; R = f'refs/roadview/{area}'
sk = json.load(open(f'{R}/sky.json', encoding='utf8'))
for pid, v in sk.items():
    ph, mp = [], []
    for f in sorted(os.listdir(f'{R}/{pid}')) if os.path.isdir(f'{R}/{pid}') else []:
        if not f.startswith('pan-') or not os.path.exists(f'{R}/{pid}/_map-{f}'): continue
        a = np.asarray(Image.open(f'{R}/{pid}/{f}').convert('RGB'))[:380].astype(float)
        b = np.asarray(Image.open(f'{R}/{pid}/_map-{f}').convert('RGB'))[:380].astype(float)
        if a.shape != b.shape: continue
        la, lb = a.mean(2), b.mean(2)
        m = (la > 120) & (lb > 90) & (a[..., 2] >= a[..., 0]) & (b[..., 2] >= b[..., 0])
        if m.sum() < 2000: continue
        ph.append(la[m].mean()); mp.append(lb[m].mean())
    if not ph: continue
    r = float(np.mean(ph) / np.mean(mp))
    g0 = v.get('gain', 1.0)
    v['gain'] = round(float(np.clip(g0 * r ** 1.6, 0.6, 2.2)), 3)   # 톤 매핑(AgX) 때문에 화면 밝기는 bg 에 덜 민감 → 지수 1.6
    print(v['points'], 'photo', round(float(np.mean(ph))), 'map', round(float(np.mean(mp))), 'gain', g0, '->', v['gain'])
json.dump(sk, open(f'{R}/sky.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
