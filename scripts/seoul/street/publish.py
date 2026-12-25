# Copy a build (tiles + models + index) into public/seoul-street atomically: models, tiles, then index; stale tiles last.
#  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/street/publish.py <build dir>
import sys, os, glob
sys.path.insert(0, 'C:/VeniceWeb/scripts/render')
from atomic_write import atomic_copy
src = sys.argv[1] if len(sys.argv) > 1 else 'C:/VeniceWeb/data/seoul/street-work/out'
MOD = 'C:/VeniceWeb/data/seoul/street-work/models'
DST = 'C:/VeniceWeb/public/seoul-street'
for d in ('', '/tiles', '/models', '/signs', '/fix'): os.makedirs(DST + d, exist_ok=True)
for f in glob.glob(MOD + '/*.glb'): atomic_copy(f, f'{DST}/models/{os.path.basename(f)}')
SIG = 'C:/VeniceWeb/data/seoul/street-work/signs'
for f in sorted(glob.glob(SIG + '/atlas-*.png')) + glob.glob(SIG + '/atlas.json'): atomic_copy(f, f'{DST}/signs/{os.path.basename(f)}')   # pages before the table
new = set()
for f in glob.glob(src + '/tiles/*.json'): atomic_copy(f, f'{DST}/tiles/{os.path.basename(f)}'); new.add(os.path.basename(f))
for f in glob.glob(src + '/fix/*.json'): atomic_copy(f, f'{DST}/fix/{os.path.basename(f)}')
atomic_copy(src + '/index.json', DST + '/index.json')
for f in glob.glob(DST + '/tiles/*.json'):
    if os.path.basename(f) not in new: os.remove(f)
print('published', len(new), 'tiles')
