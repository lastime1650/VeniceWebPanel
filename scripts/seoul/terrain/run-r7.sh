#!/bin/bash
# r7 (2026-12-14 오케스트레이터): σ_spot 0.1·Huber 없음, HD 링크 |med|>10 뺌, 보도 항은 링크 판정 뒤·NGII ±1.5 m, DEM90 약한 사전값, 옹벽 끊김선 골 막기,
#   (DEM90 사전값은 끔 — 오케스트레이터) 좁은 물 한쪽 제약(키 있을 때), 수위 = terrain-river v4 고정판 사본 (md5 5fbb647a…) + waterthin A–E. 전 블록 다시 → stage/base-exp → core-exp
cd /c/VeniceWeb
export DTM_WL=data/seoul/ground/work/water_level_r7.npz
M=$(md5sum $DTM_WL | cut -c1-32); echo "water level $DTM_WL md5 $M"
[ "$M" = "5fbb647ab8599967b4f807b0b25910d2" ] || { echo "WATER MD5 MISMATCH — stop"; exit 2; }
W=data/seoul/ground/work
[ -d $W/v3blocks-r6 ] || mv $W/v3blocks $W/v3blocks-r6; mkdir -p $W/v3blocks
bash scripts/seoul/terrain/run-v3.sh > $W/run-v3-r7.log 2>&1 || { echo "run-v3 failed"; exit 1; }
cp $W/v3-global.f32.npy $W/v3-global-r7.f32.npy; rm -rf data/seoul/ground/stage/base-r7; cp -r data/seoul/ground/stage/base-exp data/seoul/ground/stage/base-r7
B=data/seoul/ground/stage/base-r7; O=refs/terrain/core; L="RENDER_LANE=batch node scripts/render/render-lock.mjs run --"
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/audit.py $B $O/audit-v3r7.json > $O/audit-v3r7.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/pits.py $W/v3-global-r7.f32.npy $O/pits-r7.json --base=$B > $O/pits-r7.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/pitcls.py $W/v3-global-r7.f32.npy $O/pitcls-r7.json --base=$B > $O/pitcls-r7.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7.f32.npy $O/abovemesh-r7.json --base=$B > $O/abovemesh-r7.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7.f32.npy $O/abovemesh-r7-plate80.json --base=$B --plate80 > $O/abovemesh-r7-plate80.log 2>&1

POST_B=data/seoul/ground/stage/base-r7 POST_TAG=r7 bash scripts/seoul/terrain/post-r5.sh > refs/terrain/core/post-r7.log 2>&1
echo R7-END $(date +%H:%M)
