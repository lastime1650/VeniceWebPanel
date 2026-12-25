# rv-drive 띠 그림 (길 세션 2026-12-10): 한 길의 프레임을 순서대로 격자로 붙이고 번호·거리·방위를 적음
#  python scripts/seoul/rv-drive-strip.py <out-dir>/<tag> [cols=3] [width=640] [per-page=40]
#   -> <out-dir>/<tag>/strip.jpg (+ strip-2.jpg … 프레임이 많으면 쪽 나눔)
#  걷기 띠 (프레임마다 앞 + 아래 두 장)는 한 칸에 위아래로 붙임
import sys, json, os, cv2, numpy as np
d = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 3; Wd = int(sys.argv[3]) if len(sys.argv) > 3 else 640
per = int(sys.argv[4]) if len(sys.argv) > 4 else 40
M = json.load(open(os.path.join(d, 'frames.json'), encoding='utf8'))
cells = []
for f in M['frames']:
    parts = []
    for fn in f.get('files', [f['file']]):
        im = cv2.imread(os.path.join(d, fn))
        if im is None: continue
        parts.append(cv2.resize(im, (Wd, int(im.shape[0] * Wd / im.shape[1]))))
    if not parts: continue
    im = np.vstack(parts)
    t = f"{f['file'][:-4]}  d{f['d']:.0f}m  ({f['x']:.1f},{f['z']:.1f})  brg {f['bearing']:.0f}"
    cv2.rectangle(im, (0, 0), (Wd, 22), (0, 0, 0), -1); cv2.putText(im, t, (6, 16), 0, 0.5, (0, 255, 255), 1, cv2.LINE_AA)
    cells.append(im)
pages = [cells[i:i + per] for i in range(0, len(cells), per)] or [[]]
out = []
for k, page in enumerate(pages):
    while len(page) % cols: page.append(np.zeros_like(page[0]))
    rows = [np.hstack(page[i:i + cols]) for i in range(0, len(page), cols)]
    head = np.zeros((30, rows[0].shape[1], 3), np.uint8)
    txt = f"{M['tag']}  {M.get('mode', 'drive')}  eye {M['eye']} m  fov {M['fov']}  step {M['step']} m  roads {os.path.basename(str(M['roads']))}  {M.get('note', '')}"
    if len(pages) > 1: txt = f"[{k + 1}/{len(pages)}] " + txt
    cv2.putText(head, txt[:160], (6, 21), 0, 0.6, (255, 255, 255), 1, cv2.LINE_AA)
    fn = os.path.join(d, 'strip.jpg' if k == 0 else f'strip-{k + 1}.jpg')
    cv2.imwrite(fn, np.vstack([head] + rows), [cv2.IMWRITE_JPEG_QUALITY, 85]); out.append(fn)
print(*out, len(M['frames']))
