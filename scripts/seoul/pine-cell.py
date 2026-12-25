# 소나무 잎 칸을 잎 아틀라스 오른쪽에 붙임 (Poly Haven pine_tree_01 twig, CC0): 잔가지 그림을 납작한 부채꼴로 겹쳐 한 칸 (512×512)
#  실행: python -I pine-cell.py <pine_tree_01 dir> <atlas.webp in (2칸)> <atlas.webp out (3칸)>
import sys, random, math
from PIL import Image
src, ain, aout = sys.argv[1:4]
c = Image.open(f'{src}/pine_tree_01_twig_diff_1k.jpg').convert('RGB'); a = Image.open(f'{src}/pine_tree_01_twig_alpha_1k.jpg').convert('L')
rgba = c.copy(); rgba.putalpha(a)
t1 = rgba.crop((40, 40, 230, 440))
# 잔가지와 이어진 불투명 칸만 남김 (그림 가장자리의 다른 판 조각 제거)
import numpy as np
from scipy import ndimage
A_ = np.array(t1.getchannel('A')) > 60; lab, n = ndimage.label(ndimage.binary_dilation(A_, iterations=2))
keep = lab == lab[200, 95] if lab[200, 95] else lab == np.bincount(lab.ravel())[1:].argmax() + 1
t1.putalpha(Image.fromarray((np.array(t1.getchannel('A')) * keep).astype('uint8'))); twigs = [t1, t1.transpose(Image.FLIP_LEFT_RIGHT)]
twigs = [t.crop(t.getchannel('A').point(lambda v: 255 if v > 100 else 0).getbbox()) for t in twigs]
rnd = random.Random(7); cell = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
for i in range(46):
    t = rnd.choice(twigs); ang = (rnd.random() - 0.5) * 150; s = (150 + rnd.random() * 130) / t.height
    sp = t.resize((max(2, int(t.width * s)), max(2, int(t.height * s))), Image.LANCZOS).rotate(ang, expand=True, resample=Image.BICUBIC)
    x = int(256 + (rnd.random() - 0.5) * 300 - sp.width / 2); y = int(300 + (rnd.random() - 0.5) * 220 - sp.height / 2)
    cell.alpha_composite(sp, (max(0, min(512 - sp.width, x)), max(0, min(512 - sp.height, y))))
# 사진 소나무: 짙은 청록 바늘잎
r, g, b, al = cell.split(); rgb = Image.merge('RGB', (r, g, b)).point(lambda v: int(v * 0.8))
cell = Image.merge('RGBA', (*rgb.split(), al))
A = Image.open(ain).convert('RGBA'); out = Image.new('RGBA', (A.width + 512, 512), (0, 0, 0, 0)); out.paste(A, (0, 0)); out.paste(cell, (A.width, 0))
out.save(aout, 'WEBP', quality=90)
cell.save(aout + '.cell.png')
