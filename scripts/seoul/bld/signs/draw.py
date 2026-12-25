"""Draw parody signs fresh (vector-style, PIL) from the sign inventory and pack them into atlas pages.
  python scripts/seoul/bld/signs/draw.py [--sheet B18,B10]   (all signs in refs/roadview/yangjae/signs/inventory.json)
Writes
  refs/roadview/yangjae/signs/preview/atlas-<n>.png   RGBA, 2048², sign faces (flat signs + face art for 3D letters)
  refs/roadview/yangjae/signs/preview/yangjae.signs.json placements (parody text only, no real names), atlas rects, 3D model refs
  refs/roadview/yangjae/signs/<B>/parody.jpg  local review sheet: road-view crop | parody (local only)
No photo pixels are used: every sign is drawn from its design record (fonts: OFL, refs/roadview/yangjae/signs/fonts/SOURCES.md).

Design record (inventory 'design'):
  bg: '#rrggbb' | null (letters straight on the wall) | {'grad': ['#top', '#bottom']}
  radius: corner radius (m), border: {'w': m, 'c': '#..'}
  items: list, coordinates in metres from the sign's top-left (x right, y down):
    {'t':'text', 's':'글자', 'x','y','w','h' (box), 'font': a key of FONTS (fonts/SOURCES.md), 'wt':100..900, 'c':'#..', 'align':'l|c|r',
     'stroke': {'w': m, 'c': '#..'}, 'vertical': bool, 'track': letter spacing (em), 'italic': skew}
    {'t':'rect', 'x','y','w','h','c','r'}   {'t':'circle', 'cx','cy','r','c', 'ring': width m}
    {'t':'poly', 'pts': [[x,y],...], 'c'}   {'t':'line', 'pts', 'w', 'c'}
    {'t':'icon', 'name': 'cross|tooth|pill|eye|ear|leaf|cup|fork|scissors|arrow-r|arrow-l|P|phone|heart|star|drop', 'x','y','s','c'}
"""
import json, math, os, sys, hashlib
from PIL import Image, ImageDraw, ImageFont
R = 'refs/roadview/yangjae/signs/'
OUT = 'refs/roadview/yangjae/signs/preview/'   # never public/ (vite reloads; signs ship in the Blender models). An in-engine ?signs=1 check copies these in and out inside one render-lock run.
_FD = 'refs/roadview/yangjae/signs/fonts/'   # OFL Google Fonts, see fonts/SOURCES.md
FONTS = {'sans': 'C:/Windows/Fonts/NotoSansKR-VF.ttf', 'serif': 'C:/Windows/Fonts/NotoSerifKR-VF.ttf',
         'brush': _FD + 'nanumbrushscript/NanumBrushScript-Regular.ttf', 'pen': _FD + 'nanumpenscript/NanumPenScript-Regular.ttf',
         'heavy': _FD + 'blackhansans/BlackHanSans-Regular.ttf', 'dohyeon': _FD + 'dohyeon/DoHyeon-Regular.ttf', 'round': _FD + 'jua/Jua-Regular.ttf',
         'songmyung': _FD + 'songmyung/SongMyung-Regular.ttf', 'myeongjo': _FD + 'nanummyeongjo/NanumMyeongjo-Regular.ttf',
         'myeongjo-xb': _FD + 'nanummyeongjo/NanumMyeongjo-ExtraBold.ttf', 'batang': _FD + 'gowunbatang/GowunBatang-Bold.ttf',
         'gothic-xb': _FD + 'nanumgothic/NanumGothic-ExtraBold.ttf', 'gugi': _FD + 'gugi/Gugi-Regular.ttf', 'yeonsung': _FD + 'yeonsung/YeonSung-Regular.ttf',
         'jp-sans': _FD + 'notosansjp/NotoSansJP-VF.ttf', 'jp-serif': _FD + 'notoserifjp/NotoSerifJP-VF.ttf', 'jp-hand': _FD + 'kleeone/KleeOne-SemiBold.ttf', 'jp-brush': _FD + 'yujisyuku/YujiSyuku-Regular.ttf', 'jp-soft': _FD + 'zenkurenaido/ZenKurenaido-Regular.ttf',
         'script': _FD + 'dancingscript/DancingScript-VF.ttf', 'didone': _FD + 'playfairdisplay/PlayfairDisplay-VF.ttf', 'caps-serif': _FD + 'cinzel/Cinzel-VF.ttf',
         'condensed': _FD + 'oswald/Oswald-VF.ttf', 'bebas': _FD + 'bebasneue/BebasNeue-Regular.ttf'}
