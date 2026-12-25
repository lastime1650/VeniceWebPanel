"""Contact sheet of a building's sign captures (local reference): python scripts/seoul/bld/signs/capsheet.py B18 [cols=3] [start] [n]"""
import sys, glob, os, json
from PIL import Image, ImageDraw
bid = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 3
fs = sorted(glob.glob(f'refs/roadview/yangjae/signs/{bid}/cap/*.jpg'))
st = int(sys.argv[3]) if len(sys.argv) > 3 else 0; n = int(sys.argv[4]) if len(sys.argv) > 4 else 9
fs = fs[st:st + n]
W, H = 700, 430
sh = Image.new('RGB', (W * cols, H * ((len(fs) + cols - 1) // cols)))
for i, f in enumerate(fs):
    im = Image.open(f).convert('RGB').resize((W, H)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 330, 16], fill=(0, 0, 0)); d.text((3, 2), f'#{st+i} ' + os.path.basename(f)[:-4], fill=(255, 255, 0))
    sh.paste(im, ((i % cols) * W, (i // cols) * H))
out = f'C:/Users/Administrator/AppData/Local/Temp/claude/s/677263224728/scratchpad/cs-{bid}-{st}.jpg'
sh.save(out, quality=80); print(out, len(fs))
