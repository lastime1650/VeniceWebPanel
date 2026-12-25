"""Generate crisp, photo-accurate parody sign art and procedural louvre texture for B18 양재SK허브프리모.
Runs purely inside Antigravity scratch space; reads OFL fonts read-only from c:/VeniceWeb."""
import os, math
from PIL import Image, ImageDraw, ImageFont

OUT = r'c:\VeniceWeb\scripts\seoul\bld\b18_remake\signs'
os.makedirs(OUT, exist_ok=True)

FDIR = r'c:\VeniceWeb\refs\roadview\yangjae\signs\fonts'
FONTS = {
    'black': os.path.join(FDIR, 'blackhansans', 'BlackHanSans-Regular.ttf'),
    'dohyeon': os.path.join(FDIR, 'dohyeon', 'DoHyeon-Regular.ttf'),
    'gothic': os.path.join(FDIR, 'nanumgothic', 'NanumGothic-ExtraBold.ttf'),
    'myeongjo': os.path.join(FDIR, 'nanummyeongjo', 'NanumMyeongjo-ExtraBold.ttf'),
    'batang': os.path.join(FDIR, 'gowunbatang', 'GowunBatang-Bold.ttf'),
    'jua': os.path.join(FDIR, 'jua', 'Jua-Regular.ttf'),
    'brush': os.path.join(FDIR, 'nanumbrushscript', 'NanumBrushScript-Regular.ttf'),
    'bebas': os.path.join(FDIR, 'bebasneue', 'BebasNeue-Regular.ttf'),
    'oswald': os.path.join(FDIR, 'oswald', 'Oswald-VF.ttf'),
    'cinzel': os.path.join(FDIR, 'cinzel', 'Cinzel-VF.ttf'),
    'playfair': os.path.join(FDIR, 'playfairdisplay', 'PlayfairDisplay-VF.ttf'),
}

def load_font(name, size):
    p = FONTS.get(name, FONTS['gothic'])
    return ImageFont.truetype(p, max(8, int(size)))

def draw_fit_text(draw, box, text, font_name, fill, stroke_w=0, stroke_fill=None, align='center'):
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    lo, hi = 8, int(bh * 1.3)
    best = load_font(font_name, lo)
    while lo <= hi:
        mid = (lo + hi) // 2
        f = load_font(font_name, mid)
        bb = draw.textbbox((0, 0), text, font=f, stroke_width=stroke_w)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        if tw <= bw * 0.96 and th <= bh * 0.92:
            best = f
            lo = mid + 1
        else:
            hi = mid - 1
    bb = draw.textbbox((0, 0), text, font=best, stroke_width=stroke_w)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    if align == 'left':
        tx = x0 - bb[0]
    elif align == 'right':
        tx = x1 - tw - bb[0]
    else:
        tx = x0 + (bw - tw) / 2 - bb[0]
    ty = y0 + (bh - th) / 2 - bb[1]
    draw.text((tx, ty), text, font=best, fill=fill, stroke_width=stroke_w, stroke_fill=stroke_fill)

def new_img(w, h, bg=None):
    return Image.new('RGBA', (w, h), bg if bg is not None else (0, 0, 0, 0))

def save(name, im):
    p = os.path.join(OUT, name)
    im.save(p, optimize=True)
    return p

# 0. Procedural crisp metallic horizontal louvre tile (9 bold high-contrast slats so they read clearly even at 100 m!)
def make_louvre_tile():
    W, H = 256, 256
    im = Image.new('RGBA', (W, H), (55, 58, 62, 255))
    d = ImageDraw.Draw(im)
    n_slats = 9
    sh = H / n_slats
    for i in range(n_slats):
        y0 = int(round(i * sh))
        y1 = int(round((i + 1) * sh))
        h = max(6, y1 - y0)
        # Deep crisp dark shadow slot under blade
        d.rectangle([0, y0, W, y0 + int(h * 0.44)], fill=(28, 31, 35, 255))
        # Bright metallic aluminum sloped blade face
        d.rectangle([0, y0 + int(h * 0.44), W, y0 + int(h * 0.86)], fill=(166, 173, 178, 255))
        # Specular top edge lip
        d.rectangle([0, y0 + int(h * 0.44), W, y0 + int(h * 0.58)], fill=(208, 214, 218, 255))
        # Soft lower edge transition
        d.rectangle([0, y0 + int(h * 0.86), W, y1], fill=(92, 97, 102, 255))
    # Subtle vertical frame side borders
    d.rectangle([0, 0, 8, H], fill=(102, 107, 112, 255))
    d.rectangle([W - 8, 0, W, H], fill=(102, 107, 112, 255))
    save('louvre_tile.png', im)