PXM = 72             # px per metre on the atlas (1.4 cm/px: finer than a road-view pixel beyond ~6 m; phone budget)
PAGE = 2048
SS = 2               # supersampling for clean edges
_fc = {}


def font(kind, wt, px):
    k = (kind, wt, px)
    if k not in _fc:
        f = ImageFont.truetype(FONTS.get(kind, FONTS['sans']), px)
        try:
            lo, hi = f.get_variation_axes()[0]['minimum'], f.get_variation_axes()[0]['maximum']
            f.set_variation_by_axes([max(lo, min(hi, wt))])
        except Exception: pass
        _fc[k] = f
    return _fc[k]


def hexc(c, a=255):
    c = c.lstrip('#'); return (int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), a)


def fit_text(s, kind, wt, bw, bh, track=0.0):
    """largest pixel size whose ink fits bw×bh (px)"""
    lo, hi = 4, max(6, int(bh * 1.6))
    while lo < hi:
        mid = (lo + hi + 1) // 2; f = font(kind, wt, mid)
        w = sum(f.getlength(ch) for ch in s) + track * mid * max(0, len(s) - 1)
        x0, y0, x1, y1 = f.getbbox(s)
        if w <= bw and (y1 - y0) <= bh: lo = mid
        else: hi = mid - 1
    return lo


def draw_text(im, it, k):
    if it.get('rot'):   # glyph rotated about its box centre (letters following an arc)
        lay = Image.new('RGBA', im.size, (0, 0, 0, 0)); draw_text(lay, dict(it, rot=0), k)
        cx, cy = (it['x'] + it['w'] / 2) * k, (it['y'] + it['h'] / 2) * k
        im.alpha_composite(lay.rotate(-it['rot'], resample=Image.BICUBIC, center=(cx, cy))); return
    d = ImageDraw.Draw(im)
    kind, wt = it.get('font', 'sans'), it.get('wt', 700)
    c = hexc(it.get('c', '#111111')); s = it['s']
    bx, by, bw, bh = it['x'] * k, it['y'] * k, it['w'] * k, it['h'] * k
    track = it.get('track', 0.0)
    st = it.get('stroke'); sw = int(round(st['w'] * k)) if st else 0
    if it.get('vertical'):
        n = len(s); step = bh / n
        px = fit_text('가', kind, wt, bw - 2 * sw, step * 0.92 - 2 * sw)
        f = font(kind, wt, px)
        for i, ch in enumerate(s):
            x0, y0, x1, y1 = f.getbbox(ch)
            cx = bx + bw / 2 - (x0 + x1) / 2; cy = by + step * (i + 0.5) - (y0 + y1) / 2
            d.text((cx, cy), ch, font=f, fill=c, stroke_width=sw, stroke_fill=hexc(st['c']) if st else None)
        return
    sk = it.get('italic', 0)
    bx += abs(sk) * bh / 2; bw -= abs(sk) * bh   # italic skew stays inside the box
    px = fit_text(s, kind, wt, bw - 2 * sw, bh - 2 * sw, track)
    f = font(kind, wt, px)
    widths = [f.getlength(ch) for ch in s]; tw = sum(widths) + track * px * max(0, len(s) - 1)
    x0, y0, x1, y1 = f.getbbox(s)
    al = it.get('align', 'c')
    x = bx + sw if al == 'l' else bx + bw - tw - sw if al == 'r' else bx + (bw - tw) / 2
    y = by + (bh - (y1 - y0)) / 2 - y0
    if sk:
        lay = Image.new('RGBA', im.size, (0, 0, 0, 0)); dl = ImageDraw.Draw(lay)
    else:
        lay, dl = None, d
    if track:
        xx = x
        for ch, w in zip(s, widths):
            dl.text((xx, y), ch, font=f, fill=c, stroke_width=sw, stroke_fill=hexc(st['c']) if st else None); xx += w + track * px
    else:
        dl.text((x, y), s, font=f, fill=c, stroke_width=sw, stroke_fill=hexc(st['c']) if st else None)
    if lay is not None:
        cy = by + bh / 2
        lay = lay.transform(lay.size, Image.AFFINE, (1, sk, -sk * cy, 0, 1, 0), resample=Image.BICUBIC)
        im.alpha_composite(lay)


