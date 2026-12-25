"""Pipeline v2 step [4], batched (orchestrator 2026-12-11: one render-lock job for every building that is ready).
  python scripts/seoul/bld/review_batch.py <area> <id> [id …]
1. Each id must have passed QA in the Blender lane (bld/<id>/out/<id>.qa.json ok). It is installed at once in the public-writes
   lane (no render lock) and appended to bld/review-queue.txt.
2. If a batch job is already waiting or running (bld/.review-batch.pid alive), that is all: the job picks the new ids up.
3. Otherwise this process stands in the default render-lock queue ONCE. When it gets the lock it takes every queued id and runs
   ONE rv-drive (all walk routes, tags '<id>__<route>') and ONE rv-compare (all points), then the overlap check, then one review
   sheet per building (bld/<id>/work/review.jpg). Wait/hold seconds go to bld/review-batches.jsonl.
Extra compare points per building: env PTS_<ID>="22 169". At most REVIEW_BATCH_MAX (4) buildings per lock job; the rest wait for the next round."""
import sys, os, json, subprocess, time, shutil, glob
A, NEW = sys.argv[1], sys.argv[2:]
os.chdir('C:/VeniceWeb')
B = f'refs/roadview/{A}/bld'; Q = f'{B}/review-queue.txt'; PIDF = f'{B}/.review-batch.pid'
PY = [sys.executable, '-X', 'utf8']
def alive(pid):
    try:
        out = subprocess.run(['tasklist', '/FI', f'PID eq {pid}', '/NH'], capture_output=True, text=True).stdout
        return str(pid) in out
    except Exception: return False

# 1) install + enqueue
ok = []
for bid in NEW:
    q = json.load(open(f'{B}/{bid}/out/{bid}.qa.json', encoding='utf8'))
    if not q['ok']: print('QA not passed, skipped:', bid); continue
    ok.append(bid)
if ok:
    r = subprocess.run(['node', 'scripts/render/render-lock.mjs', 'run', '--'] + PY + ['scripts/seoul/bld/install.py', A] + ok,
                       env={**os.environ, 'RENDER_LANE': 'public'}, capture_output=True, text=True, encoding='utf8')
    print('\n'.join(l for l in r.stdout.splitlines() if 'installed' in l or 'in-place' in l))
    if r.returncode: print(r.stdout[-800:], r.stderr[-800:]); sys.exit(r.returncode)
    with open(Q, 'a', encoding='utf8') as f: f.write(''.join(b + '\n' for b in ok))
# 2) one batch job at a time
if os.path.exists(PIDF) and alive(int(open(PIDF).read().strip() or 0)):
    print('queued for the waiting batch job:', ok); sys.exit(0)
