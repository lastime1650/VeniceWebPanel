"""Close-view sheet per building: the two compare tiles (photo over map) where the building fills the most of the frame.
  python -X utf8 scripts/seoul/bld/close_sheet.py yangjae B08 [B12 ...]   → refs/roadview/yangjae/bld/<id>/work/close.jpg
Score per (point, heading): angular width of the footprint inside the 80°-wide frame ÷ distance (ground floor emphasis)."""
import sys, json, math, glob, os
from PIL import Image, ImageDraw
A = sys.argv[1]; R = f'C:/VeniceWeb/refs/roadview/{A}'
H = [0, 60, 104, 149, 194, 239, 284, 329]
cap = json.load(open(f'{R}/captures.json', encoding='utf8'))
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
HALF = 0.5 * 2 * math.degrees(math.atan(math.tan(math.radians(40)) * 1400 / 860))      # horizontal half-fov of a 1400×860 fov-80 shot
for bid in sys.argv[2:]:
    W = f'{R}/bld/{bid}/work'; s = json.load(open(f'{R}/bld/{bid}/spec.json', encoding='utf8')); fp = s['footprint']
    cands = []
    for f in glob.glob(f'{W}/compare-p*.jpg'):
        pt = int(os.path.basename(f)[9:-4]); r = [v for v in cap.values() if pt in (v.get('points') or [])]
        if not r: continue
        r = r[0]; x = (r['lon'] - 127.115) * KX; z = -(r['lat'] - 37.5025) * KZ
        dense = [(fp[i][0] + (fp[(i + 1) % len(fp)][0] - fp[i][0]) * t / 10, fp[i][1] + (fp[(i + 1) % len(fp)][1] - fp[i][1]) * t / 10) for i in range(len(fp)) for t in range(10)]
        brs = [(math.degrees(math.atan2(px - x, -(pz - z))) % 360, math.dist((x, z), (px, pz))) for px, pz in dense]
        dmin = min(d for _, d in brs)
        for h in H:
            rel = [((b - h + 180) % 360) - 180 for b, _ in brs]; inside = [v for v in rel if abs(v) <= HALF]
            if not inside: continue
            cands.append(((max(inside) - min(inside)) / (1 + dmin / 10), f, pt, h, round(dmin, 1)))
    cands.sort(reverse=True); pick = []
    for c in cands:
        if all(not (c[2] == p[2] and abs(((c[3] - p[3] + 180) % 360) - 180) < 50) for p in pick): pick.append(c)
        if len(pick) == 2: break
    S = Image.new('RGB', (1120, 688 + 18), (20, 20, 20)); d = ImageDraw.Draw(S)
    for j, (sc, f, pt, h, dm) in enumerate(pick):
        im = Image.open(f); tw, th = im.width // 4, im.height // 4; i = H.index(h); x0, y0 = tw * (i % 4), 2 * th * (i // 4)
        S.paste(im.crop((x0, y0, x0 + tw, y0 + 2 * th)).resize((560, 688)), (560 * j, 0))
        d.text((560 * j + 4, 690), f'{bid}  p{pt}:{h:03d}  nearest {dm} m', fill=(255, 255, 0))
    S.save(f'{W}/close.jpg', quality=88); print(bid, [(p[2], p[3], p[4]) for p in pick])
