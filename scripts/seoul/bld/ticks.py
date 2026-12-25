"""Crop a shot with pixel ticks for reading coordinates: python ticks.py <img> x0 y0 x1 y1 [scale=2] out.jpg
Ticks every 10 px (long every 50, labelled), in original-image pixels."""
import sys
from PIL import Image, ImageDraw
im = Image.open(sys.argv[1]).convert('RGB'); x0, y0, x1, y1 = map(int, sys.argv[2:6]); sc = float(sys.argv[6]); out = sys.argv[7]
c = im.crop((x0, y0, x1, y1)).resize((int((x1 - x0) * sc), int((y1 - y0) * sc)), Image.LANCZOS)
d = ImageDraw.Draw(c)
for x in range((x0 // 10 + 1) * 10, x1, 10):
    L = 10 if x % 50 == 0 else 4; X = (x - x0) * sc
    d.line([(X, 0), (X, L)], fill=(255, 0, 0)); d.line([(X, c.height - L), (X, c.height)], fill=(255, 0, 0))
    if x % 50 == 0: d.text((X + 2, 10), str(x), fill=(255, 0, 0))
for y in range((y0 // 10 + 1) * 10, y1, 10):
    L = 10 if y % 50 == 0 else 4; Y = (y - y0) * sc
    d.line([(0, Y), (L, Y)], fill=(255, 0, 0)); d.line([(c.width - L, Y), (c.width, Y)], fill=(255, 0, 0))
    if y % 50 == 0: d.text((12, Y - 5), str(y), fill=(255, 0, 0))
c.save(out, quality=92)
