# 수종별 잔가지 잎 카드 (512², 알파): 실제 잎 크기로 — 카드 한 장 = card_m 미터, 잎 길이 leaf_m 미터 (사진 검토 2026-12-09: 잎 덩이가 5배 커 보였음)
#  잎 그림은 ambientCG LeafSet024(달걀꼴)/029(갈래) CC0 스캔 (refs/dl/leafset, 이 PC). 실행: python -I scripts/seoul/twig-cards.py <leafset dir> <out dir>
import sys, random, math, os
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
OV, LB = leaves('a/LeafSet024'), leaves('b/LeafSet029')
PX = 512
ASPECT = 1.0
def put(im, lf, x, y, L_px, ang, shade):
    s = L_px / max(lf.size); sp = lf.resize((max(2, int(lf.width * s / ASPECT)), max(2, int(lf.height * s))), Image.LANCZOS)   # ASPECT: 잎을 가늘게 (느티 길쭉한 달걀꼴)
    sp = sp.rotate(-math.degrees(ang) - 90, expand=True, resample=Image.BICUBIC)   # 잎 끝이 ang 방향
    rgb = ImageEnhance.Brightness(sp.convert('RGB')).enhance(shade); rgb.putalpha(sp.getchannel('A'))
    im.alpha_composite(rgb, (int(x - rgb.width / 2), int(y - rgb.height / 2)))
def twig(seed, card_m, leaf_m, L, mode):
    rnd = random.Random(seed); im = Image.new('RGBA', (PX, PX), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    Lp = leaf_m / card_m * PX
    # 잔가지: 아래 가운데에서 위로 갈래 3–5개, 마디마다 어긋나기 잎 (느티: 2줄 어긋나기, 잎자루 짧게)
    shoots = [(256, 505, -math.pi / 2 + (rnd.random() - 0.5) * 2.2) for _ in range(rnd.randint(4, 6))]
    for (x, y, a) in shoots:
        n = rnd.randint(6, 9) if mode != 'palm' else rnd.randint(3, 4); step = (430 / n) * (0.8 + rnd.random() * 0.3)
        for k in range(n):
            a += (rnd.random() - 0.5) * 0.25; x2, y2 = x + math.cos(a) * step, y + math.sin(a) * step
            if not (20 < x2 < 492 and 20 < y2 < 500): break
            d.line([(x, y), (x2, y2)], fill=(58, 46, 36, 255), width=max(1, int(3 - k * 0.3)))
            side = 1 if k % 2 else -1; frac = k / n
            if mode == 'palm':   # 칠엽수: 끝에 손꼴 겹잎 (작은 잎 5–7장이 부채처럼)
                if k >= n - 2:
                    for q in range(rnd.randint(5, 7)): put(im, rnd.choice(OV[:7]), x2 + math.cos(a + (q - 3) * 0.45) * Lp * 0.45, y2 + math.sin(a + (q - 3) * 0.45) * Lp * 0.45, Lp * (0.7 + 0.3 * (1 - abs(q - 3) / 3)), a + (q - 3) * 0.45, 0.55 + rnd.random() * 0.4)
            else:
                la = a + side * (0.7 + rnd.random() * 0.4); ll = Lp * (0.7 + 0.5 * rnd.random()) * (0.75 + 0.35 * frac)
                put(im, rnd.choice(L), x2 + math.cos(la) * ll * 0.45, y2 + math.sin(la) * ll * 0.45, ll, la, 0.5 + 0.45 * rnd.random() + 0.1 * (1 - y2 / 512))
                if mode == 'dense' and rnd.random() < 0.6:
                    la = a - side * (0.6 + rnd.random() * 0.4); ll *= 0.85; put(im, rnd.choice(L), x2 + math.cos(la) * ll * 0.45, y2 + math.sin(la) * ll * 0.45, ll, la, 0.5 + 0.45 * rnd.random())
            x, y = x2, y2
        # 끝 잎
        put(im, rnd.choice(L), x + math.cos(a) * Lp * 0.4, y + math.sin(a) * Lp * 0.4, Lp * 0.8, a, 0.75 + 0.25 * rnd.random())
    a = im.getchannel('A').point(lambda v: 255 if v > 110 else 0); im.putalpha(a)
    return im
os.makedirs(out, exist_ok=True)
SPEC = {   # 카드 0.5 m, 잎 길이 (m)
  'zelkova':  (11, 0.5, 0.06, OV[:7], 'dense'),
  'ginkgo':   (22, 0.5, 0.065, OV[:7], 'dense'),
  'plane':    (33, 0.7, 0.16, LB, 'alt'),
  'chestnut': (44, 0.9, 0.22, OV[:7], 'palm'),   # 2026-12-10 조정자 p25: 칠엽수 손꼴 겹잎 — 작은잎 5–7 장, 길쭉한 거꿀달걀꼴 15–25 cm (가로 1 : 세로 2.6), 잎 전체 40–50 cm
}
for k, (seed, cm, lm, L, mode) in SPEC.items():
    ASPECT = 1.7 if k in ('zelkova', 'ginkgo') else 2.6 if k == 'chestnut' else 1.0
    twig(seed, cm, lm, L, mode).save(f'{out}/twig_{k}.png'); print(k, cm, lm)
