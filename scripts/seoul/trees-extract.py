# 서울시 가로수 위치정보(열린데이터광장 OA-23040, xlsx) → 표준 라이브러리로 읽어 CSV 비슷한 JSON 줄로
#  python scripts/seoul/trees-extract.py refs/streettrees/seoul-trees-2026.xlsx refs/streettrees/seoul-trees-2026.json
import sys, zipfile, json, re
import xml.etree.ElementTree as ET
src, out = sys.argv[1], sys.argv[2]
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
z = zipfile.ZipFile(src)
ss = []
if 'xl/sharedStrings.xml' in z.namelist():
    for ev, el in ET.iterparse(z.open('xl/sharedStrings.xml')):
        if el.tag == NS + 'si':
            ss.append(''.join(t.text or '' for t in el.iter(NS + 't'))); el.clear()
sheets = sorted(n for n in z.namelist() if re.match(r'xl/worksheets/sheet\d+\.xml', n))
col = lambda ref: re.match(r'[A-Z]+', ref).group(0)
rows = []
for sh in sheets:
    for ev, el in ET.iterparse(z.open(sh)):
        if el.tag != NS + 'row': continue
        r = {}
        for c in el.iter(NS + 'c'):
            v = c.find(NS + 'v'); t = c.get('t')
            if t == 'inlineStr':
                val = ''.join(x.text or '' for x in c.iter(NS + 't'))
            elif v is None: continue
            elif t == 's': val = ss[int(v.text)]
            else: val = v.text
            r[col(c.get('r'))] = val
        rows.append(r); el.clear()
# 머리줄 = 칸이 가장 많은 첫 줄 (위에 제목 줄이 있음)
hi = max(range(min(30, len(rows))), key=lambda i: (len(rows[i]), -i))
head = rows[hi]
keys = sorted(head, key=lambda k: (len(k), k))
data = [{head[k]: r.get(k) for k in keys} for r in rows[hi + 1:] if len(r) >= len(head) // 2]
json.dump(data, open(out, 'w', encoding='utf8'), ensure_ascii=False)
open(out + '.head.txt', 'w', encoding='utf8').write(json.dumps({'headerRow': hi, 'cols': [head[k] for k in keys], 'sample': data[:3], 'n': len(data)}, ensure_ascii=False, indent=1))
