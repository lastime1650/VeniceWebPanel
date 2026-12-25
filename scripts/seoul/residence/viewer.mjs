// Local review only. Keep the comparison photographs, filenames and contact
// sheets out of public/, dist/ and the runtime model buffers.
import fs from 'node:fs';
import {atomicWrite} from '../../render/atomic-write.mjs';
import assert from 'node:assert/strict';
const root='refs/residence/';
const read=f=>JSON.parse(fs.readFileSync(root+f,'utf8'));
const exists=f=>fs.existsSync(root+f);
const draft=process.argv.includes('--draft');
const data=Object.fromEntries(['baseline','final','dist'].map(t=>[t,new Map(
  (exists(t+'/qa.json')?read(t+'/qa.json').shots:[]).map(s=>[s.pose[0],s])
)]));
if(!draft)for(const t of ['final','dist'])assert.deepEqual(read(t+'/checks.json').errors,[]);
const base=[70,71,72].flatMap(n=>read('baseline/batch-'+n+'.json').plan.sites);
const K=111320*Math.cos(37.5025*Math.PI/180);
const rows=[];
const notes={
  13:'건물 뒤편의 수목과 승차대 일부는 추정입니다. 가로 난간과 자전거길, 전력함 및 보행 경계를 비교하세요.',
  14:'상가 외벽에 맞춘 통과 공간과 유리, 하부 창틀과 간판을 비교하세요. 점포 안쪽은 추정입니다.',
  23:'2010년 자료입니다. 5초소의 외곽은 원본 네 꼭짓점, 차양과 석벽은 세 지점에서 본 방향을 기준으로 했습니다.',
  24:'도서관 유리 입면, 문주, 계단과 보행로를 비교하세요. 횡단보도 옆 화단의 최저 보행 폭은 약 3.21m입니다.',
  28:'2026년 1월 갈현로7가길의 울타리와 반사경, 환기구·화단을 비교하세요. 항공은 공사 중이어서 시설 위치와 폭은 시선과 도로 경계로 추정했습니다. 굽은 연석을 따라 가는 음영선이 남습니다.',
  49:'미성3길 석축과 녹색 철망은 49번과 131번에서 확인했습니다. 경사와 돌 크기는 추정입니다.',
  95:'남쪽 문주·주차장 입구와 횡단보도를 비교하세요. 지하 공간과 저층의 세부 용도는 확인되지 않았습니다.',
  97:'지도 외곽에 맞춰 중앙부를 8.71m 비웠습니다. 대장은 지상 2층이며 도로에서 보이는 하부와 옥상 턱의 높이는 사진에서 추정했습니다.',
  113:'단지 차량 진입로, 보행로의 경계와 소방차 전용 도색을 비교하세요.',
  120:'이문 일대에서 옛 건물 698건을 숨겼습니다. 차로와 주동 외곽, 기단부를 확인하세요.',
  125:'원베일리 상가 전면의 통로와 손잡이, 유리 난간, 보행 동선을 비교하세요.',
  126:'원베일리 버스 승차대와 방풍실, 붉은 자전거길의 이음새를 비교하세요.',
  127:'2010년 촬영 당시의 보행축입니다. 화단과 포장 경계, 241동 보조창과 석재를 확인하세요.',
  128:'2010년 촬영 당시의 5초소와 241·242동 번호가 보이는 구간입니다. 지하 촬영분은 제외했습니다.',
  135:'건영 101동 놀이터, 미끄럼틀과 시소, 경사로를 비교하세요. 주차 25면의 간격은 추정입니다.',
  139:'114동 측면의 두 하부 창과 석재, 경사로 유리 지붕을 비교하세요. 위층의 반복과 창틀 깊이는 추정입니다. 입구 쪽 지붕은 통로 확보를 위해 사진 추정치보다 약 0.8m 짧게 만들었습니다.',
  145:'이문로42길 교차로부터 보이는 204동, 보행 공간, 식재 띠를 비교하세요.',
  149:'이문로34길에서 본 106동 벽과 소형 창 열, 저층 석재를 비교하세요.',
  150:'우성아파트 12동 앞의 주차장 경사, 보도와 저층부 창호를 비교하세요.',
  151:'우성아파트 12동의 주차면과 보행 연결, 긴 발코니 창호를 비교하세요.',
  152:'신동아리버파크 주차장 안의 경사와 옹벽을 확인하세요. 외부 진입로에 기존 급경사가 남습니다.',
  153:'103동의 흰색 돌출부, 창호와 담장 방향을 비교하세요. 차량에 가려진 주차선 간격은 추정입니다.',
  gaepo:'901~912동은 기존 외곽에 대장의 층수와 높이를 반영했습니다. 단지 근접 거리뷰가 없어 외장은 추정입니다.',
  door31:'문턱과 지면 사이, 유리문 손잡이의 위치를 확인하는 보람아파트 근접 시점입니다.'
};
for(const site of base){
  for(const [i,k] of site.poses.entries()){
    const before=data.baseline.get(k),dev=data.final.get(k),dist=data.dist.get(k);
    const ref=site.photos[i],frame=dist??dev??before;
    const [key,x,y,z,X,Y,Z]=frame.pose;
    const lat=37.5025-z/110574,lon=127.115+x/K;
    const pan=(Math.atan2(X-x,z-Z)*180/Math.PI+360)%360;
    const tilt=Math.atan2(Y-y,Math.hypot(X-x,Z-z))*180/Math.PI;
    const fov=frame.rebuild.projection[0],eye=frame.field?.file?frame.field.height:y;
    const view=[pan,Math.max(-89.99,tilt),eye,fov].map(t=>Number(t.toFixed(6))).join(',');
    const href='http://localhost:3847/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at='+lat.toFixed(9)+','+lon.toFixed(9)+'&view='+view;
    if(!draft)assert(dev&&dist,k);
    const photo=ref?'../'+ref.file.slice(5):null;
    if(photo)assert(exists(photo),photo);
    const url=t=>exists(t+'/'+k+'.jpg')?t+'/'+k+'.jpg':null;
    rows.push({key,site:site.id,gu:site.gu,title:site.location,pan:pan.toFixed(1),tilt:tilt.toFixed(1),
      n:ref?.n,date:ref?.date,photo,lat:lat.toFixed(6),lon:lon.toFixed(6),fov,href,pose:[x,eye,z],
      note:notes[ref?.n??site.id]??(ref?'이 방향에서 확인한 창의 폭과 줄 수, 외벽 재료와 저층부를 비교하세요. 가려진 부분은 추정입니다.':
      (k.endsWith('-sky')||k.endsWith('-top'))?'배치와 지붕, 조경을 확인하는 단지 전경입니다.':'기존 주요 거점이 유지되는지 확인하는 시점입니다.'),
      before:url('baseline'),after:url('dist')??url('final'),dev:url('final'),
      field:frame.field?.file?(dist?'dist/':'final/')+frame.field.file:null,
      offset:frame.field?.file?frame.field.delta:null,fps:dist?.fps});
  }
}
const result={draft,rows,gu:[...new Set(rows.map(s=>s.gu))].sort((a,b)=>a.localeCompare(b,'ko'))};
atomicWrite(root+'views-local.js','window.SEOUL_VIEWS='+JSON.stringify(result)+';\n');
console.log(rows.length,'views',result.gu.length,'districts',rows.filter(r=>r.photo).length,'reference photos');
