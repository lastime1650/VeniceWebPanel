#!/bin/sh
# render-core: r180 기준선 뒤 보충 (r187 설치 전에 r180 으로 찍어야 하는 것). 각 단계가 스스로 렌더 잠금에 줄 섬.
cd /c/VeniceWeb
while tasklist //FI "PID eq $1" 2>/dev/null | grep -q node; do sleep 15; done
echo "baseline pid $1 done $(date +%T)"
python -X utf8 - <<'PY'
import json
f='docs/rendering/baselines/poses.json'; d=json.load(open(f,encoding='utf8'))
print('drop hannam-overpass pose', d.pop('leak-hannam-overpass', None) is not None)
json.dump(d, open(f,'w',encoding='utf8'), indent=1, ensure_ascii=False)
PY
node scripts/render/core-baseline.mjs r180-webgl --weather overcast,clear --only leak-hannam-overpass
node scripts/render/core-baseline.mjs r180-rep --weather overcast --only hub-yangjae-eye,hub-city-eye,hub-junghwa-eye,hub-lotte-eye,hub-gangnam-eye,hub-yeouido-eye,hub-hannam-eye,hub-gwanghwamun-eye
node scripts/render/core-vrm-stage.mjs r180; echo "vrm-stage exit $?"
node scripts/render/core-shader-check.mjs r180; echo "shader-check exit $?"
echo "EXTRAS DONE $(date +%T)"
