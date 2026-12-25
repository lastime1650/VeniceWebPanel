#!/bin/bash
# r6 = r5 + 치우침 고침: 치우침이 0.05 m 넘게 바뀐 칸이 덧댄 창에 든 블록만 지우고 다시 풂 → 한 장 → base-latest
cd /c/VeniceWeb
# 구덩이 지표용: r5 한 장 보관 (r2 는 v3-global-r2.f32.npy) → r2·r5 구덩이 (같은 물 거름 판)
cp data/seoul/ground/work/v3-global.f32.npy data/seoul/ground/work/v3-global-r5.f32.npy
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/pits.py data/seoul/ground/work/v3-global-r2.f32.npy refs/terrain/core/pits-r2.json > refs/terrain/core/pits-r2.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/pits.py data/seoul/ground/work/v3-global-r5.f32.npy refs/terrain/core/pits-r5.json > refs/terrain/core/pits-r5.log 2>&1
python -I -X utf8 - <<'PY'
import numpy as np, os
R0=np.load('data/seoul/ground/work/ngii_bias50.npy'); R1=np.load('data/seoul/ground/work/ngii_bias50_w.npy'); ch=np.abs(R1-R0)>0.05
X0,Z0,C,BLK,PAD=-32000,-30000,50,2000,300; n=0
for bz in range(Z0,20000,BLK):
  for bx in range(X0,12000,BLK):
    j0=max(0,(bz-PAD-Z0)//C); j1=(bz+BLK+PAD-Z0)//C+1; i0=max(0,(bx-PAD-X0)//C); i1=(bx+BLK+PAD-X0)//C+1
    if ch[j0:j1,i0:i1].any():
      f=f'data/seoul/ground/work/v3blocks/{bx}_{bz}.npz'
      if os.path.exists(f): os.remove(f); n+=1
# 건물 비트만 있고 도로 면 안인 HD 점(r5 는 덮임으로 봄, 이제는 아님) 이 든 블록도
b=np.load('data/seoul/ground/work/hd_cover_bits.npy'); ir=np.load('data/seoul/ground/work/hd_inroad.npy'); H=np.load('data/seoul/ground/work/hdmap_pts.npz')
m=((b&8)>0)&((b&7)==0)&ir&(H['sk']!=1); keys=set()
for x,z in zip(H['x'][m],H['z'][m]):
  for dx in (-PAD,0,PAD):
    for dz in (-PAD,0,PAD): keys.add((int((x+dx-X0)//BLK)*BLK+X0,int((z+dz-Z0)//BLK)*BLK+Z0))
for bx,bz in keys:
  f=f'data/seoul/ground/work/v3blocks/{bx}_{bz}.npz'
  if os.path.exists(f): os.remove(f); n+=1
# 물 마디 뺌(water_drop.npz, waterthin.py 규칙 A/B/C) 이 덧댄 창에 든 블록도
D=np.load('data/seoul/ground/work/water_drop.npz'); wk=set()
for k in D.files:
  tx,tz=map(int,k.split('_')); jj,ii=np.nonzero(D[k]); xs=tx*1000+ii*5.; zs=tz*1000+jj*5.
  for dx in (-PAD,0,PAD):
    for dz in (-PAD,0,PAD): wk|=set(zip(((xs+dx-X0)//BLK*BLK+X0).astype(int).tolist(),((zs+dz-Z0)//BLK*BLK+Z0).astype(int).tolist()))
for bx,bz in wk:
  f=f'data/seoul/ground/work/v3blocks/{bx}_{bz}.npz'
  if os.path.exists(f): os.remove(f); n+=1
print('blocks removed for re-solve', n, '(building-in-road blocks', len(keys), ', water-drop blocks', len(wk), ')')
PY
bash scripts/seoul/terrain/run-v3.sh > data/seoul/ground/work/run-v3-r6.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/audit.py data/seoul/ground/stage/base-latest refs/terrain/core/audit-v3r6.json > refs/terrain/core/audit-v3r6.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/pits.py data/seoul/ground/work/v3-global.f32.npy refs/terrain/core/pits-r6.json > refs/terrain/core/pits-r6.log 2>&1
echo R6-END
