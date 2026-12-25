#!/bin/bash
# r7b (2026-12-14): r7 + DTM_DECKFREE (교량·고가 밑 땅 묻힘 고침) — r7 에서 묻힘 점이 든 2 km 블록만 다시 풂 → base-exp → 감사 → core-exp
cd /c/VeniceWeb; W=data/seoul/ground/work; O=refs/terrain/core
export DTM_WL=$W/water_level_r7.npz DTM_DECKFREE=1
until grep -q R7-END $W/run-r7.log 2>/dev/null && grep -q AFTER7-END $O/after-r7.log 2>/dev/null; do sleep 60; done
M=$(md5sum $DTM_WL | cut -c1-32); echo "water md5 $M"; [ "$M" = "5fbb647ab8599967b4f807b0b25910d2" ] || { echo "WATER MD5 MISMATCH"; exit 2; }
python -I -X utf8 scripts/seoul/terrain/deckburied.py $W/v3-global-r7.f32.npy $O/deckburied-r7.json --base=data/seoul/ground/stage/base-r7
python -I -X utf8 - <<'PY'
import json, numpy as np, os, shutil
W='data/seoul/ground/work'; H=np.load(f'{W}/hdmap_pts.npz'); keep=H['sk']!=1; bt=np.load(f'{W}/hd_cover_bits.npy')
m=keep&((bt&7)>0); x,z=H['x'][m],H['z'][m]
G=np.load(f'{W}/v3-global-r7.f32.npy',mmap_mode='r'); i=np.round((x+32000)/5).astype(int); j=np.round((z+30000)/5).astype(int)
e=H['h'][m]-0.10-G[j,i]; bad=e<1.0      # 덮인 노면이 땅에서 1 m 안 = 다시 풀 후보 (NGII 받침 여부는 풀이가 판단)
keys=sorted({f'{int(a)}_{int(b)}' for a,b in zip(np.floor(x[bad]/2000)*2000,np.floor(z[bad]/2000)*2000)})
os.makedirs(f'{W}/v3blocks-r7only',exist_ok=True); n=0
for k in keys:
    f=f'{W}/v3blocks/{k}.npz'
    if os.path.exists(f): shutil.move(f,f'{W}/v3blocks-r7only/{k}.npz'); n+=1
json.dump(keys,open('refs/terrain/core/r7b-blocks.json','w')); print('r7b blocks',n)
PY
bash scripts/seoul/terrain/run-v3.sh > $W/run-v3-r7b.log 2>&1 || { echo "run-v3 r7b failed"; exit 1; }
cp $W/v3-global.f32.npy $W/v3-global-r7b.f32.npy; rm -rf data/seoul/ground/stage/base-r7b; cp -r data/seoul/ground/stage/base-exp data/seoul/ground/stage/base-r7b
B=data/seoul/ground/stage/base-r7b
L() { RENDER_LANE=batch node scripts/render/render-lock.mjs run -- "$@"; }
L python -I -X utf8 scripts/seoul/terrain/audit.py $B $O/audit-v3r7b.json > $O/audit-v3r7b.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/pits.py $W/v3-global-r7b.f32.npy $O/pits-r7b.json --base=$B > $O/pits-r7b.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7b.f32.npy $O/abovemesh-r7b.json --base=$B > $O/abovemesh-r7b.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7b.f32.npy $O/abovemesh-r7b-plate80.json --base=$B --plate80 > $O/abovemesh-r7b-plate80.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/floodpits.py $W/v3-global-r7b.f32.npy $O/floodpits-r7b.json --base=$B > $O/floodpits-r7b.log 2>&1
python -I -X utf8 scripts/seoul/terrain/deckburied.py $W/v3-global-r7b.f32.npy $O/deckburied-r7b.json --base=$B
POST_B=$B POST_TAG=r7b bash scripts/seoul/terrain/post-r5.sh > $O/post-r7b.log 2>&1
echo R7B-END $(date +%H:%M)