def icon(d, it, k):
    """small generic pictograms drawn from primitives (never a copied mark)"""
    n, x, y, s, c = it['name'], it['x'] * k, it['y'] * k, it['s'] * k, hexc(it.get('c', '#ffffff'))
    w = max(1, int(s * 0.12))
    if n == 'cross':
        a = s * 0.32; d.rectangle([x + s / 2 - a / 2, y, x + s / 2 + a / 2, y + s], fill=c); d.rectangle([x, y + s / 2 - a / 2, x + s, y + s / 2 + a / 2], fill=c)
    elif n == 'tooth':
        d.rounded_rectangle([x + s * 0.1, y, x + s * 0.9, y + s * 0.55], radius=s * 0.22, fill=c)
        d.polygon([(x + s * 0.1, y + s * 0.4), (x + s * 0.3, y + s), (x + s * 0.45, y + s * 0.55), (x + s * 0.55, y + s * 0.55), (x + s * 0.7, y + s), (x + s * 0.9, y + s * 0.4)], fill=c)
    elif n == 'pill':
        d.rounded_rectangle([x, y + s * 0.3, x + s, y + s * 0.7], radius=s * 0.2, fill=c)
    elif n == 'eye':
        d.ellipse([x, y + s * 0.25, x + s, y + s * 0.75], outline=c, width=w); d.ellipse([x + s * 0.35, y + s * 0.35, x + s * 0.65, y + s * 0.65], fill=c)
    elif n == 'ear':
        d.arc([x + s * 0.1, y, x + s * 0.9, y + s * 0.8], 180, 90, fill=c, width=w); d.line([x + s * 0.5, y + s * 0.8, x + s * 0.35, y + s], fill=c, width=w)
    elif n == 'leaf':
        d.ellipse([x, y + s * 0.2, x + s, y + s * 0.8], fill=c)
    elif n == 'cup':
        d.polygon([(x + s * 0.15, y + s * 0.2), (x + s * 0.85, y + s * 0.2), (x + s * 0.72, y + s), (x + s * 0.28, y + s)], fill=c)
    elif n == 'heart':
        d.ellipse([x, y, x + s * 0.55, y + s * 0.55], fill=c); d.ellipse([x + s * 0.45, y, x + s, y + s * 0.55], fill=c)
        d.polygon([(x + s * 0.03, y + s * 0.38), (x + s * 0.97, y + s * 0.38), (x + s / 2, y + s)], fill=c)
    elif n == 'star':
        pts = [(x + s / 2 + s / 2 * (1 if i % 2 == 0 else 0.42) * math.sin(i * math.pi / 5), y + s / 2 - s / 2 * (1 if i % 2 == 0 else 0.42) * math.cos(i * math.pi / 5)) for i in range(10)]
        d.polygon(pts, fill=c)
    elif n == 'drop':
        d.ellipse([x + s * 0.15, y + s * 0.3, x + s * 0.85, y + s], fill=c); d.polygon([(x + s * 0.18, y + s * 0.6), (x + s / 2, y), (x + s * 0.82, y + s * 0.6)], fill=c)
    elif n in ('arrow-r', 'arrow-l'):
        pts = [(0, 0.35), (0.55, 0.35), (0.55, 0.1), (1, 0.5), (0.55, 0.9), (0.55, 0.65), (0, 0.65)]
        if n == 'arrow-l': pts = [(1 - u, v) for u, v in pts]
        d.polygon([(x + u * s, y + v * s) for u, v in pts], fill=c)
    elif n == 'P':
        d.rounded_rectangle([x, y, x + s, y + s], radius=s * 0.15, fill=c)
        f = font('sans', 900, int(s * 0.8)); b = f.getbbox('P'); d.text((x + (s - (b[2] - b[0])) / 2 - b[0], y + (s - (b[3] - b[1])) / 2 - b[1]), 'P', font=f, fill=hexc(it.get('fg', '#ffffff')))
    elif n == 'phone':
        d.rounded_rectangle([x + s * 0.25, y, x + s * 0.75, y + s], radius=s * 0.08, outline=c, width=w)
    elif n == 'scissors':
        d.ellipse([x, y + s * 0.6, x + s * 0.35, y + s], outline=c, width=w); d.ellipse([x + s * 0.65, y + s * 0.6, x + s, y + s], outline=c, width=w)
        d.line([x + s * 0.25, y + s * 0.65, x + s * 0.8, y], fill=c, width=w); d.line([x + s * 0.75, y + s * 0.65, x + s * 0.2, y], fill=c, width=w)
    elif n == 'fork':
        d.line([x + s / 2, y + s * 0.45, x + s / 2, y + s], fill=c, width=w)
        for u in (0.3, 0.5, 0.7): d.line([x + s * u, y, x + s * u, y + s * 0.4], fill=c, width=max(1, w // 2))
        d.arc([x + s * 0.3, y + s * 0.2, x + s * 0.7, y + s * 0.5], 0, 180, fill=c, width=max(1, w // 2))


def render(sg, pxm_max=None, cap=900):
    """sign → RGBA image at PXM×SS, downsampled to PXM (blender art: pxm_max 200, cap 4096)"""
    dz = sg['design']; W, H = sg['w'], sg['h']; pxm = min(pxm_max or PXM, cap / max(W, H)); k = pxm * SS   # long signs: ≤900 px long side
    im = Image.new('RGBA', (max(1, round(W * k)), max(1, round(H * k))), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    bg = dz.get('bg'); rad = dz.get('radius', 0) * k
    if isinstance(bg, dict) and 'grad' in bg:
        a, b = hexc(bg['grad'][0]), hexc(bg['grad'][1]); g = Image.new('RGBA', im.size)
        gd = ImageDraw.Draw(g)
        for yy in range(im.height): t = yy / max(1, im.height - 1); gd.line([(0, yy), (im.width, yy)], fill=tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(4)))
        m = Image.new('L', im.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, im.width - 1, im.height - 1], radius=rad, fill=255); im.paste(g, (0, 0), m)
    elif bg:
        d.rounded_rectangle([0, 0, im.width - 1, im.height - 1], radius=rad, fill=hexc(bg))
    if dz.get('border'):
        bw = max(1, round(dz['border']['w'] * k)); d.rounded_rectangle([bw / 2, bw / 2, im.width - 1 - bw / 2, im.height - 1 - bw / 2], radius=max(0, rad - bw / 2), outline=hexc(dz['border']['c']), width=bw)
    for it in dz.get('items', []):
        t = it['t']
        if t == 'text': draw_text(im, it, k); d = ImageDraw.Draw(im)
        elif t == 'rect': d.rounded_rectangle([it['x'] * k, it['y'] * k, (it['x'] + it['w']) * k, (it['y'] + it['h']) * k], radius=it.get('r', 0) * k, fill=hexc(it['c']))
        elif t == 'circle':
            bb = [(it['cx'] - it['r']) * k, (it['cy'] - it['r']) * k, (it['cx'] + it['r']) * k, (it['cy'] + it['r']) * k]
            if it.get('ring'): d.ellipse(bb, outline=hexc(it['c']), width=max(1, round(it['ring'] * k)))
            else: d.ellipse(bb, fill=hexc(it['c']))
        elif t == 'poly': d.polygon([(x * k, y * k) for x, y in it['pts']], fill=hexc(it['c']))
        elif t == 'greek':   # illegible word strokes (unreadable small print)
            import random
            rnd = random.Random(it.get('seed', 0)); x, y, w_, h_ = it['x'] * k, it['y'] * k, it['w'] * k, it['h'] * k
            xh = h_ * 0.62; cy = y + h_ / 2; xx = x; c = hexc(it['c'])
            while xx < x + w_ - h_ * 0.5:
                wl = h_ * rnd.uniform(0.9, 3.2); wl = min(wl, x + w_ - xx)
                n = max(1, int(wl / (h_ * 0.55)))
                for j in range(n):   # letter blobs with small ascender/descender variation
                    cx0 = xx + j * wl / n; cw = wl / n * 0.82; t0 = cy - xh / 2 - rnd.uniform(0, 0.18) * h_; t1 = cy + xh / 2 + rnd.uniform(0, 0.12) * h_
                    d.rounded_rectangle([cx0, t0, cx0 + cw, t1], radius=cw * 0.3, fill=c[:3] + (int(c[3] * 0.85),))
                xx += wl + h_ * rnd.uniform(0.35, 0.6)
        elif t == 'line': d.line([(x * k, y * k) for x, y in it['pts']], fill=hexc(it['c']), width=max(1, round(it['w'] * k)))
        elif t == 'icon': icon(d, it, k)
    return im.resize((max(1, round(W * pxm)), max(1, round(H * pxm))), Image.LANCZOS)


class Packer:
    """shelf packer over 2048² pages, 4 px gutter (mip bleed)"""
    def __init__(self): self.pages = []; self.new()
    def new(self):
        pg = Image.new('RGBA', (PAGE, PAGE), (0, 0, 0, 0)); ImageDraw.Draw(pg).rectangle([0, 0, 7, 7], fill=(255, 255, 255, 255))   # white texel block for box sides (uv 0.0005)
        self.pages.append(pg); self.x, self.y, self.sh = 12, 0, 12
    def put(self, im):
        G = 4; w, h = im.width + 2 * G, im.height + 2 * G
        if w > PAGE or h > PAGE: im = im.resize((min(im.width, PAGE - 2 * G), min(im.height, PAGE - 2 * G))); w, h = im.width + 2 * G, im.height + 2 * G
        if self.x + w > PAGE: self.x, self.y, self.sh = 0, self.y + self.sh, 0
        if self.y + h > PAGE: self.new()
        pg = self.pages[-1]
        # bleed: edge pixels extended into the gutter so mips don't pick up neighbours
        ext = im.resize((im.width + 2 * G, im.height + 2 * G), Image.NEAREST) if im.getbbox() else im
        pg.paste(ext, (self.x, self.y)); pg.paste(im, (self.x + G, self.y + G))
        r = [len(self.pages) - 1, (self.x + G) / PAGE, (self.y + G) / PAGE, (self.x + G + im.width) / PAGE, (self.y + G + im.height) / PAGE]
        self.x += w; self.sh = max(self.sh, h)
        return [r[0]] + [round(v, 6) for v in r[1:]]


def main():
    inv = json.load(open(R + 'inventory.json', encoding='utf8'))
    os.makedirs(OUT, exist_ok=True)
    pk = Packer(); out = []
    for sg in inv['signs']:
        if sg.get('skip') or not sg.get('design'): continue
        rec = {k: sg[k] for k in ('id', 'b', 'face', 's', 'y', 'w', 'h') if k in sg}
        for k in ('mass', 'faceI', 'out', 'd', 'kind', 'lit', 'model', 'tilt'):
            if k in sg: rec[k] = sg[k]
        rec['kind'] = sg.get('kind', 'panel')
        if rec['kind'] == 'channel' and sg['design'].get('bg'):
            print('WARN', sg['id'], 'channel sign with a background panel → stripped (letters only)'); sg['design'] = dict(sg['design'], bg=None)
        if rec['kind'] != 'channel' or sg.get('faceArt', True):
            rec['_im'] = render(sg)
        rec['text'] = sg.get('parodyText', '')
        rec['sides'] = sg.get('sides') or ((sg['design'].get('bg') if isinstance(sg['design'].get('bg'), str) else None) or '#d8d8d8')
        out.append(rec)
    for rec in sorted([r for r in out if '_im' in r], key=lambda r: -r['_im'].height):   # tallest first: shelves pack tight
        rec['uv'] = pk.put(rec.pop('_im'))
    # last page: crop to the used height (power of two) so a small overflow does not cost a full 2048² page
    last = len(pk.pages) - 1; used_h = pk.y + pk.sh + 4; nh = 256
    while nh < used_h: nh *= 2
    if nh < PAGE:
        pk.pages[last] = pk.pages[last].crop((0, 0, PAGE, nh))
        for r in out:
            if r.get('uv') and r['uv'][0] == last: r['uv'] = [last, r['uv'][1], round(r['uv'][2] * PAGE / nh, 6), r['uv'][3], round(r['uv'][4] * PAGE / nh, 6)]
    for f in os.listdir(OUT):
        if f.startswith('atlas-') and f.endswith('.png'): os.remove(OUT + f)   # drop stale pages
    for i, pg in enumerate(pk.pages): pg.save(f'{OUT}atlas-{i}.png', optimize=True)
    spec = {'version': 1, 'note': 'Parody shop signs of the 양재 replica: each one copies the layout, colours and type of a sign seen in road view, with the name changed. Drawn fresh (no photo pixels). Built by scripts/seoul/bld/signs/draw.py from the local inventory.',
            'pxm': PXM, 'pages': [f'/replica/signs/atlas-{i}.png' for i in range(len(pk.pages))], 'models': inv.get('models', {}), 'replaces': inv.get('replaces', {}), 'signs': out}
    json.dump(spec, open(OUT + 'yangjae.signs.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    mb = sum(os.path.getsize(f'{OUT}atlas-{i}.png') for i in range(len(pk.pages))) / 1e6
    print(len(out), 'signs,', len(pk.pages), 'atlas pages', [p.size for p in pk.pages], round(mb, 2), 'MB png;', 'GPU ≈', round(sum(p.width * p.height for p in pk.pages) * 4 * 1.33 / 1e6, 1), 'MB')
    if '--sheet' in sys.argv: sheets(inv, sys.argv[sys.argv.index('--sheet') + 1].split(','))


def sheets(inv, bids):
    """local review sheet per building: road-view crop (left) | parody render on the wall colour (right)"""
    for bid in bids:
        rows = []
        for sg in inv['signs']:
            if sg['b'] != bid or not sg.get('design'): continue
            left = Image.new('RGB', (520, 160), (30, 30, 30))
            srcs = [x for x in (sg.get('src') or [sg.get('ref')]) if x][:3]   # every cited crop (art elements must be visible in one of them)
            for si, src in enumerate(srcs):
                f, bb = src.split('@'); x0, y0, x1, y1 = map(int, bb.split(','))
                cw = 520 // len(srcs)
                ph = Image.open(('refs/roadview/yangjae/' + f) if '/' in f else R + bid + '/cap/' + f).convert('RGB').crop((x0, y0, x1, y1)); ph.thumbnail((cw - 4, 160)); left.paste(ph, (si * cw + (cw - ph.width) // 2, (160 - ph.height) // 2))
            im = render(sg)
            if sg.get('wall'): wall = Image.new('RGBA', im.size, hexc(sg['wall']))
            else:   # no wall colour known: checkerboard, so transparent (letters-only) signs read as such
                wall = Image.new('RGBA', im.size, (120, 120, 120, 255)); cd = ImageDraw.Draw(wall); q = max(6, im.height // 6)
                for yy in range(0, im.height, q):
                    for xx in range(0, im.width, q):
                        if (xx // q + yy // q) % 2: cd.rectangle([xx, yy, xx + q - 1, yy + q - 1], fill=(150, 150, 150, 255))
            wall.alpha_composite(im)
            right = Image.new('RGB', (520, 160), (30, 30, 30)); r2 = wall.convert('RGB'); r2.thumbnail((520, 160)); right.paste(r2, ((520 - r2.width) // 2, (160 - r2.height) // 2))
            row = Image.new('RGB', (1060, 180), (12, 12, 12)); row.paste(left, (0, 20)); row.paste(right, (540, 20))
            ImageDraw.Draw(row).text((4, 3), f"{sg['id']}  {sg.get('kind','')}  {sg['w']}x{sg['h']} m  y{sg['y']}  lit:{sg.get('lit','none')}  conf:{sg.get('conf','')}  font:{','.join(sorted({it.get('font','sans') for it in (sg.get('design') or {}).get('items',[]) if it.get('t')=='text'}))}{'  HELD' if sg.get('skip') else ''}", font=font('sans', 500, 14), fill=(255, 90, 90) if sg.get('skip') else (255, 230, 0))
            rows.append(row)
        for p in range(0, len(rows), 12):
            grp = rows[p:p + 12]; sh = Image.new('RGB', (1060, 180 * len(grp)))
            for i, r in enumerate(grp): sh.paste(r, (0, 180 * i))
            sh.save(f'{R}{bid}/parody-{p // 12}.jpg', quality=85)


if __name__ == '__main__':
    main()
