# NGII 정밀도로지도 zip 의 MMS GNSS-INS 궤적을 작게 줄여 보관 (사용자 2026-12-11 "줄여서 보관")
#  형식 (zip 마다 다름 — 헤더를 읽어 열을 맞춘다):
#   - Inertial Explorer .ie.txt : 'NN: 이름 단위' 열 목록. 시각 = 'Seconds since 1980' 또는 'Seconds of the Week'(주 번호 없음).
#       100 Hz(0.01 s) / 정수 초에 여러 줄(초 안 순번으로 소수 시각 복원) / 4 Hz / 1 Hz, 열 21–22 개, 자세 표준편차 없는 것도 있음
#   - Applanix POSPac 내보내기 .pac2.txt : 'GPS Week, Seconds of the Week, Julian Date, 경도(+D d M m S s) …' 200 Hz
#   - 위치 없는 작은 메타(.pac1 헤더, .pac3 위성수) : 원문 그대로 traj/raw/ 에 복사
#  - 중복 제거: 같은 궤적 파일이 구간(SEC)마다, zip 끼리도 복사돼 있음 → (크기, CRC) 로 한 번만
#  - 10 Hz 로 줄임 (원본이 10 Hz 이하면 전부)
#  - 남기는 값: 시각, 위치(EPSG:5179 x/y), 타원체고(WGS84 — 정표고 아님; 강남에서 HD map Z 보다 ≈25.5 m 높음 = 지오이드 + 안테나),
#    롤·피치·헤딩, 위치·자세 표준편차 6개(없으면 NaN), Fixed 여부(255 = 모름). DOP·위성수는 버림.
#  - 출력: <zip 폴더>/traj/<project>__<crc>.npz + traj/index.json (어느 zip·구간에서 왔는지)
#  python scripts/seoul/hdmap/gnss_pack.py [zip 폴더] [시험: zip 이름 일부]   (다 받은 zip 만; 다시 돌려도 안전)
#  원본·결과 모두 이 PC 에만 (국외 반출·목적 외 사용 금지).
import sys, os, io, re, json, time, zipfile, ctypes, shutil
from array import array
import numpy as np
from pyproj import Transformer

if os.name == 'nt':   # 낮은 우선순위 (다른 세션 작업 방해하지 않게)
    try: ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
    except Exception: pass

src = sys.argv[1] if len(sys.argv) > 1 else r'C:\VeniceWeb\data\seoul\src\ngii\hdmap'
only = sys.argv[2] if len(sys.argv) > 2 else None
out = os.path.join(src, 'traj'); os.makedirs(out, exist_ok=True)
rawdir = os.path.join(out, 'raw')
idx_path = os.path.join(out, 'index.json')
index = json.load(open(idx_path, encoding='utf-8')) if os.path.exists(idx_path) else {}
tf = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True)
RATE = 10.0
KEYS = ('t', 'lon', 'lat', 'h', 'roll', 'pitch', 'hdg', 'sdE', 'sdN', 'sdH', 'sdR', 'sdP', 'sdY')
IE_NAMES = {'GPSTime': 't', 'Longitude': 'lon', 'Latitude': 'lat', 'H-Ell': 'h', 'Roll': 'roll', 'Pitch': 'pitch', 'Heading': 'hdg',
            'SDEast': 'sdE', 'SDNorth': 'sdN', 'SDHeight': 'sdH', 'RollSD': 'sdR', 'PitchSD': 'sdP', 'HdngSD': 'sdY', 'AmbStatus': 'amb'}

def dms3(d, m, s):
    neg = d.startswith('-'); v = abs(float(d)) + float(m) / 60 + float(s) / 3600
    return -v if neg else v

DMS_RE = re.compile(r'^([+-]?)(\d+)d(\d+)m([\d.]+)s$')
def dms1(tok):
    m = DMS_RE.match(tok); v = int(m.group(2)) + int(m.group(3)) / 60 + float(m.group(4)) / 3600
    return -v if m.group(1) == '-' else v

def isnum(s):
    try: float(s); return True
    except ValueError: return False

