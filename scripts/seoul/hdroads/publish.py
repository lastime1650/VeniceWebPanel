# 만든 타일 폴더 → public/seoul-hdroads (원자적: 타일 먼저, index.json 마지막, 낡은 타일은 그 뒤에 지움)
# 실행: RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/publish.py <src dir>
import sys, os, glob, json
sys.path.insert(0, 'C:/VeniceWeb/scripts/render')
from atomic_write import atomic_copy

DST = 'C:/VeniceWeb/public/seoul-hdroads'


def main(src):
    os.makedirs(DST, exist_ok=True)
    ix = json.load(open(f'{src}/index.json', encoding='utf8'))
    keep = set()
    for k in ix['tiles']:
        atomic_copy(f'{src}/{k}.bin', f'{DST}/{k}.bin'); keep.add(f'{k}.bin')
    os.makedirs(f'{DST}/fac', exist_ok=True)
    facs = set()
    for f in glob.glob(f'{src}/fac/*.json'):
        atomic_copy(f, f'{DST}/fac/' + os.path.basename(f)); facs.add(os.path.basename(f))
    os.makedirs(f'{DST}/ids', exist_ok=True)
    idss = set()
    for f in glob.glob(f'{src}/ids/*.json'):
        atomic_copy(f, f'{DST}/ids/' + os.path.basename(f)); idss.add(os.path.basename(f))
    atomic_copy(f'{src}/index.json', f'{DST}/index.json')
    for f in glob.glob(f'{DST}/ids/*.json'):
        if os.path.basename(f) not in idss:
            os.remove(f)
    for f in glob.glob(f'{DST}/fac/*.json'):
        if os.path.basename(f) not in facs:
            os.remove(f)
    gone = 0
    for f in glob.glob(f'{DST}/*.bin'):
        if os.path.basename(f) not in keep:
            os.remove(f); gone += 1
    print('published', len(keep), 'tiles, removed', gone)


if __name__ == '__main__':
    main(sys.argv[1])