open(PIDF, 'w').write(str(os.getpid()))
try:
    t_wait = time.time()
    job = f'{B}/.review-batch-job.py'
    open(job, 'w', encoding='utf8').write(f'''
import os, sys, json, subprocess, time, shutil, glob
os.chdir('C:/VeniceWeb'); A = {A!r}; B = {B!r}; Q = {Q!r}; PY = [sys.executable, '-X', 'utf8']
t0 = time.time()
ids = []
if os.path.exists(Q):
    os.replace(Q, Q + '.taken')
    for l in open(Q + '.taken', encoding='utf8'):
        if l.strip() and l.strip() not in ids: ids.append(l.strip())
    # cap (orchestrator 2026-12-11): ≤ 4 buildings / ≈15–20 min of lock per job; the rest go back to the queue for the next job
    MAXN = int(os.environ.get('REVIEW_BATCH_MAX', '4'))
    rest = ids[MAXN:]; ids = ids[:MAXN]
    if rest:
        newer = open(Q, encoding='utf8').read() if os.path.exists(Q) else ''
        open(Q, 'w', encoding='utf8').write(''.join(r + chr(10) for r in rest) + newer)
print('BATCH', ids, flush=True)
routes, pts = [], []
for bid in ids:
    out = subprocess.run(PY + ['scripts/seoul/bld/review_prep.py', 'routes', A, bid], capture_output=True, text=True, encoding='utf8').stdout
    pf_ = f'{{B}}/{{bid}}/review-points.txt'      # fixed compare points per building (the points the orchestrator judges), then the nearest
    ps = ((open(pf_).read() if os.path.exists(pf_) else '') + ' ' + os.environ.get('PTS_' + bid, '') + ' ' + out.split('POINTS', 1)[-1]).split()
    ps = list(dict.fromkeys(ps))
    for p in ps:
        if p not in pts: pts.append(p)
    json.dump(ps, open(f'{{B}}/{{bid}}/work/compare-points.json', 'w'))
    for r in json.load(open(f'{{B}}/{{bid}}/work/walk.json'))['routes']:
        r = dict(r); r['tag'] = bid + '__' + r['tag']; routes.append(r)
tmp = f'{{B}}/.batch-walk'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
json.dump({{'routes': routes}}, open(tmp + '/walk.json', 'w'), indent=1)
t1 = time.time(); subprocess.run(['node', 'scripts/seoul/rv-drive.mjs', tmp + '/walk.json', tmp + '/out'], stdout=open(tmp + '/walk.log', 'w'), stderr=subprocess.STDOUT)
t2 = time.time(); subprocess.run(['node', 'scripts/seoul/rv-compare.mjs', A] + pts, stdout=open(tmp + '/compare.log', 'w'), stderr=subprocess.STDOUT)
t3 = time.time()
for bid in ids:
    W = f'{{B}}/{{bid}}/work'; shutil.rmtree(W + '/walk', ignore_errors=True); os.makedirs(W + '/walk')
    for d in glob.glob(tmp + '/out/' + bid + '__*'): shutil.move(d, W + '/walk/' + os.path.basename(d).split('__', 1)[1])
    for f in glob.glob(W + '/compare-p*.jpg'): os.remove(f)
    for p in json.load(open(W + '/compare-points.json')):
        src = f'refs/roadview/{{A}}/compare/p{{p}}.jpg'
        if os.path.exists(src): shutil.copyfile(src, f'{{W}}/compare-p{{p}}.jpg')
ov = subprocess.run(PY + ['scripts/seoul/bld/rapid_overlap.py', A], capture_output=True, text=True, encoding='utf8').stdout
for bid in ids:
    open(f'{{B}}/{{bid}}/work/overlap.txt', 'w', encoding='utf8').write(ov)
    subprocess.run(PY + ['scripts/seoul/bld/review_prep.py', 'sheet', A, bid])
json.dump({{'ids': ids, 'points': pts, 'routes': len(routes), 'driveS': round(t2 - t1), 'compareS': round(t3 - t2), 'holdS': round(time.time() - t0)}},
          open(B + '/.batch-last.json', 'w'))
print('BATCH DONE', ids, 'drive', round(t2 - t1), 's compare', round(t3 - t2), 's hold', round(time.time() - t0), 's', flush=True)
''')
    while True:       # ids added while a batch ran are taken by the next round of the same process (one waiter at a time)
        r = subprocess.run(['node', 'scripts/render/render-lock.mjs', 'run', '--'] + PY + [job], capture_output=True, text=True, encoding='utf8')
        print('\n'.join(l for l in r.stdout.splitlines() if l.startswith(('BATCH', 'SHEET'))))
        if r.returncode or 'BATCH DONE' not in r.stdout:      # a failed job must not re-log the previous batch
            print('BATCH FAILED', r.returncode, (r.stderr or r.stdout)[-1500:])
            with open(f'{B}/review-batches.jsonl', 'a') as f: f.write(json.dumps({'error': (r.stderr or r.stdout)[-300:], 'end': time.strftime('%H:%M:%S')}) + '\n')
            break
        last = json.load(open(f'{B}/.batch-last.json')) if os.path.exists(f'{B}/.batch-last.json') else {}
        last['waitS'] = round(time.time() - t_wait - last.get('holdS', 0)); last['end'] = time.strftime('%H:%M:%S')
        with open(f'{B}/review-batches.jsonl', 'a') as f: f.write(json.dumps(last) + '\n')
        print('BATCH LOG', last)
        if not (os.path.exists(Q) and open(Q).read().strip()): break
        t_wait = time.time()
finally:
    if os.path.exists(PIDF) and open(PIDF).read().strip() == str(os.getpid()): os.remove(PIDF)
