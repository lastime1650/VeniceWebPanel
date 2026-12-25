# Survey of street-furniture sources: headers, row counts, sample rows (UTF-8 out).
import sys, os, glob, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
D = 'C:/VeniceWeb/data/seoul/src/seoul-open'
import openpyxl
for p in sorted(glob.glob(D + '/*.csv')):
    for enc in ('utf-8-sig', 'cp949'):
        try:
            with open(p, encoding=enc) as fh:
                h = fh.readline().strip(); r = fh.readline().strip(); n = sum(1 for _ in fh) + 1
            break
        except UnicodeDecodeError: pass
    print('==', os.path.basename(p), enc, n); print(' H', h[:400]); print(' R', r[:300])
for p in sorted(glob.glob(D + '/*.xlsx')):
    wb = openpyxl.load_workbook(p, read_only=True)
    for ws in wb.worksheets:
        rows = ws.iter_rows(values_only=True)
        hdr = []; sample = []
        n = 0
        for i, row in enumerate(rows):
            if i < 4: sample.append(row)
            n += 1
        print('==', os.path.basename(p), ws.title, n)
        for s in sample: print(' ', [str(c)[:30] for c in s][:20])
