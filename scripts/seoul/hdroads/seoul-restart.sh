#!/usr/bin/env bash
# 서울 일괄 처음부터 (생성기 규칙이 바뀐 뒤): lines → chain → 타일 이어 가기 루프. 모두 batch 줄, 진행은 로그에만
cd C:/VeniceWeb
W=data/seoul/hdroads-work
LOG=$W/seoul-loop.log
echo "=== restart $(date '+%m-%d %H:%M') lines+chain" >> $LOG
rm -f $W/blocks-seoul/*/tiles.json; rm -rf $W/out-seoul
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/batch.py lines $W/blocks-seoul --jobs 1 >> $LOG 2>&1 || { echo "lines FAILED" >> $LOG; exit 1; }
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/batch.py chain $W/blocks-seoul >> $LOG 2>&1 || { echo "chain FAILED" >> $LOG; exit 1; }
exec bash scripts/seoul/hdroads/resume-loop.sh
