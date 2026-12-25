# 시험판 창의 HD 요소만 → data/seoul/structures-work/sub_<name>.pkl
import pickle, sys, numpy as np
WIN = {'yjtun': (-6200, 950, -5600, 1550), 'yjunder': (-6650, 3800, -6050, 4400)}
els = pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb'))
for nm, (x0, z0, x1, z1) in WIN.items():
    out = []
    for e in els:
        P = np.vstack(e['parts'])
        if (P[:, 0].max() < x0 - 50 or P[:, 0].min() > x1 + 50 or P[:, 2].max() < z0 - 50 or P[:, 2].min() > z1 + 50): continue
        out.append(e)
    pickle.dump(out, open(f'C:/VeniceWeb/data/seoul/structures-work/sub_{nm}.pkl', 'wb'))
    print(nm, len(out))
