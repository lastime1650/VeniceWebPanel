"""Patch official Korean Road Traffic Act Annex 6 sign atlases (public/seoul-street/signs/atlas-0.png, atlas-1.png):
  1. Replace non-standard thin double-ring 224-60 cell with authentic thick red ring + condensed Korean gothic '60' matching 224-30/224-50.
  2. Fill all 27 auxiliary 4xx cells across atlas-0.png and atlas-1.png with opaque reflective white (#f8f8f5) so alphaTest never punches holes through white aux plates.
Idempotent and project-relative. Run: python scripts/seoul/street/patch_sign_atlas.py
"""
from PIL import Image, ImageDraw, ImageFont
import json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
SIGNS_DIR = os.path.join(ROOT, 'public', 'seoul-street', 'signs')
ATLAS_JSON = os.path.join(SIGNS_DIR, 'atlas.json')

def patch_224_60(im: Image.Image, cells: dict) -> None:
    W, H = im.size
    c50, c60 = cells['224-50'], cells['224-60']
    x50_0, y50_0 = int(round(c50['u0'] * W)), int(round((1 - c50['v1']) * H))
    x50_1, y50_1 = int(round(c50['u1'] * W)), int(round((1 - c50['v0']) * H))
    x60_0, y60_0 = int(round(c60['u0'] * W)), int(round((1 - c60['v1']) * H))
    x60_1, y60_1 = int(round(c60['u1'] * W)), int(round((1 - c60['v0']) * H))
    cw, ch = x60_1 - x60_0, y60_1 - y60_0

    ring50 = im.crop((x50_0, y50_0, x50_1, y50_1)).resize((cw, ch), Image.LANCZOS)
    SS = 4
    hi = ring50.resize((cw * SS, ch * SS), Image.LANCZOS)
    d = ImageDraw.Draw(hi)
    cx, cy = (cw * SS) // 2, (ch * SS) // 2
    r_in = int(cw * SS * 0.365)
    d.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=(255, 255, 255, 255))

    font_path = next((fp for fp in (r'C:\Windows\Fonts\malgunbd.ttf', r'C:\Windows\Fonts\arialbd.ttf') if os.path.exists(fp)), None)
    txt_im = Image.new('RGBA', (cw * SS, ch * SS), (0, 0, 0, 0))
    td = ImageDraw.Draw(txt_im)
    fnt = ImageFont.truetype(font_path, int(ch * SS * 0.50)) if font_path else ImageFont.load_default()
    bbox = td.textbbox((0, 0), '60', font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    td.text((cx - tw // 2 - bbox[0], cy - th // 2 - bbox[1]), '60', fill=(12, 12, 12, 255), font=fnt)
    cond_w = int(cw * SS * 0.84)
    hi.alpha_composite(txt_im.resize((cond_w, ch * SS), Image.LANCZOS), ((cw * SS - cond_w) // 2, 0))

    im.paste((0, 0, 0, 0), (x60_0 - 2, y60_0 - 2, x60_1 + 2, y60_1 + 2))
    im.paste(hi.resize((cw, ch), Image.LANCZOS), (x60_0, y60_0))

def patch_opaque_aux(im: Image.Image, page_idx: int, cells: dict) -> int:
    W, H = im.size
    cnt = 0
    for k, c in cells.items():
        if c['page'] != page_idx or not k.startswith('4'):
            continue
        x0, x1 = int(round(c['u0'] * W)), int(round(c['u1'] * W))
        y0, y1 = int(round((1 - c['v1']) * H)), int(round((1 - c['v0']) * H))
        bg = Image.new('RGBA', (x1 - x0, y1 - y0), (248, 248, 245, 255))
        bg.alpha_composite(im.crop((x0, y0, x1, y1)))
        im.paste(bg, (x0, y0))
        cnt += 1
    return cnt

def main():
    a = json.load(open(ATLAS_JSON, encoding='utf-8'))
    for pi, fn in enumerate(a['pages']):
        fp = os.path.join(SIGNS_DIR, fn)
        im = Image.open(fp).convert('RGBA')
        if pi == 0 and '224-50' in a['cells'] and '224-60' in a['cells']:
            patch_224_60(im, a['cells'])
        n = patch_opaque_aux(im, pi, a['cells'])
        im.save(fp)
        print(f'Patched {fn}: 224-60={"ok" if pi == 0 else "skip"}, opaque 4xx={n}')

if __name__ == '__main__':
    main()
