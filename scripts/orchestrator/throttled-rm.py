"""Throttled permanent delete of folders the user approved (orchestrator 2026-12-19). Background I/O priority; 50 ms pause after every
400 files; files in use are skipped and logged. Junctions and symlinks are removed as links, never followed.
Every target and its freed size go to reports/disk-scan/rm-<tag>.log.
  python -B scripts/orchestrator/throttled-rm.py <tag> <path> [<path> ...]    (--contents: empty each folder but keep it)"""
import os, sys, time, ctypes, stat
try: ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00100000)
except Exception: pass
args = sys.argv[1:]; contents = '--contents' in args; args = [a for a in args if a != '--contents']
tag, targets = args[0], [l.strip() for a in args[1:] for l in (open(a[1:], encoding="utf8").read().splitlines() if a.startswith("@") else [a]) if l.strip()]
log = open(fr'C:\VeniceWeb\reports\disk-scan\rm-{tag}.log', 'a', encoding='utf8')
n = 0; freed = 0; skipped = 0
def unlink(p):
    global n, freed, skipped
    try:
        s = os.lstat(p).st_size
        try: os.remove(p)
        except PermissionError: os.chmod(p, stat.S_IWRITE); os.remove(p)
        freed += s
    except OSError as e: skipped += 1; log.write(f'  skip {p}: {e.__class__.__name__}\n')
    n += 1
    if n % 400 == 0: time.sleep(0.05)
for t in targets:
    f0 = freed; t0 = time.time()
    if not os.path.exists(t): log.write(f'{time.strftime("%H:%M:%S")} missing {t}\n'); continue
    for dp, dn, fn in os.walk(t, topdown=False):
        for f in fn: unlink(os.path.join(dp, f))
        for d in dn:
            q = os.path.join(dp, d)
            if os.path.islink(q) or os.path.isjunction(q):
                try: os.rmdir(q) if os.path.isjunction(q) else os.unlink(q)
                except OSError: pass
            else:
                try: os.rmdir(q)
                except OSError: pass
    if not contents:
        try: os.rmdir(t)
        except OSError: pass
    log.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")}\t{(freed-f0)/2**30:.2f} GB\t{time.time()-t0:.0f} s\t{t}\n'); log.flush()
log.write(f'TOTAL {freed/2**30:.2f} GB, {n} files, skipped {skipped}\n'); log.close()
print(f'freed {freed/2**30:.2f} GB, files {n}, skipped {skipped}')
