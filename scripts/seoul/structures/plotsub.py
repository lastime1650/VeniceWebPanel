import pickle, sys, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/structures')
from groundh import H, DATUM
from c5kread import read
nm = sys.argv[1]
els = pickle.load(open(f'C:/VeniceWeb/data/seoul/structures-work/sub_{nm}.pkl', 'rb'))
from subset_win import WIN
x0,z0,x1,z1=WIN[nm]
fig, ax = plt.subplots(figsize=(16, 16)); ax.set_xlim(x0,x1); ax.set_ylim(z0,z1)
col = {'1': '#dddddd', '2': 'purple', '3': 'red', '4': 'blue', '5': 'orange'}
for e in els:
    if e['lay'] == 'A3':
        for P in e['parts']: ax.fill(P[:, 0], P[:, 2], color=col.get(e['attr'].get('RoadType'), 'k'), alpha=0.35, lw=0)
c3c = {'2': 'green', '3': 'black', '8': 'magenta', '4': '#999999', '5': 'brown'}
for e in els:
    if e['lay'] == 'A2':
        for P in e['parts']: ax.plot(P[:, 0], P[:, 2], color='#88aaff', lw=0.4)
    if e['lay'] == 'C3':
        for P in e['parts']: ax.plot(P[:, 0], P[:, 2], color=c3c.get(e['attr'].get('Type'), 'y'), lw=0.8)
for code, c in (('N3A_A0070000', 'red'), ('N3A_A0090000', 'cyan'), ('N3A_A0063321', 'lime'), ('N3A_E0010001', 'navy'), ('N3L_F0030000', 'k'), ('N3A_A0110020', 'purple')):
    for k, g, r in read(code):
        for P in g:
            if P[:, 0].max() < ax.get_xlim()[0] or P[:, 0].min() > ax.get_xlim()[1] or P[:, 1].max() < ax.get_ylim()[0] or P[:, 1].min() > ax.get_ylim()[1]: continue
            ax.plot(P[:, 0], P[:, 1], color=c, lw=1.2 if code != 'N3L_F0030000' else 0.6, ls='--' if code.startswith('N3A') else '-')
ax.set_xlim(x0,x1); ax.set_ylim(z1,z0); ax.set_aspect('equal')
plt.savefig(f'C:/VeniceWeb/data/seoul/structures-work/plot_{nm}.png', dpi=90, bbox_inches='tight')