def ie_layout(header):
    """'NN: 이름 단위…' 줄들 → (토큰 위치 사전, 시각 기준, 토큰 수)"""
    pos = {}; k = 0; tref = 'gps_since_1980'
    for l in header:
        m = re.match(r'\s+(\d\d): (\S+)\s+(.*)$', l)
        if not m: continue
        name, rest = m.group(2), m.group(3)
        width = 3 if name in ('Longitude', 'Latitude') and 'Degrees Minutes Sec' in rest else 1
        if name == 'GPSTime' and 'Week' in rest: tref = 'gps_sow'
        if name in IE_NAMES: pos[IE_NAMES[name]] = (k, width)
        k += width
    return pos, tref, k

class Sink:
    def __init__(self): self.c = {k: array('d') for k in KEYS}; self.fixed = array('B'); self.last = -1e18
    def accept(self, t): return t >= self.last + 1 / RATE - 1e-6
    def add(self, t, row, fx):
        self.last = t; self.c['t'].append(t)
        for k in KEYS[1:]: self.c[k].append(row.get(k, float('nan')))
        self.fixed.append(fx)

def pack(z, info):
    proj = None; header = []; kind = None; pos = None; tref = None; ntok = None
    sink = Sink(); group = []; gkey = None; nlines = 0
    def parse(p):
        if kind == 'ie':
            row = {}
            for key, (i, w) in pos.items():
                if key in ('amb', 't') or i + w > len(p): continue
                row[key] = dms3(*p[i:i+3]) if w == 3 else float(p[i])
            if 'lon' not in row or 'lat' not in row: return None, 0
            a = pos.get('amb'); fx = 255 if not a or a[0] >= len(p) else (1 if p[a[0]].lower().startswith('fix') else 0)
            return row, fx
        row = {'lon': dms1(p[3]), 'lat': dms1(p[4]), 'h': float(p[5]), 'roll': float(p[6]), 'pitch': float(p[7]), 'hdg': float(p[8])}
        for k, j in (('sdE', 9), ('sdN', 10), ('sdH', 11), ('sdR', 12), ('sdP', 13), ('sdY', 14)):
            if j < len(p): row[k] = float(p[j])
        return row, 255
    def flush():
        n = len(group)
        for i, (tt, p) in enumerate(group):
            t = tt + (i / n if n > 1 and tt == int(tt) else 0.0)
            if not sink.accept(t): continue
            try: row, fx = parse(p)
            except (ValueError, AttributeError, TypeError, IndexError): continue
            if row is not None: sink.add(t, row, fx)
        group.clear()
    with z.open(info) as raw:
        f = io.TextIOWrapper(raw, encoding='cp949', errors='replace', newline=None)
        for line in f:
            nlines += 1
            p = line.split()
            if kind is None:
                if line.startswith('Project:'): proj = line.split(':', 1)[1].strip()
                if 'GPS Week' in line and 'Seconds of the Week' in line: kind = 'pac2'; tref = 'gps_since_1980'; continue
                if p and isnum(p[0]) and len(p) >= 8 and any(re.match(r'\s+\d\d: GPSTime', h) for h in header):
                    pos, tref, ntok = ie_layout(header); kind = 'ie'
                else:
                    header.append(line)
                    if len(header) > 400: return None, 'unknown'
                    continue
            if kind == 'ie':
                if len(p) < ntok - 6 or not isnum(p[0]): continue
                t = float(p[0])
            else:  # pac2: week sow jd lon lat h roll pitch hdg sdE sdN sdH sdR sdP sdY
                if len(p) < 9 or not isnum(p[0]) or not isnum(p[1]): continue
                t = float(p[0]) * 604800 + float(p[1])
            if t != gkey: flush(); gkey = t
            group.append((t, p))
    flush()
    n = len(sink.c['t'])
    if n == 0: return None, kind or 'nodata'
    C = {k: np.frombuffer(v, dtype=np.float64) for k, v in sink.c.items()}
    x, y = tf.transform(C['lon'], C['lat']); x = np.asarray(x); y = np.asarray(y)
    t0 = float(C['t'][0]); x0 = float(np.round(np.nanmean(x))); y0 = float(np.round(np.nanmean(y)))
    proj = proj or os.path.basename(info.filename)
    safe = ''.join(c if c.isalnum() or c in '-_,' else '_' for c in proj)[:80]
    fn = f'{safe}__{info.CRC:08x}.npz'
    dt = np.diff(C['t']); rate = float(1 / np.median(dt)) if len(dt) else None
    meta = {'project': proj, 'format': kind, 'time_ref': tref, 'crs': 'EPSG:5179', 'height': 'ellipsoidal WGS84 (H-Ell), not orthometric',
            'rate_hz': round(rate, 2) if rate else None, 't0': t0, 'x0': x0, 'y0': y0, 'epochs': n, 'src_lines': nlines,
            'columns': 't_cs: centiseconds since t0 (u4); x,y: m minus x0,y0 (f4); h: m (f4); roll,pitch,hdg: deg (f4); sd: E,N,H m + roll,pitch,hdg deg (f2, NaN = none); fixed: 1/0, 255 = unknown (u1)'}
    np.savez_compressed(os.path.join(out, fn),
        t_cs=np.round((C['t'] - t0) * 100).astype(np.uint32), x=(x - x0).astype(np.float32), y=(y - y0).astype(np.float32),
        h=C['h'].astype(np.float32), roll=C['roll'].astype(np.float32), pitch=C['pitch'].astype(np.float32), hdg=C['hdg'].astype(np.float32),
        sd=np.stack([C[k] for k in ('sdE', 'sdN', 'sdH', 'sdR', 'sdP', 'sdY')], 1).astype(np.float16),
        fixed=np.frombuffer(sink.fixed, dtype=np.uint8), meta=np.array(json.dumps(meta, ensure_ascii=False)))
    return {'npz': fn, 'project': proj, 'format': kind, 'time_ref': tref, 'rate_hz': meta['rate_hz'], 'epochs': n, 'x0': x0, 'y0': y0,
            'bbox': [float(np.nanmin(x)), float(np.nanmin(y)), float(np.nanmax(x)), float(np.nanmax(y))], 'members': []}, kind

