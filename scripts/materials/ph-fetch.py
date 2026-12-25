# Poly Haven CC0 texture sets -> refs/materials/src/<set>[_2k]/{diff,nor,rough,ao}.jpg (md5-checked). materials session 2026-12-14
# python -I scripts/materials/ph-fetch.py set[:res] ...
import hashlib, json, os, sys, urllib.request
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'refs', 'materials', 'src')
MAPS = {'diff': 'Diffuse', 'nor': 'nor_gl', 'rough': 'Rough', 'ao': 'AO'}
UA = {'User-Agent': 'venice-materials/1.0'}
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
log = []
for arg in sys.argv[1:]:
    s, _, res = arg.partition(':'); res = res or '1k'
    d = os.path.join(ROOT, s + ('' if res == '1k' else '_' + res)); os.makedirs(d, exist_ok=True)
    files = json.loads(get('https://api.polyhaven.com/files/' + s))
    for k, m in MAPS.items():
        f = files[m][res]['jpg']; out = os.path.join(d, k + '.jpg')
        if os.path.exists(out) and hashlib.md5(open(out, 'rb').read()).hexdigest() == f['md5']: continue
        b = get(f['url'])
        assert hashlib.md5(b).hexdigest() == f['md5'], (s, k)
        open(out + '.part', 'wb').write(b); os.replace(out + '.part', out)
        log.append((s, res, k, len(b)))
    print(s, res, 'ok', flush=True)
print('bytes', sum(x[3] for x in log))
