// Offline, local data only. The client model never imports the photos or report.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/city/';
const read=f=>JSON.parse(fs.readFileSync(root+f+'.json','utf8'));
const draft=process.argv.includes('--draft');
const tag=draft?'final':'dist',port=draft?5173:3847;
const {stats,records}=read('audit');
const scenes=read('scenes'), all=[];
const byPose=qs=>new Map(qs.shots.map(v=>[v.pose[0],v]));
const K=111320*Math.cos(37.5025*Math.PI/180);
const live='http://localhost:'+port+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0';
const encode=(x,z)=>live+'&at='+(37.5025-z/110574).toFixed(9)+','+(127.115+x/K).toFixed(9);
function link(s){
  const [,x,y,z,u,v,w]=s.pose;
  const heading=(Math.atan2(u-x,z-w)*180/Math.PI+360)%360;
  const tilt=Math.max(-89.99,Math.atan2(v-y,Math.hypot(u-x,w-z))*180/Math.PI);
  const view=[heading,tilt,y,s.rebuild.projection[0]].map(t=>+t.toFixed(6)).join(',');
  return encode(x,z)+'&view='+view;
}
const notes={
 pentas:'옛 신반포 5층 건물 외곽에 새 단지의 높이가 잘못 적용된 도형 5개를 뺐습니다. 수치지도와 맞는 현재 건물은 유지했습니다.',
 leaders:'새 단지와 겹치던 1979년 우성아파트 원도형과 새 어린이집에 겹친 잔여 동을 구분했습니다.',
 heritage:'1983년 신동아 원도형을 같은 필지의 신축 단지 출처와 대조해 제외했습니다.',
 dhgaepo:'1984년 개포공무원아파트 도형이 현재 단지의 주동에 남아 있었습니다. 새 동과 맞물린 이전 건물만 제외했습니다.',
 daeche:'현재 주동과 중첩되고 기존 지번과 대응하지 않는 옛 주택 외곽을 정리했습니다.',
 central:'공사 중 1층으로 남았던 7개 동을 바로잡았습니다. 103·105·107동은 3.4 m에서 106.38 m로 바뀌었습니다.',
 adel:'신길로 29의 101~113동을 개별 수치지도 외곽에 맞췄습니다. 105동의 저층 상가 기단은 보류했습니다.',
 eastpole:'북측 101~103동의 개별 외곽과 판매시설을 분리했습니다. 남측 104~106동과 어울채에는 수치지도 외곽을 썼습니다. 고층부 후퇴와 상가 연결은 근사 형상입니다.',
 signature:'합쳐져 있던 115~117동을 주동 3개와 저층 상가 3개로 구분했습니다. 상가의 층별 내부와 창 구획은 추정입니다.',
 gaepo101:'하나로 보이던 101·102동을 두 동으로 분리했습니다. 두 외곽을 함께 평행 이동한 위치에는 오차가 남습니다.',
 hangdong:'건물 타일이 없는 서울 경계입니다. 기본 지도에 있는 항동 701~704동의 높이를 51 m에서 50.57 m로 바꾸고 준공연도를 연결했습니다.',
 smart:'망우로 236의 16층 건물입니다. 같은 이름을 쓰는 인근 13층 건물과 구분하고 양옆 건물에 맞춰 외곽을 정리했습니다.',
 gildong:'세대수와 도로명주소가 다른 두 동을 구분했습니다. B동은 A동의 위치, 인접 외곽 및 연속된 도로명 본번을 대조했습니다.',
 grove51:'적벽돌 담장과 철책의 꺾이는 부분을 두 방향에서 대조했습니다. 소나무의 줄기 위치는 유지하고 수형과 관목 띠를 조정했습니다. 담장 높이와 수관 폭은 추정입니다.',
 grove53:'세 방향에서 같은 줄기를 대조했습니다. 기존 추정점과 촬영점의 거리를 유지하고 줄기를 1.63 m 옮겼습니다. 주차 공간은 비웠습니다.',
 door31:'보람아파트의 낮은 층을 따라 유리문, 손잡이, 석재 하부와 열린 복도의 깊이를 비교하세요.',
 p053:'계단실 수직 창대와 난간을 대조했습니다. 복도를 따라 이어지는 벽과 창의 깊이는 추정했습니다.',
 p051:'차량에 가려진 나무 밑과 보행로는 보수적으로 유지했습니다. 개구부 깊이와 노후 단지의 창호를 비교하세요.',
 p095:'문주와 저층 외벽의 줄눈, 창호 유리와 실내 차광의 차이를 비교하세요.',
 p139:'기존 조사로 판독한 외곽과 창호를 유지했습니다. 덩굴과 수관 너머, 경사로 지붕 끝 약 0.8 m는 추정입니다.',
 p023:'기존 사진은 2010년 자료입니다. 현재 수목과 차양은 달라졌을 수 있습니다.',
 p127:'식재대에 남겨 둔 보행 통로와 관목의 밀도를 비교하세요. 2010년의 모습과 현재 수목은 다를 수 있습니다.'
};
function pair(a,b,f1,f2,title,gu,note,group,photo=null,target=null){
  if(draft&&(!a||!b))return;
  assert(a&&b,title);
  const k=a.pose[0];
  assert.deepEqual(b.pose,a.pose);
  const before=f1+'/'+k+'.jpg',after=f2+'/'+k+'.jpg';
  for(const f of [before,after,photo].filter(Boolean))assert(fs.existsSync(root+f),f);
  all.push({id:k,title,gu,note,before,after,group,photo,link:link(b),ratio:b.rebuild.projection[1],
    survey:k.startsWith('rv-p')?'../index.html#'+k+'/split':null,pk:target?.pk});
}
const clean=x=>String(x??'').replace(/\s+/g,'').toLowerCase();
const original=byPose(read('baseline/qa')), revised=byPose(read(tag+'/qa'));
const changed=records.filter(v=>v.after);
for(const [i,s] of scenes.entries()){
  let target;
  let note=notes[s.name],group='건물';
  if(i<14){
    const dist=p=>Math.hypot(s.x-p.after.x,s.z-p.after.z);
    target=[...changed].sort((a,b)=>dist(a)-dist(b))[0];
    assert(dist(target)<8 && s.gu===target.gu && (!target.number || clean(s.site).includes(target.number+'동')));
    note=(target.before?'기존 '+target.before.height+' m에서 '+target.after.height+' m로 정정했습니다. ':
        '개별 외곽과 건축물대장을 대조해 추가했습니다. ')+'지상 '+target.after.floors+'층 · 높이 '+target.after.height+' m';
  }else if(s.name.startsWith('local-door')){
    group='저층부';
    note='현관 옆과 위층의 창틀, 미닫이 겹침부와 물끊기, 외장 줄눈을 비교하세요. 외장은 건축 시기와 벽 폭에 따른 추정입니다.';
  }else if(s.reference)group='조경';
  for(const [k]of s.poses){
    const photo=s.reference?'../../roadview/residence/'+s.reference+'/pan-'+k.split('-').at(-1)+'.jpg':null;
    pair(original.get(k),revised.get(k),'baseline',tag,s.site,s.gu,note,group,photo,target);
  }
}
const featured=['roof-central','roof-adel','roof-eastpole','roof-signature','rv-p053-153-t30','door31-entry','rv-grove51-239','rv-p095-333-t30','roof-boramae','rv-p127-000','local-door01-entry','rv-grove53-239'];
const batch=[70,71,72].flatMap(n=>read('previous/batch-'+n).plan.sites);
const oldFolder=draft?'previous-dev':'previous';
const old=byPose(read(oldFolder+'/qa')),latest=byPose(read('../'+tag+'/qa'));
for(const site of batch){
  for(const [i,k] of site.poses.entries()){
    const p=site.photos[i];
    const group=site.id==='door31'?'저층부':['p127','p023','p016','p120','p139','court139','court135','court150','court152'].includes(site.id)?'조경':p?'거리':'도시';
    pair(old.get(k),latest.get(k),oldFolder,'../'+tag,site.location,site.gu,
      notes[site.id]||(p?'기존 사진 '+p.date+' · 수목과 창호의 형태, 가려진 저층부는 시점에 따라 다를 수 있습니다.':'기존 검수 경로의 고정 시점입니다. 인접 건물과 지면의 이음새를 비교하세요.'),
      group,p?'../../'+p.file.slice(5):null);
  }
}
const weight=id=>{const i=featured.indexOf(id);return i<0?100:i;};
all.sort((a,b)=>weight(a.id)-weight(b.id));
if(!draft){
  for(const k of ['checks','panel'])assert(read('dist/'+k).stats.views===(k==='checks'?42:170));
  assert.equal(new Set(all.map(r=>r.id)).size,212);
  for(const id of featured)assert(all.find(r=>r.id===id),id);
}
const related={};
for(const [id,pattern]of Object.entries({
 'roof-central':/^(신)?반포센트럴자이/,'roof-adel':/아델포레/,'roof-eastpole':/이스트폴|어울채/,
 'roof-signature':/송파시그니처/,'roof-gaepo101':/개포래미안포레스트/,'roof-hangdong':/항동제일풍경채/,
 'roof-pentas':/원펜타스/,'roof-heritage':/헤리티지/,'roof-leaders':/리더스원/,'roof-daeche':/대치르엘/,'roof-dhgaepo':/디에이치자이개포/,'roof-gildong':/길동생활/,'roof-smart':/^스마트트라움$/
})){
  const scene=all.find(q=>q.id===id);
  if(scene)for(const r of changed)if(r.gu===scene.gu&&pattern.test(clean(r.site))&&
    (id!=='roof-smart'||r.address.includes('망우로 236')))related[r.pk]=id;
}
for(const s of all)if(s.pk)related[s.pk]=s.id;
for(const row of records){
  row.scene=related[row.pk];
  if(row.after)row.at=encode(row.after.x,row.after.z);
}
const model={views:all,stats,records,draft};
const template=fs.readFileSync('scripts/seoul/residence/city.html','utf8');
const html=template.replace('__TAG__',tag).replace('__CITY_DATA__',()=>JSON.stringify(model).replaceAll('<','\\u003c'));
await atomicWrite(root+(draft?'preview':'index')+'.html',html);
await atomicWrite(root+'views-'+tag+'.json',JSON.stringify(all,null,2)+'\n');
console.log(stats.total,all.length,'views',all.filter(q=>q.photo).length,'references',all[0]?.link);
