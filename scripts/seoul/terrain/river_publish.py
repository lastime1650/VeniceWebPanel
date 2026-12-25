# terrain-river 공개 (public 레인, 원자 쓰기):
#   땅 미리보기:   RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_publish.py <ground_src_dir>
#   수변(Tier 3): RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_publish.py landscape <src_dir> [dst=public/seoul-landscape]
#     파일마다 원자 복사 → index.json 맨 끝 → 새 목록에 없는 묶음 파일(<i>_<j>.bin) 만 마지막에 지움
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import publish_preview, ROOT, log

if sys.argv[1] == 'landscape':
    src = sys.argv[2]; dst = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, 'public/seoul-landscape')
    sys.path.insert(0, os.path.join(ROOT, 'scripts/render'))
    from atomic_write import atomic_copy
    os.makedirs(dst, exist_ok=True)
    names = json.load(open(os.path.join(src, 'index.json')))
    files = [n + '.bin' for n in names] + ['relief.bin']
    for f in files: atomic_copy(os.path.join(src, f), os.path.join(dst, f))
    atomic_copy(os.path.join(src, 'index.json'), os.path.join(dst, 'index.json'))
    keep = set(files) | {'index.json'}
    stale = [f for f in os.listdir(dst) if f.endswith('.bin') and f not in keep]
    for f in stale: os.remove(os.path.join(dst, f))
    log('landscape published', dst, len(files), 'files, removed', len(stale))
else:
    publish_preview(sys.argv[1])
