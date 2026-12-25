#!/bin/bash
# r7c (2026-12-15): r7b + 다리(비트 2·4, 터널 빼고) 노면 위로 못 감 (깊이 무관, 겹친 층 빼고) — 52 블록 두 갈래 (batch / batch2)
cd /c/VeniceWeb; W=data/seoul/ground/work; O=refs/terrain/core; D=$W/rebake-dry
export DTM_WL=$W/water_level_r7.npz DTM_DECKFREE=1
M=$(md5sum $DTM_WL | cut -c1-32); echo "water md5 $M"; [ "$M" = "5fbb647ab8599967b4f807b0b25910d2" ] || exit 2
mkdir -p $W/v3blocks-r7bonly; for k in $(python -I -c "import json;print(' '.join(json.load(open('$O/r7c-blocks.json'))))"); do [ -f $W/v3blocks/$k.npz ] && mv $W/v3blocks/$k.npz $W/v3blocks-r7bonly/; done
echo "moved $(ls $W/v3blocks-r7bonly | wc -l)"
( sleep 30; for k in 1 2 3 4; do RENDER_LANE=batch2 node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/blocks2.py $W/run-v3-r7c.log >> $W/run-blocks2-r7c.log 2>&1; tail -3 $W/run-blocks2-r7c.log | grep -q "first process is near\|BLOCKS2-END 0" && break; done ) &
bash scripts/seoul/terrain/run-v3.sh > $W/run-v3-r7c.log 2>&1 || { echo "run-v3 r7c failed"; exit 1; }
wait
cp $W/v3-global.f32.npy $W/v3-global-r7c.f32.npy; rm -rf data/seoul/ground/stage/base-r7c; cp -r data/seoul/ground/stage/base-exp data/seoul/ground/stage/base-r7c
B=data/seoul/ground/stage/base-r7c
L() { RENDER_LANE=batch node scripts/render/render-lock.mjs run -- "$@"; }
L python -I -X utf8 scripts/seoul/terrain/audit.py $B $O/audit-v3r7c.json > $O/audit-v3r7c.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7c.f32.npy $O/abovemesh-r7c.json --base=$B > $O/abovemesh-r7c.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/abovemesh.py $W/v3-global-r7c.f32.npy $O/abovemesh-r7c-plate80.json --base=$B --plate80 > $O/abovemesh-r7c-plate80.log 2>&1
L python -I -X utf8 scripts/seoul/terrain/floodpits.py $W/v3-global-r7c.f32.npy $O/floodpits-r7c.json --base=$B > $O/floodpits-r7c.log 2>&1
python -I -X utf8 scripts/seoul/terrain/deckburied.py $W/v3-global-r7c.f32.npy $O/deckburied-r7c.json --base=$B
python -I -X utf8 scripts/seoul/terrain/bumpseoul.py $O/audit-v3r2b.lists.json $O/audit-v3r7.lists.json $O/audit-v3r7b.lists.json $O/audit-v3r7c.lists.json > $O/bumpseoul.json
export DRY_PATH=C:/VeniceWeb/data/seoul/tier4-work/lib; G=C:/VeniceWeb/$B
python -I -X utf8 scripts/seoul/terrain/rebake/dryrun.py $G scripts/seoul/infrastructure/civil.py --sub "write(dest/'civil.json'=>write(__import__('pathlib').Path('$D')/'civil-r7c.json'" > $D/civil-r7c.log 2>&1
rm -rf $D/hd-out-r7c; mkdir -p $D/hd-out-r7c; rm -f $D/hd-root/-3_-1/tiles.json
python -I -X utf8 scripts/seoul/terrain/rebake/dryrun.py $G scripts/seoul/hdroads/batch.py --call "batch:_tiles((('$D/hd-root', '-3_-1', '$D/hd-out-r7c', None),))" > $D/hd-r7c.log 2>&1
python -I -X utf8 scripts/seoul/terrain/deckratio.py > $O/deckratio.log 2>&1
POST_B=$B POST_TAG=r7c bash scripts/seoul/terrain/post-r5.sh > $O/post-r7c.log 2>&1
echo R7C-END $(date +%H:%M)
