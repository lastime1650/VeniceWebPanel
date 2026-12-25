"""Publish a single immutable snapshot via the project's public render lane."""
from spatial import *
import sys
sys.path.insert(0,'scripts/render')
from atomic_write import atomic_write_text
data=read(dest/'stations.json')
for row in data['exits']:
    for k in ('node','sourceWidth','source'):row.pop(k)
for name in ['civil','furniture']:
    if (dest/(name+'.json')).exists():data.update(read(dest/(name+'.json')))
data['sources']=['서울교통공사 OA-22449, OA-22486, OA-22443','서울시 지하철역 연계 지하도 공간정보','국토지리정보원 수치지형도 및 정밀도로지도','© OpenStreetMap contributors (ODbL)']
target=Path('public/seoul-infrastructure/index.json')
target.parent.mkdir(exist_ok=True)
atomic_write_text(target,json.dumps(data,ensure_ascii=False,separators=(',',':')))
print(target,target.stat().st_size)
