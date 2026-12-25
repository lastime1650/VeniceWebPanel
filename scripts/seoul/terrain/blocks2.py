# r7 두 갈래 (2026-12-14 오케스트레이터·사용자 승인, 오늘 밤 r7 한정): 첫 프로세스(dtm2 blocks -)와 같은 코드·환경으로 남은 블록의 뒤쪽 절반을 거꾸로 풂.
#  - 첫 프로세스 위치 = 그 로그의 마지막 'block bx bz' 줄 → 순서상 그 뒤 4 블록 안으로 오면 멈춤 (같은 블록을 동시에 풀지 않음)
#  - 임시 파일 이름을 따로 (pid) 써서 첫 프로세스의 .tmp.npz 와 안 겹침; 있는 파일은 건너뜀; 빈 RAM < 1.2 GB 면 멈춤
#  python blocks2.py <첫 로그> [--check]   (--check: 이미 있는 첫 블록 하나를 다시 풀어 기존 파일과 비교만)
import os, sys, re, json, time, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import dtm2 as D
LOG = sys.argv[1]; CHECK = '--check' in sys.argv
todo = [(bx, bz) for bz in range(D.Z0, D.Z1, D.BLK) for bx in range(D.X0, D.X1, D.BLK)]; pos = {t: k for k, t in enumerate(todo)}
n = int((D.BLK + 2 * D.BPAD) / D.STEP + 1)
def first_at():
    L = [l for l in open(LOG, encoding='utf8', errors='ignore') if '] block ' in l]
    if not L: return 0
    m = re.search(r'\] block (-?\d+) (-?\d+) ', L[-1]); return pos[(int(m[1]), int(m[2]))]
def first_done(): return any('blocks done' in l for l in open(LOG, encoding='utf8', errors='ignore'))
if CHECK:
    t = next(t for t in todo if os.path.exists(f'{D.BDIR}/{t[0]}_{t[1]}.npz') and json.loads(str(np.load(f'{D.BDIR}/{t[0]}_{t[1]}.npz')['rep'])).get('hdRes', {}).get('n', 0) > 0)
    old = np.load(f'{D.BDIR}/{t[0]}_{t[1]}.npz')['h']; h = D.solve_window(t[0] - D.BPAD, t[1] - D.BPAD, n, n, {}).astype(np.float32)
    d = np.abs(h - old); print('check block', t, 'max |Δ| %.6f' % d.max(), 'identical' if np.array_equal(h, old) else 'differs'); sys.exit(0 if d.max() < 1e-4 else 4)
rest = [t for t in todo if not os.path.exists(f'{D.BDIR}/{t[0]}_{t[1]}.npz')]
mine = rest[len(rest) // 2:][::-1]; D.log('blocks2: remaining', len(rest), 'mine (back half, reversed)', len(mine)); done = 0
for bx, bz in mine:
    f = f'{D.BDIR}/{bx}_{bz}.npz'
    if os.path.exists(f): continue
    if first_done() or first_at() >= pos[(bx, bz)] - 4: D.log('blocks2: first process is near', (bx, bz), '— stop'); break
    if D.free_gb() < 1.2: D.log('blocks2: low RAM — stop'); break
    rep = {}; t = time.time(); h = D.solve_window(bx - D.BPAD, bz - D.BPAD, n, n, rep); rep['sec'] = round(time.time() - t, 1); rep['lane'] = 'batch2'
    if os.path.exists(f): continue
    tmp = f'{f}.b2-{os.getpid()}.npz'; np.savez(tmp, h=h.astype(np.float32), gx0=bx - D.BPAD, gz0=bz - D.BPAD, rep=json.dumps(rep, ensure_ascii=False)); os.replace(tmp, f)
    done += 1; D.log('block2', bx, bz, rep['sec'], 's', f'({done} new)')
D.log('BLOCKS2-END', done)
