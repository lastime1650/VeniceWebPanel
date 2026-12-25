# 열린 램프·섞임 무리 항공 시트: 덩이마다 140 m 항공(이 PC 참고) 위에 깊은 HD 점 (빨강 열림, 파랑 덮임) — python -I -X utf8 deepsheet.py <deep.json> <tile dir> <out.png> [classes]
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'rapid'))
import air
from PIL import Image, ImageDraw
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); cov = np.load('data/seoul/ground/work/hd_cover.npy')
def aerial(x0, z0, x1, z1, px=280):
    air.fetch(14, x0, z0, x1, z1, verbose=False); tm = air.tile_m(14)
    E, N = air.local_to_en(np.array([x0, x1]), np.array([z1, z0]))
    txs = range(int((E[0] - air.E0) // tm), int((E[1] - air.E0) // tm) + 1); tys = range(int((N[0] - air.N0) // tm), int((N[1] - air.N0) // tm) + 1)
    mos = Image.new('RGB', (len(txs) * 256, len(tys) * 256))
    for a, tx in enumerate(txs):
        for b, ty in enumerate(tys):
            t = air.get_tile(14, tx, ty, fetch=False)
            if t is not None: mos.paste(t.convert('RGB') if hasattr(t, 'convert') else Image.fromarray(t), (a * 256, (len(tys) - 1 - b) * 256))
    eL = air.E0 + txs[0] * tm; nT = air.N0 + (tys[-1] + 1) * tm
    def pix(x, z):
        e, n = air.local_to_en(np.asarray(x, float), np.asarray(z, float)); return (np.asarray(e) - eL) / 0.25, (nT - np.asarray(n)) / 0.25
    a0, b0 = pix([x0], [z0]); a1, b1 = pix([x1], [z1])
    box = (int(min(a0[0], a1[0])), int(min(b0[0], b1[0])), int(max(a0[0], a1[0])), int(max(b0[0], b1[0])))
    return mos.crop(box).resize((px, px)), box, pix
if __name__ == '__main__':
  D = json.load(open(sys.argv[1], encoding='utf8')); out = sys.argv[3]; want = (sys.argv[4] if len(sys.argv) > 4 else 'open,mixed').split(',')
  items = [o for o in D['list'] if o['class'] in want]; cells = []
  tiles = sys.argv[2]
  from hillshade import grid, shade
  for k, o in enumerate(items):
      R = 70; x0, z0, x1, z1 = o['x'] - R, o['z'] - R, o['x'] + R, o['z'] + R
      im, box, pix = aerial(x0, z0, x1, z1); dr = ImageDraw.Draw(im); s = im.width / (box[2] - box[0])
      m = (H['x'] > x0) & (H['x'] < x1) & (H['z'] > z0) & (H['z'] < z1) & (H['sk'] != 1)
      for x, z, c in zip(H['x'][m], H['z'][m], cov[m]):
          a, b = pix([x], [z]); u, v = (a[0] - box[0]) * s, (b[0] - box[1]) * s; dr.point((u, v), fill=(255, 230, 0))
      ms = (H['x'] > x0) & (H['x'] < x1) & (H['z'] > z0) & (H['z'] < z1) & (H['sk'] == 1)
      for x, z in zip(H['x'][ms][::2], H['z'][ms][::2]):
          a, b = pix([x], [z]); dr.point(((a[0] - box[0]) * s, (b[0] - box[1]) * s), fill=(255, 0, 255))
      ev = o.get('evidence', {}); evs = ' '.join(f'{a[:5]}{b}' for a, b in ev.items() if b)
      hs = Image.fromarray((shade(grid(tiles, x0, z0, x1, z1, 1), 5, 3) * 255).astype(np.uint8)).resize(im.size, Image.BILINEAR).convert('RGB')
      cell = Image.new('RGB', (im.width * 2 + 4, im.height + 30), (255, 210, 210) if o.get('buildingOnly') else 'white'); cell.paste(im, (0, 30)); cell.paste(hs, (im.width + 4, 30))
      d2 = ImageDraw.Draw(cell); d2.text((2, 1), f"#{k} {o['class']}{' BUILDING-ONLY' if o.get('buildingOnly') else ''} {o['lat']},{o['lon']} pts {o['pts']} d{o['maxDepth']}", fill='black'); d2.text((2, 15), evs[:90], fill=(60, 60, 60))
      cells.append(cell)
  cols = 3; cw, ch = cells[0].width + 6, cells[0].height + 6; rows = (len(cells) + cols - 1) // cols; S = Image.new('RGB', (cols * cw, rows * ch), 'white')
  for i, c in enumerate(cells): S.paste(c, ((i % cols) * cw, (i // cols) * ch))
  S.save(out); print(out, len(cells))
