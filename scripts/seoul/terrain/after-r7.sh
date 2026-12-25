#!/bin/bash
# r7 뒤: 막힌 웅덩이 관문 r2·r6·r7 나란히 (판 표시)
cd /c/VeniceWeb; export DTM_WL=data/seoul/ground/work/water_level_r7.npz; W=data/seoul/ground/work; O=refs/terrain/core
until grep -q R7-END $W/run-r7.log 2>/dev/null; do sleep 60; done
for r in r2 r6 r7; do f=$W/v3-global-$r.f32.npy; [ $r = r6 ] && f=$W/v3-global-r6.f32.npy
  [ -f $f ] || continue
  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/floodpits.py $f $O/floodpits-$r.json --base=data/seoul/ground/stage/base-$r > $O/floodpits-$r.log 2>&1
done; echo AFTER7-END
