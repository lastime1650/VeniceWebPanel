# NGII 정밀도로지도 zip 에서 필요한 것만 푼다 (2026-12-11).
#  zip 하나 = 구/사업구역 하나, 안에 SEC### 구간들. 각 구간에 HDMap 세 좌표판 + GNSS-INS 궤적(txt, 구당 ~27 GB) + 기준점 사진.
#  쓰는 것: HDMap_UTMK_정표고 (EPSG:5179, 정표고) 벡터 + 구간 META xlsx. 궤적·사진·다른 좌표판은 풀지 않는다.
#  python -I scripts/seoul/hdmap/extract.py [zip 폴더] [출력 폴더]   (다 받은 zip 만; .irx 가 남은 것은 건너뜀, 다시 돌려도 안전)
#  원본은 이 PC 에만 (국외 반출·목적 외 사용 금지). public/ 에는 가공한 기하만.
import sys, os, zipfile, json, time
src = sys.argv[1] if len(sys.argv) > 1 else r'C:\VeniceWeb\data\seoul\src\ngii\hdmap'
dst = sys.argv[2] if len(sys.argv) > 2 else os.path.join(src, 'x')
os.makedirs(dst, exist_ok=True)
WANT = 'HDMap_UTMK_정표고'
done = []
for fn in sorted(os.listdir(src)):
    if not fn.endswith('.zip'): continue
    zp = os.path.join(src, fn)
    if os.path.exists(zp + '.irx') or os.path.getsize(zp) == 0: continue
    key = fn[:-4].replace('(B110)정밀도로지도_', '')
    out = os.path.join(dst, key); mark = os.path.join(out, '_done.json')
    if os.path.exists(mark): continue
    t0 = time.time(); n = 0; size = 0
    with zipfile.ZipFile(zp, metadata_encoding='cp949') as z:
        for i in z.infolist():
            p = i.filename.split('/')
            if i.is_dir(): continue
            keep = (len(p) >= 3 and p[1] == WANT) or (len(p) == 2 and p[1].startswith('META') and p[1].endswith('.xlsx'))
            if not keep: continue
            # 경로 안전: zip 안 이름이 출력 폴더 밖으로 나가지 않게
            rel = os.path.normpath(os.path.join(*[q for q in p if q not in ('', '.', '..')]))
            tgt = os.path.join(out, rel)
            if not os.path.abspath(tgt).startswith(os.path.abspath(out)): continue
            os.makedirs(os.path.dirname(tgt), exist_ok=True)
            with z.open(i) as r, open(tgt, 'wb') as w: w.write(r.read())
            n += 1; size += i.file_size
    os.makedirs(out, exist_ok=True)
    json.dump({'zip': fn, 'files': n, 'bytes': size, 'layerset': WANT, 'sec': time.time() - t0}, open(mark, 'w', encoding='utf-8'), ensure_ascii=False)
    done.append((key, n, round(size / 1e6, 1)))
    print(f'{key}: {n} files, {size/1e6:.1f} MB', flush=True)
print('extracted', len(done))
