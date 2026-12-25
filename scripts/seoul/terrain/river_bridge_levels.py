# Tier 2 다리 물 높이 (public/seoul-landmarks/bridges.json 의 river.level) 를 관리 수위로 (terrain-river, 2026-12-14 오케스트레이터 승인)
#  옛 값은 river.mjs 가 강바닥(수위 − 4)을 낮춘 땅의 35 % 값을 수면으로 읽어 4 m 낮았다. river.runs 와 나머지는 그대로.
#  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_bridge_levels.py
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import ROOT, RWORK, DATUM, log
from river_corridor import han_level
sys.path.insert(0, os.path.join(ROOT, 'scripts/render'))
from atomic_write import atomic_write_text
src = os.path.join(ROOT, 'public/seoul-landmarks/bridges.json')
specs = json.load(open(src, encoding='utf8'))
lv = {b['key']: round(float(han_level(b['x'])), 2) for b in specs}
json.dump(dict(src='terrain-river 관리 수위 (HRFCO 2026-12-12 관측소 값, 잠실수중보 아래 선형 2.96–3.22, 위 6.52) − datum 29.24', levels=lv),
          open(os.path.join(RWORK, 'bridge-levels.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for b in specs:
    old = b['river']['level']; b['river']['level'] = lv[b['key']]; log(b['key'], old, '→', lv[b['key']], f"(EL {lv[b['key']] + DATUM:.2f})")
atomic_write_text(src, json.dumps(specs, ensure_ascii=False, separators=(',', ':')))     # river.mjs 의 JSON.stringify 와 같은 꼴
log('bridges.json river.level updated', len(specs))
