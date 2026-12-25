// Standalone local comparison, no runtime fetch or packaged survey imagery.
import fs from 'node:fs';
import {views,references} from './views.mjs';
const root='refs/street-review/';
const load=k=>JSON.parse(fs.readFileSync(root+k+'.json','utf8'));
const sections=[
 ['naruteo','나루터로4길','서초구','rv-naruteo-060','어린이보호구역의 적색 포장, 난간과 식재대를 따라가 보세요. 104°에는 놀이터가, 273° 상향에는 신반포중앙교회가 보입니다.','naruteo-plan.md'],
 ['seocho','서초대로23길','서초구','rv-seocho-060','진입 차로의 화살표, 차단기 두 기, 오른쪽 수거함과 벽을 비교하세요. 지하 램프는 지상 입구까지만 표현했습니다.','seocho-entry/design.md'],
 ['taebong','태봉로 교차로','서초구','rv-taebong-239','차도에 걸쳤던 구건물이 사라진 자리와 노란 횡단보도, 자전거 횡단부를 비교하세요. 60° 방향에 생태통로가 보입니다.','taebong-results.md'],
 ['eco','태봉로 생태통로','서초구','eco-front','상부 지형과 하부 도로를 구분했습니다. 교량의 단면과 높이는 도로·항공·거리뷰로 추정한 값입니다.','taebong-check.json'],
 ['maple','메이플자이','서초구','maple-sky','준공 대장과 지형도로 확인한 29개 동을 추가했습니다. 113동은 지도별 표기가 달라 동번호 표시를 보류했습니다.','bld-corrections.json'],
 ['lagrande','래미안 라그란데','동대문구','lagrande-sky','39개 동 중 37개 동을 반영했습니다. 203·205동은 도형과 대장 면적 또는 층수가 달라 보류했습니다. 옛 필지 건물 일부는 남아 있습니다.','bld-estates.json'],
 ['foreon','올림픽파크포레온','강동구','foreon-sky','85개 동 중 대장과 외곽을 연결한 45개 동을 보강했습니다. 새로 추가한 동만 항공 화면에 노란색으로 표시합니다.','bld-estates.json'],
 ['hubs','기존 8대 거점','서울','b18','이번 작업으로 인한 예기치 않은 변화를 확인하는 지점입니다. 날씨와 카메라 설정이 같아도 노출, 그림자, 신호등에 차이가 날 수 있습니다.','dist/checks.json'],
 ['travel','이동 경로','서초구','travel/school-7','1m 간격으로 지형을 따라 이동한 201개 지점 중 경로별 시작·중간·끝 화면입니다. 생태통로에서는 지형 보정에 따라 눈높이의 절대 고도가 다릅니다.','dist/travel/summary.json']
];
const labels={b18:'양재역 B18',city:'서울시청',junghwa:'중화역',lotte:'롯데월드타워',gangnam:'강남역',yeouido:'여의도',hannam:'한남대로',gwang:'광화문',
  plan:'상공',eye:'보행 시점',top:'수직',sky:'조감',front:'진입 전',road:'아치 아래'};
const before=load('baseline/qa'),dist=fs.existsSync(root+'dist/checks.json')?'dist':'final';
const stats=load(dist+'/checks'),aerial=load('aerial'),rows=[];
for(const [group,x,z,poses] of views){
  for(const [key] of poses){
    const s=before.shots.find(s=>s.pose[0]===key),ref=references[key]&&{...references[key],pan:+((references[key].pan+360)%360).toFixed(2)};
    const id=labels[key]?'hubs':group.split('-')[0],m=stats.list.find(v=>v.key===key);
    const name=ref?(Math.round(ref.pan)+'°'+(ref.tilt?' 상향':'')):(labels[key]||labels[key.split('-').at(-1)]);
    rows.push({id,key,x,z,name,ref,pose:s.pose,fov:s.rebuild.projection[0],fps:m.fps});
  }
}
for(const [part,name,points] of [['school','차도',[-26,7,40]],['walk','보도',[-4,13,31]],['eco','아치',[69,117,166]]]){
  const a=load(dist+'/travel/'+part);
  for(const [i,p] of points.entries()){
    const s=a.find(t=>t.s===p);
    rows.push({id:'travel',key:'travel/'+part+'-'+p,x:s.x,z:s.z,name:name+' '+['시작','중간','끝'][i],s:p-points[0]});
  }
}
const info={rows,sections,aerial,dist,median:stats.fps.median};
const html=fs.readFileSync(new URL('viewer.html',import.meta.url),'utf8').replace('/*PAYLOAD*/',()=>JSON.stringify(info).replaceAll('<','\\u003c'));
fs.writeFileSync(root+'index.html',html);
console.log('viewer',dist,rows.length,'panoramas',Object.keys(references).length);

const queue=fs.readFileSync(new URL('candidates.html',import.meta.url),'utf8');
const detail={rows:load('candidates').rows,plans:load('candidate-plans')};
fs.writeFileSync(root+'candidates.html',queue.replace('/*CANDIDATES*/',()=>JSON.stringify(detail).replaceAll('<','\\u003c')));
