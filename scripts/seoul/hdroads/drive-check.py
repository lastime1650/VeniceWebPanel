# 주행 프레임 자동 검사 (메인 심사 2026-12-12): 노선마다 프레임 수 + 결함 프레임 목록
#  python -I drive-check.py <tile dir> <drive dir> --circle cx,cz,r [--core core.json] [--out report.json]
#  · 앞 20 m 안 찻길 없음: 카메라 앞 0·5·10·15·20 m 점이 HD 찻길(cls 0)·다리(1)·램프(3)·복제 roadFill 어디에도 없음 (시험판 원 안만)
#  · 다리 밑: 카메라 자리가 다리 노면(cls 1) 안인데 눈높이가 그 노면보다 0.5 m 넘게 낮음
#  · 발밑 면 없음: 프레임 기록 surf == 0 (걷는 면 광선이 아무것도 못 맞힘)
import sys, os, json, math, glob, argparse, collections
import numpy as np
import shapely
from shapely.geometry import Polygon
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from decode import read_tile


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('tdir'); ap.add_argument('ddir'); ap.add_argument('--circle', required=True); ap.add_argument('--core'); ap.add_argument('--out')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    cx, cz, R = map(float, a.circle.split(','))
    ix = json.load(open(f'{a.tdir}/index.json', encoding='utf8'))
    road, deck = [], []
    for fn in glob.glob(f'{a.tdir}/*.bin'):
        for pg in read_tile(fn, ix)['polys']:
            g = shapely.make_valid(Polygon(pg['rings'][0], pg['rings'][1:]))
            if pg['cls'] in (0, 1, 3): road.append(g)
            if pg['cls'] == 1:
                xy = np.vstack(pg['rings']); ys = np.concatenate([np.asarray(y) for y in pg['y']]) if pg['y'] else np.full(len(xy), np.nan)
                ok_ = np.isfinite(ys)
                deck.append((g, (xy[ok_], ys[ok_]) if ok_.any() else None))   # 그 자리 높이 = 가장 가까운 꼭짓점 (긴 다리는 기울어 있음)
    spec = os.path.join(HERE, '..', '..', '..', 'public', 'replica', 'yangjae.roads.json')
    if a.core and os.path.exists(spec):
        rs = json.load(open(spec, encoding='utf8'))
        road += [shapely.make_valid(Polygon(p)) for p in rs.get('roadFill', []) + rs.get('raised', []) if len(p) >= 3]
    RU = shapely.union_all(road); shapely.prepare(RU)
    datum = ix.get('datum', 0.0)
    rep = {}; tot = collections.Counter()
    for fj in sorted(glob.glob(f'{a.ddir}/*/frames.json')):
        M = json.load(open(fj, encoding='utf8')); tag = M['tag']; bad = []
        FX = np.array([[f['x'], f['z']] for f in M['frames']]); Ld = np.array([f['d'] for f in M['frames']], float)
        ahead = lambda d: (float(np.interp(d, Ld, FX[:, 0])), float(np.interp(d, Ld, FX[:, 1])))
        for f in M['frames']:
            why = []
            pts = [ahead(f['d'] + d) for d in (0, 5, 10, 15, 20) if f['d'] + d <= Ld[-1] + 0.1]   # 노선을 따라 (굽은 길에서 곧게 앞을 재면 길 밖)
            pin = [p for p in pts if math.hypot(p[0] - cx, p[1] - cz) < R - 15]
            if pin:
                cov = shapely.contains_xy(RU, np.array([p[0] for p in pin]), np.array([p[1] for p in pin]))
                if not cov.all():
                    why.append(f'no carriageway ahead {int((~cov).sum())}/{len(pin)}')
            if f.get('surf', 1) == 0:
                why.append('no surface under camera')
            for g, yy in deck:
                if yy is not None and g.contains(shapely.Point(f['x'], f['z'])) and f.get('eyeY') is not None:
                    y = float(yy[1][np.argmin(np.hypot(yy[0][:, 0] - f['x'], yy[0][:, 1] - f['z']))])
                    if f['eyeY'] < y - 0.5:
                        why.append(f'under deck (eye {f["eyeY"]:.1f} < deck {y:.1f})'); break
            if why:
                bad.append(dict(file=f['file'], d=f['d'], x=f['x'], z=f['z'], why=why))
                for w_ in why: tot[w_.split(' (')[0].split(' ahead')[0]] += 1
        rep[tag] = dict(frames=len(M['frames']), bad=len(bad), items=bad)
        print(f"{tag}: {len(M['frames'])} frames, {len(bad)} flagged", [(b_['file'], b_['why']) for b_ in bad[:6]])
    print('TOTAL', dict(tot), 'frames', sum(r['frames'] for r in rep.values()), 'flagged', sum(r['bad'] for r in rep.values()))
    if a.out:
        json.dump(dict(totals=dict(tot), routes=rep), open(a.out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
