#!/bin/bash
# 서울 땅 v3 전역 굽기 (재개 가능): batch 레인에서 블록 풀이 → 한 장 격자 → base 타일 (data/seoul/ground/stage/base-latest)
# bash scripts/seoul/terrain/run-v3.sh > data/seoul/ground/work/run-v3.log 2>&1
cd /c/VeniceWeb
while true; do
  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm2.py blocks - 1.2
  rc=$?; echo "blocks exit $rc $(date +%H:%M)"
  [ $rc -eq 0 ] && break
  [ $rc -ne 3 ] && { echo "blocks failed"; exit 1; }
  sleep 120
done
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm2.py assemble || exit 1
rm -rf data/seoul/ground/stage/base-new && python -I -X utf8 scripts/seoul/terrain/dtm2.py tiles data/seoul/ground/stage/base-new || exit 1
# (2026-12-14 오케스트레이터) 새 판은 실험판 base-exp 로만 — base-latest(계약 기준)는 감사 통과 뒤 손으로 올림
rm -rf data/seoul/ground/stage/base-exp; mv data/seoul/ground/stage/base-new data/seoul/ground/stage/base-exp && echo "base-exp ready $(date +%H:%M)"
