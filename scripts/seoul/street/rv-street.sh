#!/bin/bash
# rv-compare with street=data at the given points, without disturbing the orchestrator's sheets:
# back up compare/p<n>.jpg and each pano's _map-*.jpg, run, move the new ones to refs/street/yangjae/compare, restore.
set -u
cd /c/VeniceWeb
PTS="$*"; D=refs/roadview/yangjae; OUT=refs/street/yangjae/compare; BK=data/seoul/street-work/rv-backup
mkdir -p $OUT $BK
IDS=$(python -I -c "
import json,sys
cap=json.load(open('$D/captures.json',encoding='utf-8')); want={int(p) for p in sys.argv[1:]}
print(' '.join(r['id'] for r in cap.values() if want & set(r.get('points') or [])))" $PTS)
for p in $PTS; do [ -f $D/compare/p$p.jpg ] && cp -p $D/compare/p$p.jpg $BK/; done
for id in $IDS; do mkdir -p $BK/$id; cp -p $D/$id/_map-*.jpg $BK/$id/ 2>/dev/null; done
LAB_QUERY=street=data node scripts/seoul/rv-compare.mjs yangjae $PTS
for p in $PTS; do [ -f $D/compare/p$p.jpg ] && mv $D/compare/p$p.jpg $OUT/p$p-street.jpg; [ -f $BK/p$p.jpg ] && cp -p $BK/p$p.jpg $D/compare/; done
for id in $IDS; do cp -p $BK/$id/_map-*.jpg $D/$id/ 2>/dev/null; done
echo rv-street done
