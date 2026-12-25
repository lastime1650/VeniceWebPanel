# rv-measure 결과를 대장 높이(A16)와 견줌: python scripts/seoul/rapid/rv-validate.py <구역>
import os, sys, json, numpy as np
D = os.path.join('C:/VeniceWeb/refs/roadview', sys.argv[1]); R = json.load(open(os.path.join(D, 'rv-heights.json'), encoding='utf8'))
for nmin, spread in ((12, 0.12), (25, 0.08)):
    E = []
    for pid, r in R.items():
        for b in r['buildings']:
            if not b['flags'] & 8 or b['n'] < nmin or (b['q3'] - b['q1']) > spread * b['med']: continue
            E.append((b['med'] / b['hModel'] - 1, b['hModel'], b['dist'], b['kind']))
    e = np.array([x[0] for x in E])
    if len(e): print(f'n>={nmin} iqr<{spread}: pairs {len(e)} median {np.median(e):+.3f} |err| med {np.median(np.abs(e)):.3f} p80 {np.percentile(np.abs(e), 80):.3f} p90 {np.percentile(np.abs(e), 90):.3f} within10% {np.mean(np.abs(e) < 0.1):.2f}')
