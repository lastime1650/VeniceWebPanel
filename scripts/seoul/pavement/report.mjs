import fs from 'node:fs';
const r='refs/pavement/';
const read=p=>JSON.parse(fs.readFileSync(r+p+'.json'));
const sites=read('sites');
const gu=['송파구','송파구','서초구','강남구','동대문구','중구','용산구','강동구','영등포구','서초구'];
sites.forEach((s,i)=>s.gu=gu[i]);
const observations={
  right:'우회전 표시의 진행축을 같은 높이의 차로와 맞추고, 몸통에서 오른쪽으로 휘어지는 목과 촉을 연결했습니다.',
  left:'좌회전 세 차로의 화살표 꼬리 폭과 꺾이는 방향, 실선의 연속성을 확인할 수 있습니다.',
  paired:'서로 다른 두 횡단 방향을 유지하면서 이중 도색을 정리했습니다. 자전거 횡단도와 교통섬의 경계도 함께 보입니다.',
  fork:'직진과 우회전은 한 몸통에서 분기합니다. 과속방지턱은 실측 외곽에서 사선이 이어집니다.',
  junction:'여러 측량 자료에 중복된 흰 줄을 한 겹으로 정리했습니다.',
  merge:'서울시 자료와 정밀도로지도의 중복 구간을 대조한 위치입니다.',
  boundary:'서쪽 1km 타일 경계의 횡단보도입니다. 경계 양쪽의 줄을 제자리에 연결했습니다.',
  east:'남북 타일 경계를 지나는 횡단보도 줄의 누락을 점검한 위치입니다.',
  west:'동서 타일의 경계에 걸친 횡단보도와 차선 접속부입니다.',
  conflict:'기록 시점이 다른 화살표가 같은 자리를 차지한 구간입니다. 방향을 새로 합성하지 않고 원본을 대조했습니다.'
};
const audit=read('exceptions');
const pending=[
  ...audit.heading.map(([id,kind,x,z,lane])=>['방향 미확정',id,kind,x,z,lane||'연결 차로 없음']),
  ...audit.contacts.filter(v=>v.mode==='unresolved').map(v=>['기호와 선 접촉',v.line,v.kind,v.x,v.z,v.glyph]),
  ...audit.center.map(v=>['차로 중앙 후보',v.line,v.kind,v.x,v.z,v.lane])
];
const doc={sites,check:read('check'),summary:read('checks').summary,observations,pending};
const template=fs.readFileSync('scripts/seoul/pavement/report.html','utf8');
fs.writeFileSync(r+'index.html',template.replace('__DATA__',()=>JSON.stringify(doc).replaceAll('<','\\u003c')));
