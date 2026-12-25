# 두 타일 폴더 전후 비교 시트 묶음: python -I -X utf8 sheets.py <before dir> <after dir> <out dir> [zexag]
#  자리 목록 = 평지·산·고가 밑·철도·서울 경계·한강 둔치(회랑, 참고) — 각 1.5 km, 5 m 마디 그대로
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid, shade
from PIL import Image, ImageDraw
SPOTS = {  # 이름: (x0, z0) — 1.5 km 창 왼쪽 위
    'ydp-flat': (-20000, -3000), 'gangnam-flat': (-6500, -1500), 'jamsil': (-2000, -2500), 'yangjae': (-8000, 1500), 'haebang-hill': (-12500, -5500),
    'bukhan-mtn': (-12500, -18000), 'gwanak-mtn': (-15500, 5000), 'nowon-rail': (-4500, -16000), 'mapo-elevated': (-16500, -5500), 'guro-rail': (-21500, 2000),
    'west-boundary': (-26000, -4000), 'east-boundary': (4500, -4500), 'banpo-dunchi(river)': (-11000, -2500), 'mangwon-dunchi(river)': (-17500, -6500),
}
b, a, out = sys.argv[1:4]; zex = float(sys.argv[4]) if len(sys.argv) > 4 else 3.0; os.makedirs(out, exist_ok=True)
for name, (x0, z0) in SPOTS.items():
    h1 = grid(b, x0, z0, x0 + 1500, z0 + 1500, 1); h2 = grid(a, x0, z0, x0 + 1500, z0 + 1500, 1)
    s1 = Image.fromarray((shade(h1, 5, zex) * 255).astype(np.uint8)); s2 = Image.fromarray((shade(h2, 5, zex) * 255).astype(np.uint8))
    d = np.clip((h2 - h1) / 2.0, -1, 1); dc = np.zeros(d.shape + (3,), np.uint8)
    dc[..., 0] = (255 * np.clip(d, 0, 1)).astype(np.uint8); dc[..., 2] = (255 * np.clip(-d, 0, 1)).astype(np.uint8); dc[..., 1] = (255 * (1 - np.abs(d)) * 0.6).astype(np.uint8)
    n = h1.shape[1]; W = Image.new('RGB', (n * 3 + 20, h1.shape[0] + 24), 'white')
    W.paste(s1.convert('RGB'), (0, 24)); W.paste(s2.convert('RGB'), (n + 10, 24)); W.paste(Image.fromarray(dc), (2 * n + 20, 24))
    dr = ImageDraw.Draw(W); dr.text((4, 4), f'{name} before  x{x0} z{z0} 1.5 km zexag {zex}', fill='black'); dr.text((n + 14, 4), 'after', fill='black'); dr.text((2 * n + 24, 4), 'after-before red up / blue down +-2 m', fill='black')
    W.save(f'{out}/{name}.png'); print(name, 'abs diff p95', round(float(np.nanpercentile(np.abs(h2 - h1), 95)), 2))