# 1. Crown rooftop sign: SH HUB (high-contrast bold metallic letters readable at 100m, matching ARC1-endA-top!)
def make_crown_hub():
    im = new_img(680, 170)
    d = ImageDraw.Draw(im)
    # Bold warm coral-red & gold wing emblem (parody) with crisp silver outline
    d.polygon([(24, 130), (74, 28), (122, 62), (78, 136)], fill=(214, 62, 38, 255), outline=(238, 240, 242, 255))
    d.polygon([(92, 52), (154, 18), (160, 74), (104, 102)], fill=(240, 146, 36, 255), outline=(238, 240, 242, 255))
    # Ultra-crisp heavy dark slate-navy SH HUB letters with thick bright silver bevel stroke
    draw_fit_text(d, (166, 10, 666, 158), 'SH HUB', 'black', (36, 48, 62, 255), stroke_w=6, stroke_fill=(232, 238, 242, 255))
    save('crown_hub.png', im)

# 2. SW 4F top sign band (7 signs)
def make_sw_4f():
    # B18-05: GODA ART
    im = new_img(360, 84)
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (8, 8, 352, 76), 'GODA ART', 'oswald', (244, 246, 248, 255), stroke_w=3, stroke_fill=(28, 32, 38, 255))
    save('sw_4f_01_goda.png', im)

    # B18-06: 하중당 한의원
    im = new_img(520, 110, (240, 241, 238, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 519, 109], outline=(165, 170, 174, 255), width=3)
    draw_fit_text(d, (16, 12, 285, 98), '하중당', 'batang', (52, 116, 186, 255), stroke_w=1, stroke_fill=(40, 92, 150, 255))
    draw_fit_text(d, (292, 16, 504, 94), '한의원', 'gothic', (66, 70, 74, 255))
    save('sw_4f_02_hajung.png', im)

    # B18-07: 엘리치과의원
    im = new_img(480, 100)
    d = ImageDraw.Draw(im)
    # Beige round emblem + subtle dark border
    d.ellipse([12, 12, 88, 88], fill=(214, 196, 158, 255), outline=(120, 98, 62, 255), width=4)
    d.polygon([(50, 24), (34, 72), (50, 62), (66, 72)], fill=(120, 98, 62, 255))
    draw_fit_text(d, (104, 10, 470, 90), '엘리치과의원', 'gothic', (74, 62, 42, 255), stroke_w=3, stroke_fill=(232, 234, 236, 255))
    save('sw_4f_03_el.png', im)

    # B18-10: 장어·복·참게 근산수산 (warm beige box)
    im = new_img(520, 110, (224, 210, 184, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 519, 109], outline=(110, 96, 76, 255), width=4)
    draw_fit_text(d, (14, 12, 412, 98), '장어·복·참게', 'myeongjo', (48, 38, 30, 255))
    d.rectangle([422, 18, 504, 92], fill=(176, 58, 46, 255))
    draw_fit_text(d, (426, 20, 500, 56), '근산', 'gothic', (245, 240, 232, 255))
    draw_fit_text(d, (426, 54, 500, 90), '수산', 'gothic', (245, 240, 232, 255))
    save('sw_4f_04_jangeo.png', im)

    # B18-11: 강남성무안과의원 2F
    im = new_img(580, 100, (32, 48, 68, 255))
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (12, 12, 240, 88), '강남성무', 'dohyeon', (245, 246, 248, 255))
    draw_fit_text(d, (242, 12, 355, 88), '안과', 'dohyeon', (246, 198, 24, 255))
    draw_fit_text(d, (356, 12, 468, 88), '의원', 'dohyeon', (245, 246, 248, 255))
    d.ellipse([482, 12, 562, 88], fill=(246, 198, 24, 255))
    draw_fit_text(d, (488, 22, 556, 78), '2F', 'oswald', (24, 28, 34, 255))
    save('sw_4f_05_eye.png', im)

    # B18-12: 하늘 통증의원 4F
    im = new_img(460, 100)
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (8, 12, 148, 88), '하늘', 'dohyeon', (236, 240, 244, 255), stroke_w=3, stroke_fill=(32, 40, 50, 255))
    draw_fit_text(d, (154, 12, 344, 88), '통증의원', 'dohyeon', (218, 84, 50, 255), stroke_w=2, stroke_fill=(245, 245, 245, 255))
    draw_fit_text(d, (352, 14, 452, 86), '4F', 'oswald', (224, 96, 48, 255), stroke_w=2, stroke_fill=(245, 245, 245, 255))
    save('sw_4f_06_haneul.png', im)

    # EDDI beauty lab (rightmost 4F sign)
    im = new_img(440, 96, (34, 46, 60, 255))
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (16, 12, 212, 84), 'EDDI', 'oswald', (244, 246, 248, 255))
    draw_fit_text(d, (218, 28, 426, 76), 'beauty lab', 'playfair', (212, 220, 228, 255))
    save('sw_4f_07_eddi.png', im)

