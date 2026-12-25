# 빌드 전 미리보기 폴더 지우기 (오케스트레이터 2026-12-14 규칙) — public 레인에서 실행
import shutil, os
for d in ('seoul-ground-core', 'seoul-ground-core-exp', 'seoul-ground-river', 'seoul-landscape-river'):
    p = 'public/' + d
    if os.path.isdir(p): shutil.rmtree(p); print('removed', p)
