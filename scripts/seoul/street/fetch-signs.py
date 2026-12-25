# Commons KR safety-sign SVGs (public domain; main-approved 2026-12-12) for every sign number in use
# (HD B1 SubType + 경찰청 OA-15540 MRK_NUM) → refs/roadsign/commons-svg/kr-safety/<code>.svg + index.json
# Finds files by CATEGORY, not by guessed names (main 2026-12-12): crawls 'Diagrams of road signs of South Korea'
# (historic signs left out), takes the sign number from the file title. Slow and resumable (Commons rate-limits).
import json, pickle, urllib.request, urllib.parse, sys, os, re, time
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/street')
UA = 'VeniceWeb-map-build/1.0 (local research; python-urllib)'
OUT = 'C:/VeniceWeb/refs/roadsign/commons-svg/kr-safety'
os.makedirs(OUT, exist_ok=True)
def get(url):
    for i in range(8):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(45 * (i + 1))
    raise SystemExit('rate limited')
def api(q): return json.loads(get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(q)))
def members(cat, kind):
    out, cont = [], {}
    while True:
        r = api(dict(action='query', list='categorymembers', cmtitle=cat, cmtype=kind, cmlimit=500, format='json', **cont)); time.sleep(2)
        out += [m['title'] for m in r.get('query', {}).get('categorymembers', [])]
        if 'continue' not in r: return out
        cont = {'cmcontinue': r['continue']['cmcontinue']}
# 1. crawl
seen, files, queue = set(), [], [('Category:Diagrams of road signs of South Korea', 0)] + [('Category:' + c, 1) for c in ('SVG prohibitory road signs of South Korea', 'SVG mandatory road signs of South Korea', 'SVG warning road signs of South Korea', 'SVG road signs in South Korea', 'SVG regulatory road signs of South Korea', 'SVG supplementary road signs of South Korea')]
while queue:
    c, d = queue.pop()
    if c in seen or 'historic' in c.lower() or 'expressway' in c.lower() or 'route' in c.lower(): continue
    seen.add(c); files += members(c, 'file')
    if d < 3: queue += [(s, d + 1) for s in members(c, 'subcat')]
files = sorted({f for f in files if f.lower().endswith('.svg')})
print('categories', len(seen), 'svg files', len(files))
# 2. numbers in use
from sources import load_all
d = pickle.load(open('C:/VeniceWeb/data/seoul/street-work/hd.pkl', 'rb'))
need = {(a.get('SubType') or '') for _, a, _ in d['B1']} | {r['num'] for r in load_all()['policeSign']}
need = {k for k in need if re.fullmatch(r'[1-4]\d\d(-\d+)?', k)} | {'221'}
# 3. title → code; rank: 'KR road sign NNN.svg' > 'Korea Traffic Safety Sign … NNN …' > other
def code_of(t):
    m = re.search(r'(?<![\d.])([1-4]\d\d)(?:[-_ ](\d{1,3}))?(?![\d.])', t[5:])
    return (m[1], m[2]) if m else (None, None)
def rank(t):
    if re.fullmatch(r'File:KR road sign \d{3}(-\d+)?\.svg', t): return 0
    if 'Korea Traffic Safety Sign' in t: return 1
    return 2
cand = {}
for t in files:
    base, sub = code_of(t)
    if not base: continue
    for code in ([f'{base}-{sub}'] if sub else []) + [base]:
        if code in need: cand.setdefault(code, []).append(t)
for c in cand: cand[c].sort(key=rank)
print('need', len(need), 'with candidates', len(cand)); print('no candidate', sorted(need - set(cand)))
OKLIC = lambda l: bool(re.search(r'public domain|PD|South Korea-Gov|KOGL', l, re.I))
REJECT = []
# 4. download (resume): per number the best-ranked candidate whose licence is public domain / KOGL (CC BY-SA redraws skipped)
meta = json.load(open(OUT + '/index.json', encoding='utf-8')) if os.path.exists(OUT + '/index.json') else []
meta = [m for m in meta if m['code'] in cand and OKLIC(m['lic']) and os.path.exists(f"{OUT}/{m['code']}.svg")]
done = {m['code'] for m in meta}
for code, ts in sorted(cand.items()):
    if code in done: continue
    for t in ts[:4]:
        ii = next(iter(api(dict(action='query', titles=t, prop='imageinfo', iiprop='url|extmetadata', format='json'))['query']['pages'].values()))['imageinfo'][0]
        lic = ii['extmetadata'].get('LicenseShortName', {}).get('value', '')
        if not OKLIC(lic): REJECT.append(dict(code=code, title=t, lic=lic)); time.sleep(2); continue
        time.sleep(4); open(f'{OUT}/{code}.svg', 'wb').write(get(ii['url'])); time.sleep(4)
        meta.append(dict(code=code, title=t, url=ii['descriptionurl'], lic=lic))
        json.dump(meta, open(OUT + '/index.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        break
json.dump(dict(need=sorted(need), found=sorted(m['code'] for m in meta), missing=sorted(need - {m['code'] for m in meta} - {m['code'].split('-')[0] for m in meta}), rejectedLicence=REJECT), open(OUT + '/coverage.json', 'w', encoding='utf-8'), indent=1)
print(len(meta), 'files;', 'licences', sorted({m['lic'] for m in meta}))
