#!/bin/bash
# r3: r2 감사(새 지표) → 전역 블록(새 설정) → 한 장 → base-latest — 모두 batch 레인
cd /c/VeniceWeb
bash scripts/seoul/terrain/run-v3.sh > data/seoul/ground/work/run-v3.log 2>&1
RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/audit.py data/seoul/ground/stage/base-latest refs/terrain/core/audit-v3r5.json > refs/terrain/core/audit-v3r5.log 2>&1
echo R5-END
