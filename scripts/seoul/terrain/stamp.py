"""잰 땅의 판 표시 (오케스트레이터 2026-12-14: 모든 감사·검사 결과에 baseHash·builtAt). of(dir) = 땅 폴더 index.json 에서, raster(path, base) = assemble 한 장."""
import json, os, time
def of(d):
    try: i = json.load(open(os.path.join(d, 'index.json'), encoding='utf8'))
    except Exception: i = {}
    return dict(dir=d, version=i.get('version'), baseHash=i.get('baseHash'), builtAt=i.get('builtAt'), measuredAt=time.strftime('%Y-%m-%dT%H:%M:%S'))
def raster(p, base=None):
    st = os.stat(p); r = dict(raster=p, rasterMtime=time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(st.st_mtime)), measuredAt=time.strftime('%Y-%m-%dT%H:%M:%S'))
    if base: r.update({k: v for k, v in of(base).items() if k in ('baseHash', 'builtAt', 'version')}, baseDir=base)
    return r
