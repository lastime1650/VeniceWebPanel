"""VeniceWeb cleanup approved by the user on 2026-12-19 ("12 GB 삭제"). It removes only the four listed groups of Claude-track intermediates.
- Old revision folders in pipelines/seoul_v5/claude/qa_renders. Kept per building: the newest revision, the live map revision
  (public/seoul-bld-claude/index.json) and every revision factory.json refers to.
- pipelines/seoul_v5/claude/reports/proof-ao and proof-pbr: finished 12-17 trials.
- refs/jongno-check/factory batches except the newest two, and refs/jongno-check/loader old-revision folders (same keep rule).
- __pycache__ folders outside node_modules/, models/ and Codex's pipelines/seoul_v5 (everything there except claude/).
Throttled: background I/O priority, and a 50 ms pause after every 500 files. Every removed path goes to reports/disk-scan/cleanup-20261219.log.
  python -B scripts/orchestrator/cleanup-20261219.py [--dry]"""
import os, re, sys, json, time, shutil, ctypes
DRY = '--dry' in sys.argv
try: ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00100000)
except Exception: pass
H = r'C:\VeniceWeb'; CL = os.path.join(H, r'pipelines\seoul_v5\claude')
LOG = open(os.path.join(H, r'reports\disk-scan\cleanup-20261219.log'), 'a', encoding='utf8')
live = {r['uid']: int(re.search(r'\.r(\d+)\.glb', r['glb']).group(1)) for r in json.load(open(os.path.join(H, r'public\seoul-bld-claude\index.json'), encoding='utf8'))}
fac = {}
for k in json.load(open(os.path.join(CL, r'state\factory.json'), encoding='utf8'))['buildings']:
    if ':' in k: i, r = k.split(':'); fac.setdefault(i, set()).add(int(r.lstrip('r')))
keep = lambda b, revs: {max(revs)} | ({live[b]} if b in live else set()) | fac.get(b, set())
freed = 0; nfiles = 0
def size(p):
    t = 0
    for dp, dn, fn in os.walk(p):
        for f in fn:
            try: t += os.stat(os.path.join(dp, f)).st_size
            except OSError: pass
    return t
def rm(p, why):
    global freed, nfiles
    s = size(p); freed += s
    LOG.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}\t{'DRY ' if DRY else ''}{why}\t{s}\t{p}\n")
    if DRY: return
    for dp, dn, fn in os.walk(p, topdown=False):
        for f in fn:
            try: os.remove(os.path.join(dp, f))
            except OSError as e: LOG.write(f'  fail {e}\n')
            nfiles += 1
            if nfiles % 500 == 0: time.sleep(0.05)
        try: os.rmdir(dp)
        except OSError: pass
# 1. old building revisions
qa = os.path.join(CL, 'qa_renders')
for b in sorted(os.listdir(qa)):
    p = os.path.join(qa, b)
    if not os.path.isdir(p): continue
    revs = {int(m.group(1)): os.path.join(p, s) for s in os.listdir(p) if (m := re.fullmatch(r'r(\d+)', s)) and os.path.isdir(os.path.join(p, s))}
    if not revs: continue
    k = keep(b, revs)
    for r, q in revs.items():
        if r not in k: rm(q, 'old-revision')
# 2. finished trials
for d in ('proof-ao', 'proof-pbr'):
    q = os.path.join(CL, 'reports', d)
    if os.path.isdir(q): rm(q, 'trial')
# 3. old check outputs
fb = os.path.join(H, r'refs\jongno-check\factory'); bs = sorted(x for x in os.listdir(fb) if os.path.isdir(os.path.join(fb, x)))
for x in bs[:-2]: rm(os.path.join(fb, x), 'old-batch')
ld = os.path.join(H, r'refs\jongno-check\loader'); by = {}
for s in os.listdir(ld):
    if (m := re.fullmatch(r'(NGII_\d+)-r(\d+)', s)): by.setdefault(m.group(1), {})[int(m.group(2))] = os.path.join(ld, s)
for b, revs in by.items():
    k = keep(b, revs)
    for r, q in revs.items():
        if r not in k: rm(q, 'old-loadercheck')
# 4. __pycache__
skip = (os.path.join(H, 'node_modules'), os.path.join(H, 'models'))
codex = os.path.join(H, r'pipelines\seoul_v5')
for dp, dn, fn in os.walk(H):
    if dp.startswith(skip) or (dp.startswith(codex) and not dp.startswith(CL)): dn[:] = []; continue
    if os.path.basename(dp) == '__pycache__': rm(dp, 'pycache'); dn[:] = []
LOG.close()
print(('DRY ' if DRY else '') + f'freed {freed/2**30:.2f} GB, files {nfiles}')