# 3. SW 3F-4F middle sign band (4 signs)
def make_sw_3f():
    # B18-08: 미대입시명문 고도미슬학원 SINCE 1982
    im = new_img(1024, 104, (244, 244, 240, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 1023, 103], outline=(185, 188, 190, 255), width=3)
    draw_fit_text(d, (18, 16, 300, 90), '미대입시명문', 'black', (46, 106, 198, 255))
    draw_fit_text(d, (320, 10, 680, 94), '고도미슬학원', 'black', (206, 56, 76, 255))
    draw_fit_text(d, (704, 16, 858, 88), 'SINCE', 'oswald', (54, 152, 104, 255))
    draw_fit_text(d, (866, 16, 1006, 88), '1982', 'oswald', (206, 56, 76, 255))
    save('sw_3f_01_godo.png', im)

    # B18-13: m 연세윤재성의원 마취통증의학과
    im = new_img(640, 110, (238, 136, 46, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 639, 109], outline=(196, 104, 28, 255), width=3)
    draw_fit_text(d, (16, 8, 118, 102), 'm', 'playfair', (252, 250, 246, 255))
    d.rectangle([124, 18, 129, 92], fill=(252, 250, 246, 255))
    draw_fit_text(d, (140, 14, 496, 94), '연세윤재성의원', 'dohyeon', (58, 40, 26, 255))
    draw_fit_text(d, (502, 20, 628, 54), '마취통증', 'gothic', (64, 44, 28, 255))
    draw_fit_text(d, (502, 56, 628, 90), '의학과', 'gothic', (64, 44, 28, 255))
    save('sw_3f_02_yonsei.png', im)

    # Dark sleek clinic sign right-center
    im = new_img(560, 100, (32, 38, 48, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 559, 99], outline=(72, 82, 94, 255), width=3)
    d.ellipse([20, 20, 80, 80], outline=(188, 204, 218, 255), width=4)
    draw_fit_text(d, (96, 16, 390, 84), '양재세움의원', 'gothic', (236, 240, 244, 255))
    draw_fit_text(d, (400, 28, 544, 76), '527-2050', 'oswald', (180, 198, 214, 255))
    save('sw_3f_03_seum.png', im)

    # Far-right green dental sign: 윤재훈 치과 578-2875
    im = new_img(540, 100, (48, 142, 82, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 539, 99], outline=(34, 106, 60, 255), width=3)
    draw_fit_text(d, (18, 12, 338, 88), '윤재훈 치과', 'dohyeon', (246, 232, 96, 255))
    draw_fit_text(d, (348, 22, 524, 80), '578-2875', 'oswald', (245, 248, 246, 255))
    save('sw_3f_04_yoon.png', im)

