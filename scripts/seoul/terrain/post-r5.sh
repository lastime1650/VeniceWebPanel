#!/bin/bash
# r5 뒤 자료 검사 묶음 (렌더 없음) + 미리보기 공개
cd /c/VeniceWeb; export POST_B POST_TAG; B=${POST_B:-data/seoul/ground/stage/base-exp}; O=refs/terrain/core; T=${POST_TAG:-r6}
RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/dtm2.py publish $B public/seoul-ground-core-exp 2>&1 | grep published
python -I -X utf8 scripts/seoul/terrain/kerbcheck.py $B $O/kerb-$T.json
python -I -X utf8 scripts/seoul/terrain/abovecls.py $B $O/above-cls-$T.json
python -I -X utf8 scripts/seoul/terrain/deepcls.py $B $O/deep-$T.json | head -1
python -I -X utf8 scripts/seoul/terrain/deepsheet.py $O/deep-$T.json $B $O/deep-covered-$T.png covered
python -I -X utf8 scripts/seoul/terrain/deepsheet.py $O/deep-$T.json $B $O/deep-open-$T.png open,mixed
python -I -X utf8 scripts/seoul/terrain/wallcheck.py $B $O/walls-$T.json
python -I -X utf8 scripts/seoul/terrain/panocheck.py $B $O/pano-$T.json | grep yangjae
python -I -X utf8 - <<'PY'
import numpy as np, sys, os
T=os.environ.get('POST_TAG','r6'); B=os.environ.get('POST_B','data/seoul/ground/stage/base-exp')
sys.path.insert(0,'scripts/seoul/terrain'); from hillshade import grid
for nm,(x0,z0,x1,z1) in {'ydp1':(-19000,-2000,-18000,-1000),'yangjae':(-8000,1500,-6500,3000),'haebang':(-12500,-5500,-11000,-4000),'bukhan':(-12500,-18000,-11000,-16500),'riverN':(-14500,-3500,-13000,-2000),'west':(-26000,-4000,-24500,-2500)}.items():
    h=grid(B,x0,z0,x1,z1,1); np.savez(f'data/seoul/ground/work/v3test/{T}-{nm}.npz',h=h,x0=x0,z0=z0,step=5.0)
PY
for w in ydp1 yangjae haebang bukhan riverN west; do
  python -I -X utf8 scripts/seoul/terrain/lowsun.py $O/diag/lowsun-$w.png $T=data/seoul/ground/work/v3test/$T-$w.npz v2=public/seoul-ground > /dev/null
  python -I -X utf8 scripts/seoul/terrain/wincheck.py data/seoul/ground/work/v3test/$T-$w.npz
done
python -I -X utf8 scripts/seoul/terrain/sheets.py public/seoul-ground $B $O/sheets 3 > /dev/null
python -I -X utf8 scripts/seoul/terrain/profiles.py $B $O/profiles-$T.json
[ -f $O/audit-v3$T.lists.json ] && python -I -X utf8 scripts/seoul/terrain/facbumps.py $O/audit-v3$T.lists.json $O/facbumps-$T.json
echo POST-END
