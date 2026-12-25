# 엔진 렌더(gi-harness) ↔ Cycles 참조 비교 묶음: 지표 JSON + 나란히 시트 (엔진 | Cycles | ΔE 열지도)
#  python scripts/render/gi-compare.py [dir=docs/rendering/baselines/reference/synthetic]
#  짝: engine/<scene>-<sky>.npy ↔ cycles/<scene>-<sky>-b0.npy (SVF 만, P3) ; engine/<scene>-<sky>-ddgi.npy ↔ cycles/<scene>-<sky>-b4.npy (P4) ; engine/<scene>-<sky>-refl.npy ↔ cycles/<scene>-<sky>-b4-gloss.npy (P4 §8)
import json, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw

D = sys.argv[1] if len(sys.argv) > 1 else os.path.join('docs', 'rendering', 'baselines', 'reference', 'synthetic')
E, R = os.path.join(D, 'engine'), os.path.join(D, 'cycles')
OUT = os.path.join(D, 'compare'); os.makedirs(OUT, exist_ok=True)
def srgb8(a):
  a = np.clip(a, 0, 1); a = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
  return (a * 255 + 0.5).astype(np.uint8)
rows, summary = [], {}
for f in sorted(os.listdir(E)):
  if not f.endswith('.npy'): continue
  tag = f[:-4]; ddgi = tag.endswith('-ddgi'); refl = tag.endswith('-refl'); base = tag[:-5] if (ddgi or refl) else tag
  ref = os.path.join(R, f'{base}-b4-gloss.npy' if refl else f'{base}-b{4 if ddgi else 0}.npy')
  if not os.path.exists(ref): print('참조 없음', ref); continue
  kind = 'leak' if base.startswith('closedbox') else 'clay'
  out = os.path.join(OUT, f'{tag}.json'); heat = os.path.join(OUT, f'{tag}-dE.png')
  r = subprocess.run([sys.executable, 'scripts/render/gi-metrics.py', '--ref', ref, '--test', os.path.join(E, f), '--out', out, '--heatmap', heat, '--kind', kind], capture_output=True, text=True)
  if r.returncode: print(r.stderr[-800:]); continue
  m = json.load(open(out, encoding='utf-8')); summary[tag] = m
  a, b = np.load(os.path.join(E, f)), np.load(ref)
  rows.append((tag, srgb8(a), srgb8(b), np.asarray(Image.open(heat).convert('RGB')), m))
  extra = f"  leak mean {m['leak']['meanOfOpen'] * 100:.2f}% p99 {m['leak']['p99OfOpen'] * 100:.2f}% of open" if 'leak' in m else ''
  print(f"{tag:32s} ΔE med {m['dE2000']['median']:.2f} p95 {m['dE2000']['p95']:.2f}  log2Y med {m['logLumRatio']['median']:+.3f}  occ {m.get('occluded', {}).get('meanRatioMinus1', float('nan')):+.3f}{extra}  gate {all(m['gate'].values())}")
if rows:
  h, w = rows[0][1].shape[:2]
  sheet = Image.new('RGB', (w * 3, (h + 18) * len(rows)), (25, 25, 25)); d = ImageDraw.Draw(sheet)
  for i, (tag, a, b, hm, m) in enumerate(rows):
    y = i * (h + 18)
    for k, im in enumerate((a, b, hm)): sheet.paste(Image.fromarray(im).resize((w, h)), (k * w, y + 18))
    d.text((4, y + 3), f"{tag}  엔진 | Cycles | dE(0-10)   dE med {m['dE2000']['median']:.2f} p95 {m['dE2000']['p95']:.2f}  occ {m.get('occluded', {}).get('meanRatioMinus1', 0):+.3f}", fill=(230, 230, 230))
  sheet.save(os.path.join(OUT, 'sheet.png'))
json.dump(summary, open(os.path.join(OUT, 'summary.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