# 4. SW 2F-3F lower sign band (2 signs)
def make_sw_2f():
    # 오박피부과의원 3F (warm orange band)
    im = new_img(640, 100, (234, 134, 42, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 639, 99], outline=(190, 102, 26, 255), width=3)
    draw_fit_text(d, (24, 12, 512, 88), '차앤박피부과의원'.replace('차앤박', '오앤박'), 'dohyeon', (42, 34, 28, 255))
    draw_fit_text(d, (526, 16, 622, 84), '3F', 'oswald', (252, 248, 242, 255))
    save('sw_2f_01_skin.png', im)

    # 원조 찌개집 1979 무료주차
    im = new_img(580, 100, (246, 246, 244, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 579, 99], outline=(188, 192, 196, 255), width=3)
    d.polygon([(52, 16), (86, 50), (52, 84), (18, 50)], fill=(66, 134, 198, 255))
    draw_fit_text(d, (26, 32, 78, 68), '원조', 'gothic', (250, 250, 250, 255))
    draw_fit_text(d, (100, 12, 340, 88), '찌개집', 'myeongjo', (198, 46, 58, 255))
    draw_fit_text(d, (346, 24, 444, 78), '1979', 'oswald', (72, 76, 82, 255))
    d.rectangle([456, 22, 562, 78], fill=(64, 106, 178, 255))
    draw_fit_text(d, (462, 28, 556, 72), '무료주차', 'gothic', (248, 248, 250, 255))
    save('sw_2f_02_jjigae.png', im)

# 5. West curved corner signs (동빈치과, FITNESS, SH HUB PRIMO)
def make_west_signs():
    # 동빈치과 (silver fascia channel letters)
    im = new_img(420, 104)
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (10, 8, 410, 96), '동빈치과', 'black', (236, 238, 240, 255), stroke_w=4, stroke_fill=(68, 72, 76, 255))
    save('west_dongbin.png', im)

    # FITNESS on 3F curved glass
    im = new_img(360, 84, (44, 48, 54, 230))
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (14, 10, 250, 74), 'FITNESS', 'oswald', (242, 244, 246, 255))
    d.rectangle([264, 14, 344, 70], fill=(208, 54, 48, 255))
    draw_fit_text(d, (270, 18, 338, 66), 'PRIMO', 'oswald', (250, 250, 250, 255))
    save('west_fitness.png', im)

    # 1F entrance canopy fascia: SH HUB PRIMO
    im = new_img(420, 64, (52, 56, 62, 255))
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (18, 10, 402, 54), 'SH HUB PRIMO', 'oswald', (230, 234, 238, 255))
    save('west_canopy.png', im)

