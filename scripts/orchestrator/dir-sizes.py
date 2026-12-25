"""Throttled folder-size survey (orchestrator 2026-12-19, user: clean VeniceWeb, measure in the background with a rate limit).
Metadata only (os.scandir + stat); contents are never read. The process enters Windows background mode (very low I/O priority) and sleeps
SLEEP s after every BATCH entries. Junctions and symlinks are not followed. Sizes are summed to depth DEPTH below ROOT.
  python -B scripts/orchestrator/dir-sizes.py C:\\VeniceWeb 3 reports/disk-scan/veniceweb.json"""
import os, sys, json, time, ctypes
root, depth, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
BATCH, SLEEP = 3000, 0.05
try: ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00100000)   # PROCESS_MODE_BACKGROUND_BEGIN
except Exception: pass
size, count = {}, {}; n = 0; t0 = time.time(); last = t0
def save(done=False):
    rows = sorted(({'path': k, 'GB': round(size[k]/2**30, 3), 'files': count[k]} for k in size), key=lambda r: -r['GB'])
    tmp = out + '.tmp'; open(tmp, 'w', encoding='utf8').write(json.dumps(dict(root=root, done=done, entries=n, minutes=round((time.time()-t0)/60, 1), rows=rows), ensure_ascii=False, indent=0)); os.replace(tmp, out)
stack = [root]; base = root.rstrip('\\')
while stack:
    d = stack.pop(); db = 0; df = 0
    try:
        with os.scandir(d) as it:
            for e in it:
                n += 1
                if n % BATCH == 0: time.sleep(SLEEP)
                try:
                    if e.is_symlink() or (e.is_dir(follow_symlinks=False) and os.path.isjunction(e.path)): continue
                    if e.is_dir(follow_symlinks=False): stack.append(e.path)
                    else: db += e.stat(follow_symlinks=False).st_size; df += 1
                except OSError: pass
    except OSError: continue
    if df:
        rel = d[len(base):].strip('\\'); parts = rel.split('\\') if rel else []; k = base
        size[k] = size.get(k, 0)+db; count[k] = count.get(k, 0)+df
        for p in parts[:depth]: k = k+'\\'+p; size[k] = size.get(k, 0)+db; count[k] = count.get(k, 0)+df
    if time.time()-last > 60: save(); last = time.time()
save(True); print('done', n, 'entries', round((time.time()-t0)/60, 1), 'min')
