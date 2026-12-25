// Cross-tabulate registered changes and neighbourhood geometry independently.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/city/';
const read=id=>JSON.parse(fs.readFileSync(root+id+'.json','utf8'));
const [tag='dist']=process.argv.slice(2);
assert(['final','dist'].includes(tag));
const {stats,records}=read('audit');
const shots=new Map([tag,'../'+tag].flatMap(f=>read(f+'/qa').shots.map(q=>[q.pose[0],q])));
const views=['checks','panel'].flatMap(k=>read(tag+'/'+k).rows);
assert.equal(views.length,212);assert.equal(shots.size,views.length);
const details={};
const groups={
  apartment:r=>r.geometry.apartmentFrames||r.geometry.sashTracks,
  house:r=>r.geometry.domesticSashes,
  door:r=>r.geometry.portalHardware,
  gallery:r=>r.geometry.openWalks,
  planting:r=>Object.keys(shots.get(r.id).residence.names).some(k=>/^estate-(shrub-(leaves|branches)|tree-(ties|support))|^court-bed-sedge/.test(k))
};
const sites={};
for(const s of [70,71,72].flatMap(i=>read('../baseline/batch-'+i).plan.sites))
  for(const id of s.poses)sites[id]=s.location||s.id;
const count=k=>records.filter(q=>q.action==='updated'&&q.before[k]!==q.after[k]);
const heights=count('height'),floors=count('floors');
assert.equal(heights.length,stats.heightsChanged);assert.equal(floors.length,stats.floorsChanged);
const lines=[
  '# 서울 25개 구 주거지 대조표','',
  '[전후 비교](../index.html) · [판정 기록](../audit.json) · [모델 검사](verification.json)','',
  '건축물대장 1,005건을 자치구와 판정별로 구분했다. 높이와 층수는 기존 정정에 포함되며 같은 동에서 둘 다 바뀔 수 있다. 창호·식재 적용 범위는 아래 표에 따로 표시했다.','',
  '|자치구|대장|기존 정정|높이 변경|층수 변경|추가·분리|유지|보류|',
  '|---|---:|---:|---:|---:|---:|---:|---:|'
];
const sample=[];
for(const [gu,q] of Object.entries(stats.districts)){
  const n=arr=>arr.filter(a=>a.gu===gu).length;
  const current=views.filter(s=>s.gu===gu);
  assert(current.length&&current.some(s=>sites[s.id]));
  const result={...q,height:n(heights),floors:n(floors),views:current.length};
  const cols=Object.entries(groups).map(([k,pred])=>{
    result[k]=current.filter(pred).map(s=>s.id);
    const a=result[k];
    return a.length?'['+a.length+'](../index.html#'+a[0]+')':'0';
  });
  const id=current.find(r=>r.id.startsWith('rv-p')&&sites[r.id])?.id||current.find(s=>sites[s.id]).id;
  details[gu]=result;
  lines.push('|'+[gu,q.size,q.updated||0,result.height,result.floors,q.added||0,q.present||0,q.held||0].join('|')+'|');
  sample.push('|'+[gu,current.length,...cols,'['+sites[id]+'](../index.html#'+id+')'].join('|')+'|');
}
assert.equal(Object.keys(details).length,25);
const sum=stats.total;
const districts=Object.fromEntries(Object.keys(groups).map(k=>[k,Object.values(details).filter(a=>a[k].length).length]));
const matched=views.filter(q=>details[q.gu]).length;
lines.push('|**합계**|'+[sum.size,sum.updated,heights.length,floors.length,sum.added,sum.present,sum.held].join('|')+'|','',
  '## 시점별 모델 확인','',
  '총 212개 시점 중 구 이름이 기록된 '+matched+'개가 대상이다. 숫자를 누르면 해당 부재가 주변 청크에 들어온 첫 시점으로 이동한다. 촬영 지점의 구에 따라 분류했다. 시야 밖이나 경계를 넘은 건물이 포함될 수 있다. 시점 수와 실제 부재 수, 현장 일치율은 서로 다르다. 0은 해당 카메라 표본에서 감지되지 않은 경우다.','',
  '|자치구|시점|아파트 창틀·레일|주택 창호|현관 부속|개방 복도|식재|보관 사진과 대조한 곳|',
  '|---|---:|---:|---:|---:|---:|---:|---|',...sample,'',
  '식재는 저목 가지·잎, 교목 지주·결속재 또는 화단 사초의 메시 이름으로 확인했다. 일반 수관이나 지표만 있는 곳은 세지 않았다. [조경 보완 근거](../grove-review.md)와 [정정 및 보류 사유](../review.md)를 함께 참조한다.','');
await atomicWrite(root+tag+'/districts.md',lines.join('\n'));
await atomicWrite(root+tag+'/districts.json',JSON.stringify({matched,districts,details},null,2)+'\n');
console.log({matched,districts});
