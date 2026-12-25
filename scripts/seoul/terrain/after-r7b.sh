#!/bin/bash
# r7b 뒤 공개 조건 3 줄 (오케스트레이터): deckburied 점 0 / hd-roads 다리 면(cls1) 비율 v2 대비 / 금화터널 입구
cd /c/VeniceWeb; W=data/seoul/ground/work; O=refs/terrain/core; D=$W/rebake-dry
until grep -q R7B-END $W/run-r7b.log 2>/dev/null; do sleep 60; done
export DRY_PATH=C:/VeniceWeb/data/seoul/tier4-work/lib
for r in r7b; do G=C:/VeniceWeb/data/seoul/ground/stage/base-$r
  python -I -X utf8 scripts/seoul/terrain/rebake/dryrun.py $G scripts/seoul/infrastructure/civil.py --sub "write(dest/'civil.json'=>write(__import__('pathlib').Path('$D')/'civil-$r.json'" > $D/civil-$r.log 2>&1
  rm -rf $D/hd-out-$r; mkdir -p $D/hd-out-$r; rm -f $D/hd-root/-3_-1/tiles.json
  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/rebake/dryrun.py $G scripts/seoul/hdroads/batch.py --call "batch:_tiles((('$D/hd-root', '-3_-1', '$D/hd-out-$r', None),))" > $D/hd-$r.log 2>&1
done
python -I -X utf8 scripts/seoul/terrain/deckratio.py > $O/deckratio.log 2>&1
echo AFTER7B-END $(date +%H:%M)
