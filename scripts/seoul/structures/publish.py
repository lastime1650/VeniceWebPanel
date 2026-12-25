# 생성 결과 (work/out) → public/seoul-structures (원자적: 타일 먼저, index 마지막, 낡은 타일은 끝에 지움)
#  실행: RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/structures/publish.py <src>
import sys, os, glob, json
sys.path.insert(0, 'C:/VeniceWeb/scripts/render')
from atomic_write import atomic_copy
src = sys.argv[1]; dst = 'C:/VeniceWeb/public/seoul-structures'
os.makedirs(dst, exist_ok=True)
new = sorted(os.path.basename(p) for p in glob.glob(src + '/*.bin'))
for f in new: atomic_copy(os.path.join(src, f), os.path.join(dst, f))
atomic_copy(os.path.join(src, 'index.json'), os.path.join(dst, 'index.json'))
for p in glob.glob(dst + '/*.bin'):
    if os.path.basename(p) not in new: os.remove(p)
print('published', len(new), 'tiles')
