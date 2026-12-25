#!/usr/bin/env bash
# Pipeline v2 step [4]: ONE default-lock job per review round (max 2 per building).
#   bash scripts/seoul/bld/review.sh <area> <id>
# Needs a QA-passed build in refs/roadview/<area>/bld/<id>/out (step [3], Blender lane, exit 0).
# In one lock: install → rv-drive (all walk routes, one page load) → rv-compare (1–2 nearest points) → overlap → sheet.
set -e
A=$1; ID=$2; cd /c/VeniceWeb
R=refs/roadview/$A/bld/$ID; W=$R/work
python -X utf8 -c "import json,sys; q=json.load(open('$R/out/$ID.qa.json',encoding='utf8')); sys.exit(0 if q['ok'] else 3)" || { echo "QA not passed — fix in the Blender lane first"; exit 3; }
PTS="$PTS_EXTRA $(python -X utf8 scripts/seoul/bld/review_prep.py routes $A $ID | sed -n 's/.*POINTS //p')"
echo "routes ready, compare points: $PTS"
cat > $W/.review-job.sh <<EOF
set -e
cd /c/VeniceWeb
python -X utf8 scripts/seoul/bld/install.py $A $ID
rm -rf $W/walk
node scripts/seoul/rv-drive.mjs $W/walk.json $W/walk > $W/walk.log 2>&1
for p in $PTS; do node scripts/seoul/rv-compare.mjs $A \$p > $W/compare-\$p.log 2>&1; cp refs/roadview/$A/compare/p\$p.jpg $W/compare-p\$p.jpg; done
python -X utf8 scripts/seoul/bld/rapid_overlap.py $A > $W/overlap.txt
EOF
T0=$(date +%s)
node scripts/render/render-lock.mjs run -- bash $W/.review-job.sh
echo "REVIEW_LOCK_S $(( $(date +%s) - T0 ))"
python -X utf8 scripts/seoul/bld/review_prep.py sheet $A $ID
