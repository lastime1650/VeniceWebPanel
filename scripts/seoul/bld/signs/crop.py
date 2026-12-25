"""crop capture regions for reading (local): python crop.py <B> <file> x0,y0,x1,y1 [more boxes...] → scratch jpg (stacked, with pixel ruler)"""
import sys
from PIL import Image, ImageDraw
bid, f = sys.argv[1], sys.argv[2]
im = Image.open(('refs/roadview/yangjae/' + f) if '/' in f else f'refs/roadview/yangjae/signs/{bid}/cap/{f}').convert('RGB')
tiles = []
for bb in sys.argv[3:]:
    x0, y0, x1, y1 = map(int, bb.split(','))
    c = im.crop((x0, y0, x1, y1)); k = min(1400 / c.width, 700 / c.height, 3); c = c.resize((int(c.width * k), int(c.height * k)))
    d = ImageDraw.Draw(c)
    for x in range(x0 - x0 % 50 + 50, x1, 50):
        X = (x - x0) * k; d.line([X, 0, X, 8 if x % 100 else 16], fill=(255, 0, 0)); 
        if x % 100 == 0: d.text((X + 2, 2), str(x), fill=(255, 255, 0))
    for y in range(y0 - y0 % 50 + 50, y1, 50):
        Y = (y - y0) * k; d.line([0, Y, 8 if y % 100 else 16, Y], fill=(255, 0, 0))
        if y % 100 == 0: d.text((2, Y + 2), str(y), fill=(255, 255, 0))
    tiles.append(c)
W = max(t.width for t in tiles); H = sum(t.height for t in tiles)
out = Image.new('RGB', (W, H)); y = 0
for t in tiles: out.paste(t, (0, y)); y += t.height
p = 'C:/Users/Administrator/AppData/Local/Temp/claude/s/677263224728/scratchpad/crop.jpg'; out.save(p, quality=88); print(p, out.size)
