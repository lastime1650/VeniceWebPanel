# 가로수 잎 아틀라스 (1024×512 webp, 알파): 왼쪽 = 넓은 달걀꼴 잎 뭉치 (ambientCG LeafSet024, 느티·은행 등),
#  오른쪽 = 갈래 잎 뭉치 (ambientCG LeafSet029, 버즘·칠엽수). 둘 다 CC0. 실행: python -I leaf-atlas.py <leafset dir> <out.webp>
import sys, random, math
from PIL import Image, ImageDraw, ImageEnhance
src, out = sys.argv[1], sys.argv[2]
def leaves(name):
    c = Image.open(f'{src}/{name}_1K-JPG_Color.jpg').convert('RGB'); a = Image.open(f'{src}/{name}_1K-JPG_Opacity.jpg').convert('L')
    rgba = c.copy(); rgba.putalpha(a); W = c.width // 3; res = []
    for j in range(3):
        for i in range(3):
            cell = rgba.crop((i * W, j * W, (i + 1) * W, (j + 1) * W)); bb = cell.getchannel('A').point(lambda v: 255 if v > 128 else 0).getbbox()
            if bb: res.append(cell.crop(bb))
    return res
def cluster(L, seed, size_px, n_per_tip, yellow=False):
    rnd = random.Random(seed); im = Image.new('RGBA', (512, 512), (0, 0, 0, 0)); d = ImageDraw.Draw(im); tips = []
    for i in range(9):
        a = -math.pi / 2 + (rnd.random() - 0.5) * 2.4; Ln = 120 + rnd.random() * 120
        x1, y1 = min(430, max(82, 256 + math.cos(a) * Ln)), max(80, 470 + math.sin(a) * Ln * 1.5)
        d.line([(256, 500), (256 + (x1 - 256) * 0.3, 380), (x1, y1)], fill=(52, 42, 32, 255), width=3); tips.append((x1, y1, a))
        for k in range(2):
            x2, y2 = min(440, max(72, x1 + (rnd.random() - 0.5) * 120)), y1 - 20 - rnd.random() * 70; d.line([(x1, y1), (x2, y2)], fill=(52, 42, 32, 255), width=1); tips.append((x2, y2, math.atan2(y2 - y1, x2 - x1)))
    for (cx, cy, base) in tips:
        R = 34 + rnd.random() * 34
        for i in range(n_per_tip):
            ang = rnd.random() * math.tau; r = math.sqrt(rnd.random()) * R
            x, y = cx + math.cos(ang) * r, cy + math.sin(ang) * r * 0.85
            if not (14 < x < 498 and 14 < y < 498): continue
            lf = rnd.choice(L[:7] if not yellow else L)
            s = size_px * (0.75 + rnd.random() * 0.5) / max(lf.size)
            sp = lf.resize((max(2, int(lf.width * s)), max(2, int(lf.height * s))), Image.LANCZOS)
            sp = sp.rotate(-math.degrees(ang) - 90 + (rnd.random() - 0.5) * 60, expand=True, resample=Image.BICUBIC)
            shade = 0.3 + 0.45 * (r / R) + (1 - cy / 512) * 0.15 + rnd.random() * 0.15   # 뭉치 안쪽·아래 어둡게
            rgb = ImageEnhance.Brightness(sp.convert('RGB')).enhance(min(1.05, shade)); rgb.putalpha(sp.getchannel('A'))
            im.alpha_composite(rgb, (int(x - rgb.width / 2), int(y - rgb.height / 2)))
    return im
A = cluster(leaves("a/LeafSet024"), 7, 17, 95)
B = cluster(leaves("b/LeafSet029"), 11, 22, 65)
o = Image.new('RGBA', (1024, 512), (0, 0, 0, 0)); o.paste(A, (0, 0)); o.paste(B, (512, 0))
a = o.getchannel('A').point(lambda v: 255 if v > 110 else 0); o.putalpha(a)
o.save(out, 'WEBP', quality=82, method=6)