def keep_raw(z, info, key):
    os.makedirs(rawdir, exist_ok=True)
    fn = f'{key}__' + ''.join(c if c.isalnum() or c in '-_.' else '_' for c in info.filename.split('/')[-1])
    with z.open(info) as r, open(os.path.join(rawdir, fn), 'wb') as w: shutil.copyfileobj(r, w)
    return 'raw/' + fn

t_start = time.time(); new = 0
for zn in sorted(os.listdir(src)):
    if not zn.endswith('.zip'): continue
    if only and only not in zn: continue
    zp = os.path.join(src, zn)
    if os.path.exists(zp + '.irx') or os.path.getsize(zp) == 0: continue
    with zipfile.ZipFile(zp, metadata_encoding='cp949') as z:
        for info in z.infolist():
            if info.is_dir() or '/GNSS-INS/' not in info.filename: continue
            key = f'{info.file_size}_{info.CRC:08x}'; ref = f'{zn}::{info.filename}'
            cur = index.get(key)
            if cur is None or (not cur.get('npz') and not cur.get('raw')):
                t1 = time.time(); rec, kind = pack(z, info)
                old = cur['members'] if cur else []
                if rec is None:
                    rec = {'npz': None, 'format': kind, 'members': []}
                    if info.file_size <= 5_000_000: rec['raw'] = keep_raw(z, info, key)
                    print(f'no positions ({kind}) {info.filename.split("/")[-1]} {info.file_size} B' + (' → raw copy' if rec.get('raw') else ' — NOT KEPT'), flush=True)
                else:
                    new += 1
                    print(f'{rec["npz"]}: {rec["epochs"]} epochs, src {rec["rate_hz"]} Hz, {rec["format"]}/{rec["time_ref"]}, {time.time()-t1:.0f}s', flush=True)
                rec['members'] = old; index[key] = rec
            if ref not in index[key]['members']: index[key]['members'].append(ref)
    json.dump(index, open(idx_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
lost = [k for k, v in index.items() if not v.get('npz') and not v.get('raw')]
tot = sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out) if f.endswith('.npz'))
print(f'new {new}, packed {sum(1 for v in index.values() if v.get("npz"))}, raw {sum(1 for v in index.values() if v.get("raw"))}, NOT KEPT {len(lost)}, npz total {tot/1e6:.1f} MB, {time.time()-t_start:.0f}s')
for k in lost: print('  not kept:', k, index[k].get('format'), index[k]['members'][:1])
