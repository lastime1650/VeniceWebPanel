#!/usr/bin/env bash
# 서울 일괄 이어 가기 루프 (메인 지시 2026-12-12): batch 줄에서 batch.py resume 을 반복.
#  종료 코드 3 (블록 경계에서 RAM 부족) → 5 분 쉬고 다시. 0 → 끝. 그 밖 → 멈춤. 진행은 로그에만.
cd C:/VeniceWeb
W=data/seoul/hdroads-work
LOG=$W/seoul-loop.log
for n in $(seq 1 300); do
  echo "=== try $n $(date '+%m-%d %H:%M')" >> $LOG
  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I scripts/seoul/hdroads/batch.py resume $W/blocks-seoul $W/out-seoul >> $LOG 2>&1
  rc=$?
  echo "=== exit $rc, blocks done $(ls $W/blocks-seoul/*/tiles.json 2>/dev/null | wc -l)" >> $LOG
  if [ $rc -eq 0 ]; then echo DONE; exit 0; fi
  if [ $rc -ne 3 ]; then echo "FAILED rc=$rc"; exit $rc; fi
  sleep 300
done
echo "GAVE UP after 300 tries"; exit 4
