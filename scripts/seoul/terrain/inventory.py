# 1:5,000 연속수치지도 층 목록: 각 zip 을 data/seoul/ground/work/c5k 에 풀고 (없을 때만) DBF 필드·개수·대표값을 적음 → refs/terrain/core/c5k-inventory.json
import os, sys, json, zipfile, collections
sys.path.insert(0, os.path.dirname(__file__)); from shp import read_dbf
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); os.chdir(ROOT)
SRC = 'data/seoul/src/ngii/contin5000'; OUT = 'data/seoul/ground/work/c5k'
inv = {}
for f in sorted(os.listdir(SRC)):
    if not f.endswith('.zip'): continue
    code = f.split('_', 1)[1][:-4] if f.startswith('(') else f
    code = code[code.index('N3'):]
    z = zipfile.ZipFile(f'{SRC}/{f}', metadata_encoding='cp949')
    for n in z.namelist():
        base = os.path.basename(n)
        if base.lower().endswith(('.shp', '.dbf', '.shx', '.prj')) and not os.path.exists(f'{OUT}/{base}'):
            open(f'{OUT}/{base}', 'wb').write(z.read(n))
    dbf = f'{OUT}/{code}.dbf'
    if not os.path.exists(dbf):
        inv[code] = {'files': z.namelist()}; continue
    fields, rows = read_dbf(dbf)
    info = {'n': len(rows), 'fields': [x[0] for x in fields], 'size_mb': round(os.path.getsize(f'{OUT}/{code}.shp') / 1e6, 1)}
    for fl, typ, ln in fields:
        if typ == 'C':
            c = collections.Counter(r[fl] for r in rows)
            if len(c) <= 40: info['v_' + fl] = c.most_common(12)
            else: info['ex_' + fl] = [k for k, _ in c.most_common(5)]
    inv[code] = info
json.dump(inv, open('refs/terrain/core/c5k-inventory.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for k, v in inv.items(): print(k, v.get('n'), v.get('fields'))
