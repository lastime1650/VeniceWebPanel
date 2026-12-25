# Poly Haven 잎 텍스처(검은 바탕 jpg, 1k glTF 는 알파가 빠짐) → 알파 있는 png (바탕 = 0, 잎 = 1), 투명 자리 색은 잎 색으로 번져 채움 (밉맵 검은 테 막기)
#  python scripts/seoul/tree-alpha.py <in.jpg> <out.png> [alpha.jpg]   (Poly Haven 알파 지도가 있으면 그걸 씀)
import sys
from PIL import Image, ImageFilter, ImageChops
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
mx = ImageChops.lighter(ImageChops.lighter(im.getchannel(0), im.getchannel(1)), im.getchannel(2))
a = mx.point(lambda v: max(0, min(255, int((v - 10) * 255 / 22))))
if len(sys.argv) > 3: a = Image.open(sys.argv[3]).convert('L').resize(im.size)
# 투명 자리 색 채우기: 잎 색을 여러 번 번짐
rgb = im.copy(); m = a.point(lambda v: 255 if v > 128 else 0)
for r in (3, 7, 15, 31, 63):
    blur = rgb.filter(ImageFilter.GaussianBlur(r)); mb = m.filter(ImageFilter.GaussianBlur(r))
    # 번진 색 / 번진 마스크 = 이웃 잎 평균 색
    import numpy as np
    B = np.asarray(blur, dtype=np.float32); M = np.asarray(mb, dtype=np.float32)[..., None] / 255
    fill = np.clip(B / np.maximum(M, 1e-3), 0, 255)
    R = np.asarray(rgb, dtype=np.float32); K = (np.asarray(m)[..., None] > 0)
    R = np.where(K, R, np.where(M > 0.02, fill, R)); rgb = Image.fromarray(R.astype(np.uint8)); m = Image.fromarray(((M[..., 0] > 0.02) | K[..., 0]).astype(np.uint8) * 255)
rgb.putalpha(a); rgb.save(out, optimize=True)
print(out, im.size)