# 6. East face F1 signs (곱창왕김형재, INFORMATION, 강남성무안과, 세무사 한지호, HATSUKOI OKA, 꼬꼬옥, SE blades)
def make_east_signs():
    # B18-01: 곱창왕김형재
    im = new_img(640, 168, (40, 102, 86, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 639, 167], outline=(24, 68, 56, 255), width=4)
    # Parody cartoon emblem upper-right (two cheerful chefs raising arms)
    d.polygon([(405, 84), (442, 28), (528, 28), (566, 84)], fill=(196, 68, 56, 255))
    d.ellipse([434, 22, 474, 62], fill=(236, 186, 146, 255), outline=(60, 40, 30, 255), width=2)
    d.ellipse([496, 22, 536, 62], fill=(236, 186, 146, 255), outline=(60, 40, 30, 255), width=2)
    # White small plate on left
    d.rectangle([28, 86, 174, 126], fill=(242, 242, 236, 255))
    draw_fit_text(d, (32, 90, 170, 122), '한우곱창전문점', 'gothic', (46, 50, 48, 255))
    draw_fit_text(d, (192, 68, 620, 156), '곱창왕김형재', 'black', (246, 246, 242, 255), stroke_w=3, stroke_fill=(32, 72, 60, 255))
    save('east_gopchang.png', im)

    # East entrance INFORMATION tenant directory board
    im = new_img(256, 320, (196, 200, 204, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 255, 52], fill=(42, 46, 52, 255))
    draw_fit_text(d, (14, 10, 242, 44), 'INFORMATION', 'oswald', (236, 240, 244, 255))
    floors = ['4F  오앤박피부과 · 하늘통증', '3F  고도미슬 · 연세윤재성', '2F  강남성무안과 · 엘리치과', '1F  곱창왕 · 하츠코이 · 카페', 'B1  아케이드 · 주차장']
    for idx, line in enumerate(floors):
        y = 64 + idx * 48
        d.line([(12, y + 40), (244, y + 40)], fill=(138, 142, 148, 255), width=2)
        draw_fit_text(d, (14, y + 4, 242, y + 36), line, 'gothic', (44, 48, 54, 255), align='left')
    save('east_info.png', im)

    # B18-02: 강남성무 안과 2층 (vertical dark window film)
    im = new_img(192, 440, (44, 48, 54, 248))
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (12, 16, 180, 88), '강남성무', 'dohyeon', (244, 246, 248, 255))
    draw_fit_text(d, (12, 96, 180, 212), '안과', 'black', (244, 246, 248, 255))
    d.rectangle([16, 234, 176, 240], fill=(140, 148, 156, 255))
    draw_fit_text(d, (12, 258, 180, 312), '양재허브프리무', 'gothic', (218, 224, 230, 255))
    draw_fit_text(d, (24, 326, 168, 418), '2층', 'black', (244, 246, 248, 255))
    save('east_eye_film.png', im)

    # B18-03: 세무사 한지호 (4F East glass letters)
    im = new_img(480, 72)
    d = ImageDraw.Draw(im)
    draw_fit_text(d, (12, 8, 468, 64), '세무사  한 지 호', 'gothic', (242, 246, 248, 255), stroke_w=2, stroke_fill=(44, 62, 66, 255))
    save('east_tax_film.png', im)

    # HATSUKOI OKA izakaya fascia (black wood + bronze letters + star)
    im = new_img(540, 110, (34, 34, 36, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 539, 109], outline=(62, 58, 54, 255), width=3)
    # 5-point yellow star badge on left
    cx, cy, r1, r2 = 52, 54, 30, 12
    pts = []
    for k in range(10):
        ang = math.radians(-90 + k * 36)
        r = r1 if k % 2 == 0 else r2
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    d.polygon(pts, fill=(234, 192, 46, 255))
    draw_fit_text(d, (104, 18, 518, 92), 'HATSUKOI  OKA', 'cinzel', (188, 174, 152, 255))
    save('east_izakaya.png', im)

    # Forest-green restaurant with Golden Rooster emblem (north-most East bay)
    im = new_img(440, 140, (28, 72, 52, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([8, 8, 431, 131], outline=(52, 106, 78, 255), width=4)
    # Stylized golden rooster emblem centered
    d.ellipse([186, 48, 254, 106], fill=(224, 182, 58, 255))
    d.polygon([(234, 52), (258, 22), (272, 48), (248, 70)], fill=(224, 182, 58, 255))
    d.polygon([(188, 66), (156, 36), (172, 86), (196, 94)], fill=(214, 168, 46, 255))
    d.rectangle([210, 104, 220, 124], fill=(224, 182, 58, 255))
    d.rectangle([228, 104, 238, 124], fill=(224, 182, 58, 255))
    save('east_rooster.png', im)

    # SE vertical stacked blade signs (6 small square tenant plates)
    im = new_img(128, 640)
    d = ImageDraw.Draw(im)
    blades = [
        ((240, 240, 238, 255), (36, 40, 44, 255), '윤재훈\n치과'),
        ((42, 48, 58, 255), (242, 244, 246, 255), 'EDDI\n헤어'),
        ((236, 236, 232, 255), (42, 92, 156, 255), '하중당\n한의원'),
        ((48, 132, 88, 255), (246, 246, 242, 255), '성무\n안과'),
        ((240, 240, 238, 255), (186, 56, 52, 255), '고도\n미술'),
        ((38, 42, 48, 255), (238, 240, 242, 255), '세움\n의원'),
    ]
    for i, (bg, fg, txt) in enumerate(blades):
        y0 = 8 + i * 104
        d.rectangle([8, y0, 120, y0 + 92], fill=bg, outline=(120, 124, 128, 255), width=3)
        l1, l2 = txt.split('\n')
        draw_fit_text(d, (14, y0 + 8, 114, y0 + 48), l1, 'dohyeon', fg)
        draw_fit_text(d, (14, y0 + 48, 114, y0 + 86), l2, 'dohyeon', fg)
    save('se_blades.png', im)

make_louvre_tile()
make_crown_hub()
make_sw_4f()
make_sw_3f()
make_sw_2f()
make_west_signs()
make_east_signs()

# Build a contact sheet for visual verification
files = sorted(f for f in os.listdir(OUT) if f.endswith('.png') and f != '_contact_sheet.png')
cols = 4
cw, ch = 360, 150
rows = math.ceil(len(files) / cols)
sheet = Image.new('RGB', (cols * cw, rows * ch), (42, 46, 52))
sd = ImageDraw.Draw(sheet)
for idx, fn in enumerate(files):
    im = Image.open(os.path.join(OUT, fn)).convert('RGBA')
    r, c = divmod(idx, cols)
    im.thumbnail((cw - 16, ch - 30), Image.Resampling.LANCZOS)
    ox = c * cw + (cw - im.width) // 2
    oy = r * ch + 24 + (ch - 30 - im.height) // 2
    sheet.paste(im, (ox, oy), im)
    sd.text((c * cw + 8, r * ch + 4), fn, fill=(210, 220, 232))
sheet.save(os.path.join(OUT, '_contact_sheet.jpg'), quality=92)
print(f'Generated {len(files)} textures; total KB = {sum(os.path.getsize(os.path.join(OUT, f)) for f in files) / 1024:.1f}')


# Pack opaque & alpha sign atlases with 6px padding so all 24 signs draw in just 2 draw calls!
import json
def pack_atlas(names, out_name, W=2048, pad=8, bg=(0, 0, 0, 0)):
    items = []
    for n in names:
        im = Image.open(os.path.join(OUT, n)).convert('RGBA')
        items.append((n, im))
    items.sort(key=lambda x: -x[1].height)
    x, y, row_h = pad, pad, 0
    placed = []
    for n, im in items:
        if x + im.width + pad > W:
            x = pad
            y += row_h + pad
            row_h = 0
        placed.append((n, im, x, y))
        x += im.width + pad
        row_h = max(row_h, im.height)
    H_raw = y + row_h + pad
    # Next power of two height
    H = 1
    while H < H_raw:
        H *= 2
    atlas = Image.new('RGBA', (W, H), bg)
    uvs = {}
    for n, im, px, py in placed:
        # Extrude 2px border for opaque items to prevent mip bleed
        if bg[3] == 255:
            # copy edges
            for dx in (-2, -1, 1, 2):
                atlas.paste(im, (px + dx, py))
            for dy in (-2, -1, 1, 2):
                atlas.paste(im, (px, py + dy))
        atlas.paste(im, (px, py), im if bg[3] == 0 else None)
        # Blender UV: u=0 left, v=0 bottom!
        u0 = px / W
        u1 = (px + im.width) / W
        v1 = 1.0 - (py / H)
        v0 = 1.0 - ((py + im.height) / H)
        uvs[n] = [u0, v0, u1, v1, im.width, im.height]
    atlas.save(os.path.join(OUT, out_name), optimize=True)
    return uvs, (W, H)

OPAQUE_SIGNS = [
    'sw_4f_02_hajung.png', 'sw_4f_04_jangeo.png', 'sw_4f_05_eye.png', 'sw_4f_07_eddi.png',
    'sw_3f_01_godo.png', 'sw_3f_02_yonsei.png', 'sw_3f_03_seum.png', 'sw_3f_04_yoon.png',
    'sw_2f_01_skin.png', 'sw_2f_02_jjigae.png', 'west_fitness.png', 'west_canopy.png',
    'east_gopchang.png', 'east_info.png', 'east_eye_film.png', 'east_izakaya.png', 'east_rooster.png',
]
ALPHA_SIGNS = [
    'crown_hub.png', 'sw_4f_01_goda.png', 'sw_4f_03_el.png', 'sw_4f_06_haneul.png',
    'west_dongbin.png', 'east_tax_film.png', 'se_blades.png',
]
uv_op, sz_op = pack_atlas(OPAQUE_SIGNS, 'atlas_opaque.png', W=2048, pad=10, bg=(42, 46, 50, 255))
uv_al, sz_al = pack_atlas(ALPHA_SIGNS, 'atlas_alpha.png', W=1024, pad=10, bg=(0, 0, 0, 0))
meta = {
    'opaque': {'file': os.path.join(OUT, 'atlas_opaque.png'), 'size': sz_op, 'uvs': uv_op},
    'alpha': {'file': os.path.join(OUT, 'atlas_alpha.png'), 'size': sz_al, 'uvs': uv_al},
    'louvre': {'file': os.path.join(OUT, 'louvre_tile.png')},
}
json.dump(meta, open(os.path.join(OUT, 'atlas_uv.json'), 'w', encoding='utf8'), indent=2)
print('Packed atlases:', sz_op, f'{os.path.getsize(os.path.join(OUT, "atlas_opaque.png"))/1024:.1f}KB',
      sz_al, f'{os.path.getsize(os.path.join(OUT, "atlas_alpha.png"))/1024:.1f}KB',
      'louvre', f'{os.path.getsize(os.path.join(OUT, "louvre_tile.png"))/1024:.1f}KB')

