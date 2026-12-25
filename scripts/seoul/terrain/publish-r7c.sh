#!/bin/bash
# r7c 최종 공개 + 의존 층 다시 굽기 (2026-12-15 오케스트레이터 승인). 입력 = 병합 공개 땅 public/seoul-ground.
cd /c/VeniceWeb; S=data/seoul/ground/stage; O=refs/terrain/core; T=$(date +%Y%m%d-%H%M)
echo "wait river-latest on c5ea9b8a61d5 $(date +%H:%M)"
until python -I -X utf8 -c "import json,sys;d=json.load(open('$S/river-latest/index.json',encoding='utf8'));sys.exit(0 if d.get('inputBaseHash')=='c5ea9b8a61d5' else 1)" 2>/dev/null; do sleep 60; done
echo "river-latest ready $(date +%H:%M)"; sleep 120   # river 가 쓰기를 마칠 여유
rm -rf $S/final-new; python -I -X utf8 scripts/seoul/terrain/dtm2.py merge $S/base-latest $S/river-latest $S/final-new || { echo MERGE FAILED; exit 1; }
mkdir -p backup/terrain-core-$T-public-ground; cp -p public/seoul-ground/index.json backup/terrain-core-$T-public-ground/
RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm2.py publish $S/final-new public/seoul-ground 2>&1 | grep published
python -I -X utf8 -c "import json;d=json.load(open('public/seoul-ground/index.json',encoding='utf8'));print('PUBLISHED baseHash',d.get('baseHash'),'river',d.get('river',{}).get('inputBaseHash'),'tiles',len(d['tiles']),d.get('builtAt'))"
# ── 의존 층 ──
# 2) civil (빠름) → infrastructure publish
export PYTHONUTF8=1
( cd /c/VeniceWeb && PYTHONPATH=C:/VeniceWeb/data/seoul/tier4-work/lib python scripts/seoul/infrastructure/civil.py ) > $O/rebake-civil.log 2>&1 && \
RENDER_LANE=public PYTHONPATH=C:/VeniceWeb/data/seoul/tier4-work/lib node scripts/render/render-lock.mjs run -- python scripts/seoul/infrastructure/publish.py >> $O/rebake-civil.log 2>&1; echo "civil $(tail -1 $O/rebake-civil.log | cut -c1-120)"
# 1) hd-roads (batch) ∥ 3) 구조물 (batch2, 빈 RAM > 4 GB)
HW=data/seoul/hdroads-work; mkdir -p backup/terrain-core-$T-hdtiles; for d in $HW/blocks-seoul/*/; do [ -f $d/tiles.json ] && cp -p $d/tiles.json backup/terrain-core-$T-hdtiles/$(basename $d).tiles.json && rm -f $d/tiles.json; done
( for n in $(seq 1 40); do RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/batch.py resume $HW/blocks-seoul $HW/out-r7c --jobs 3 >> $O/rebake-hd.log 2>&1; rc=$?; [ $rc -eq 0 ] && break; [ $rc -ne 3 ] && { echo "hd rc $rc" >> $O/rebake-hd.log; break; }; sleep 120; done
  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/publish.py $HW/out-r7c >> $O/rebake-hd.log 2>&1; echo HD-END >> $O/rebake-hd.log ) &
( until [ "$(powershell -c '[math]::Floor((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)')" -gt 4 ]; do sleep 60; done
  SW=data/seoul/structures-work/seoul-r7c
  for n in $(seq 1 40); do RENDER_LANE=batch2 node scripts/render/render-lock.mjs run -- python -I scripts/seoul/structures/batch.py $SW all >> $O/rebake-struct.log 2>&1; [ -f $SW/index.json ] && break; sleep 120; done
  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/seoul/structures/publish.py $SW >> $O/rebake-struct.log 2>&1; echo STRUCT-END >> $O/rebake-struct.log ) &
wait
echo "hd $(grep -c '^tiles ' $O/rebake-hd.log) blocks; $(grep -a 'published\|index' $O/rebake-hd.log | tail -1 | cut -c1-150)"; echo "struct $(tail -3 $O/rebake-struct.log | head -2 | cut -c1-150)"
# 4) railCells (hd·infra 뒤)
R=src/character/world/seoul/railCells.ts; mkdir -p backup/terrain-core-$T-railcells; cp -p $R backup/terrain-core-$T-railcells/; M0=$(stat -c %Y $R)
( PYTHONPATH=C:/VeniceWeb/data/seoul/tier4-work/lib python scripts/seoul/city-review/network-rail.py ) > $O/rebake-rail.log 2>&1; echo "rail $(tail -1 $O/rebake-rail.log | cut -c1-150) (mtime before $M0)"
echo PUBLISH-R7C-END $(date +%H:%M)
