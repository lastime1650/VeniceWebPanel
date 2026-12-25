# 서울 전역 식생 일괄 굽기 (식생 세션): 4 km 덩어리마다 cover-bake·trees-bake 를 따로 돌림 (메모리), 낮은 우선순위
#  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I scripts/seoul/vegetation/bake-all.py <work dir> [x0 z0 x1 z1 = 지형 범위 -32000 -30000 12000 20000]
#  (메인 규칙 2026-12-12: 일괄 생성은 batch 줄. 빈 RAM 이 MIN_FREE_GB 아래면 블록 경계에서 끝냄 — 다시 돌리면 이어 감, 종료 코드 3)
#  덩어리 결과는 <work>/cover, trees, canopy 에 모이고, index 는 덩어리 index 를 합침. 다시 돌리면 끝난 덩어리는 건너뜀 (<work>/done/*.ok)
import sys, os, json, subprocess, math, glob
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
W = sys.argv[1]; BB = [float(v) for v in sys.argv[2:6]] if len(sys.argv) >= 6 else [-32000, -30000, 12000, 20000]
B = 4000
os.makedirs(os.path.join(W, 'done'), exist_ok=True)
BELOW_NORMAL = 0x00004000
MIN_FREE_GB = 3.0
def free_gb():
    import ctypes
    class MS(ctypes.Structure): _fields_ = [('l', ctypes.c_ulong), ('load', ctypes.c_ulong), ('tot', ctypes.c_ulonglong), ('avail', ctypes.c_ulonglong), ('tp', ctypes.c_ulonglong), ('ap', ctypes.c_ulonglong), ('tv', ctypes.c_ulonglong), ('av', ctypes.c_ulonglong), ('ext', ctypes.c_ulonglong)]
    m = MS(); m.l = ctypes.sizeof(MS); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)); return m.avail / 2 ** 30
def run(args):
    kw = {'creationflags': BELOW_NORMAL} if os.name == 'nt' else {}
    r = subprocess.run([sys.executable, '-I'] + args, cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace', **kw)
    if r.returncode: print(r.stdout[-2000:], r.stderr[-2000:]); raise SystemExit('failed: ' + ' '.join(args))
    return r.stdout
cov_tiles, tree_tiles, can_tiles, cls, sp, rep = set(), set(), set(), None, None, {}
for bx in range(math.floor(BB[0] / B), math.ceil(BB[2] / B)):
    for bz in range(math.floor(BB[1] / B), math.ceil(BB[3] / B)):
        key = f'{bx}_{bz}'; sub = os.path.join(W, 'blocks', key); ok = os.path.join(W, 'done', key + '.ok')
        box = [str(bx * B), str(bz * B), str((bx + 1) * B), str((bz + 1) * B)]
        if not os.path.exists(ok):
            if os.name == 'nt' and free_gb() < MIN_FREE_GB:
                print(f'free RAM {free_gb():.1f} GB < {MIN_FREE_GB} — stop at block boundary, rerun to resume'); raise SystemExit(3)
            os.makedirs(sub, exist_ok=True)
            run(['scripts/seoul/vegetation/cover-bake.py', sub] + box)
            run(['scripts/seoul/vegetation/trees-bake.py', sub] + box)
            open(ok, 'w').write('ok')
            print('block', key, 'done', flush=True)
        ci = json.load(open(os.path.join(sub, 'cover-index.json'), encoding='utf8')); ti = json.load(open(os.path.join(sub, 'trees-index.json'), encoding='utf8'))
        cls, sp = ci['cls'], ti['sp']
        cov_tiles |= set(ci['tiles']); tree_tiles |= set(ti['tiles']); can_tiles |= set(ti['canopy']['tiles'])
        for k, v in json.load(open(os.path.join(sub, 'trees-report.json'))).items(): rep[k] = rep.get(k, 0) + v
        for d in ('cover', 'walkgreen', 'trees', 'canopy'):
            os.makedirs(os.path.join(W, d), exist_ok=True)
            for f in glob.glob(os.path.join(sub, d, '*')):
                dst = os.path.join(W, d, os.path.basename(f))
                if os.path.exists(dst): os.remove(dst)
                os.replace(f, dst)
json.dump({'v': 1, 'tile': 1000, 'cls': cls, 'tiles': sorted(cov_tiles)}, open(os.path.join(W, 'cover-index.json'), 'w', encoding='utf8'))
json.dump({'v': 1, 'tile': 1000, 'sp': sp, 'tiles': sorted(tree_tiles), 'canopy': {'grid': 20, 'n': 51, 'tiles': sorted(can_tiles)}}, open(os.path.join(W, 'trees-index.json'), 'w', encoding='utf8'))
json.dump(rep, open(os.path.join(W, 'trees-report.json'), 'w')); print(rep)
