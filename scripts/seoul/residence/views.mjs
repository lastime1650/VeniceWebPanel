// Survey captures use measured latitude, longitude, heading and camera tilt.
// Do not silently substitute the nearby planning coordinates for camera positions.
import fs from 'node:fs';
import {views as previous} from '../street-review/views.mjs';
const base='refs/roadview/residence/';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const available=f=>fs.existsSync(f);
const K=111320*Math.cos(37.5025*Math.PI/180);
export const views=[],references={},names={},groups={};
export const plans=new Map();
for(const file of ['plan','plan-b','plan-c','plan-d','plan-e','plan-f','plan-gu','plan-gu-b','plan-retry','plan-court','plan-extra','plan-supplement','plan-cross','plan-park','plan-recheck','plan-imun-east','plan-interior','plan-stores','plan-gu-c','plan-corner-homes','plan-corner-more','plan-sangrok']){
  const f=base+file+'.json';
  if(available(f))for(const p of read(f).points)plans.set(p.n,p);
}
const selected={
  1:'104 149 194 239 284 213-t30',2:'104 194 239',3:'194 213-t30',4:'239 273-t30',5:'284 273-t30',
  6:'060 104 284 093-t30',7:'239 284 273-t30',8:'239 284 329',9:'060 093-t30',
  12:'284 329 333-t30',13:'239 213-t30 273-t30',14:'000 329 333-t30',
  16:'149 239 284 329 333-t30',17:'149 153-t30',18:'329 000',19:'060 093-t30',
  20:'000 104 149 194 284 329 273-t30 333-t30',23:'060 194 284 329',24:'060 104 149 239 284 093-t30',
  25:'104 149 194 239 284 329 213-t30',26:'104 149 194 239 153-t30 213-t30',28:'239 284 329 213-t30 273-t30',
  39:'060 104 194 093-t30',40:'284 329 000 333-t30',41:'194 239 284 329 273-t30 333-t30',
  95:'284 329 000 060 014-t30 333-t30',96:'149 194 239 153-t30 213-t30',97:'329 000 060 014-t30 333-t30',98:'273-t30',
  27:'284 273-t30',29:'149 194 153-t30',30:'104 194 093-t30',31:'104 093-t30',
  32:'060 284',33:'104 093-t30',34:'104 093-t30',35:'284 273-t30',
  36:'284 329',37:'000 329 333-t30',
  42:'000 104 149 194 014-t30 093-t30',43:'239 284 273-t30',44:'000 329 333-t30',
  45:'284 329 000 333-t30',48:'060 104 149 093-t30',52:'104 149 093-t30',53:'104 149 194 153-t30',
  70:'239 284 273-t30',73:'239 284 273-t30',76:'060 104 093-t30',79:'149 194 153-t30',
  82:'149 194 239 153-t30 213-t30',88:'000 194 284 273-t30',89:'239 284 273-t30',
  90:'239 284 273-t30',92:'239 284 329 273-t30 333-t30',94:'194 239 213-t30',
  100:'000 329',101:'000 329',102:'104 149 284 093-t30 153-t30',
  103:'284 329',104:'104 149 284 093-t30 153-t30',
  105:'060 104 149 239 284',106:'060 104 149 239 284',
  107:'104 149 239 284',108:'060 104 149 239 284 329 273-t30',
  109:'000 060 104 239 093-t30',110:'060 104 239 284',111:'104 239',112:'104 284',
  113:'194 239 284',114:'284 329',115:'239 284 329',116:'000 239 284 329',
  99:'194 239 284 273-t30',
  117:'000 060 104 149 194 239 329',118:'060 104 149 239 284 329',119:'000 060 104 194 239 284',
  120:'060 104 149 239 284 093-t30 153-t30',121:'060 104 149 194 239 284 093-t30 273-t30',122:'060 104 194 239 284 329 273-t30 333-t30',
  123:'194 239 284 273-t30',124:'194 239 284 329',125:'284 329 000 333-t30',126:'284 329 000 060',
  127:'000 060 104 149 194 239 284',128:'000 104 194 239 284 213-t30',130:'000 060 104 149 239 284',
  131:'149 194 213-t30',132:'000 329 014-t30',133:'060 104 093-t30',134:'194 239 213-t30',
  136:'149 194 213-t30',137:'060 104 093-t30',138:'284 329 333-t30',
  145:'149 194 239 213-t30',146:'194 239 284 213-t30',147:'239 284 329 273-t30',148:'239 284 273-t30',
  149:'060 104 149 093-t30',151:'239 284 329 014-t30',
  140:'060 104 149 284 093-t30',141:'060 104 149 284 093-t30',
  142:'149 194 239 284 213-t30',143:'104 149 194 239 284 213-t30',144:'104 149 194 239',
};
const keys=['b18','city','junghwa','lotte','gangnam','yeouido','hannam','gwang'];
const hubTitles=['양재역 B18','서울시청','중화역','롯데월드타워','강남역','여의도','한남대로','광화문'];
const compact=a=>a%360;
function nearest(list,f,t){
  return list.filter(q=>Math.abs(q.tilt-t)<5).sort((a,b)=>Math.abs(compact(a.pan-f+540)-180)-Math.abs(compact(b.pan-f+540)-180))[0];
}
const observations=Object.values(read(base+'captures.json'));
export const captures=new Map();
for(const row of observations)for (const n of row.points) captures.set(n,row);
export const excluded=new Map([[15,'원페를라 준공 전 가설물과 공사 외관'],[22,'실내 체육 시설 촬영점'],[129,'지상 도로 위가 아닌 지하 주차장 회차부']]);
const used=new Set();
const pad=n=>String(n).padStart(3,'0');
for(const [n,p] of [...plans.entries()].sort((a,b)=>a[0]-b[0])){
  const m=captures.get(n);
  if(!m||excluded.has(n)||used.has(m.id)||!m.photodate||!m.shots.length)continue;
  used.add(m.id);
  const id='p'+pad(n),x=(m.lon-127.115)*K,z=(37.5025-m.lat)*110574;
  const pan=p.target?Math.atan2(p.target.x-x,z-p.target.z)*180/Math.PI:p.pan;
  const chosen=selected[n]?.split(' ').map(s=>m.shots.find(t=>t.file==='pan-'+s+'.jpg')).filter(Boolean);
  const items=chosen?.length?chosen:[nearest(m.shots,pan,0),nearest(m.shots,pan,30)].filter(Boolean);
  const register=(id,list)=>{
    const poses=[];
    for(const s of list){
      const key='rv-'+id+'-'+s.file.slice(4,-4);
      const a=s.pan*Math.PI/180;
      references[key]={n,gu:p.gu,site:p.site,date:m.photodate.slice(0,10),name:m.title||p.site,file:base+m.id+'/'+s.file,
        pan:s.pan,fov:s.fov,tilt:s.tilt,eye:2.65,lat:m.lat,lon:m.lon,offset:m.plannedOffsetM};
      poses.push([key,x,'g2.65',z,x+30*Math.sin(a),null,z-30*Math.cos(a)]);
    }
    if(!poses.length)return;
    names[id]=p.site;groups[id]=p.gu;
    views.push([id,x,z,poses]);
  };
  register(id,items);
  // Extra garden angles are disjoint from the frozen citywide panel.
  if(process.env.RESIDENCE_CORRECTIONS==='1' && (n===51||n===53))
    register('grove'+n,(n===51?['239','284']:['239']).map(k=>m.shots.find(s=>s.file==='pan-'+k+'.jpg')));
  // Keep the earlier calibration fixed. Additional views point at amenities.
  const more=({135:['329','000'],139:['000','060','104'],150:['284','329'],152:['104','194']})[n];
  if(more)register('court'+n,more.map(k=>m.shots.find(s=>s.file==='pan-'+k+'.jpg')).filter(Boolean));
}
export const complexes=[
  ['maple','메이플자이','서초구',-8985,-1009,254,172,280],
  ['lagrande','래미안 라그란데','동대문구',-4836,-10855,-187,277,325],
  ['foreon','올림픽파크포레온','강동구',2210,-2226,240,-252,367],
  ['onbit','고덕 온빛채','강동구',4956,-6739,115,148,134],
  ['onebailey','래미안 원베일리','서초구',-10314,-480,228,157,263],
  ['perla','래미안 원페를라','서초구',-11125,1394,-175,185,149],
  ['helio','헬리오시티','송파구',-709,570,251,166,227],
  ['gaepo','서울개포상록스타힐스','강남구',-3429,1574,143,193,188],
  ['ricenz','잠실 리센츠','송파구',-2192,-1197,-212,177,228],
];
for(const [key,title,gu,x,z,dx,dz,h] of complexes){
  views.push([key,x,z,[[key+'-sky',x+dx,'g'+h,z+dz,x,'g28',z],[key+'-top',x,'g'+Math.min(485,h*1.62),z+.01,x,'g0',z]]]);
  names[key]=title;groups[key]=gu;
}
function ground(id,title,gu,x,z,angle,height,raise=1.85,extra=[]){
  const t=angle*Math.PI/180;
  views.push([id,x,z,[[id+'-eye',x,'g'+raise,z,x+19*Math.sin(t),'g'+height,z-19*Math.cos(t)],...extra]]);
  names[id]=title;groups[id]=gu;
}
const walks=[[1,203,7],[5,278,6],[8,295,2.8],[12,324,9],[13,250,10],[14,345,5],[16,277,5],[20,315,3.2],[23,320,4],[24,100,5.5],[27,273,5],[29,169,4],[31,91,5],[34,100,9],[35,283,5],[37,344,6]];
for(const [n,angle,target]of walks){
  const key='p'+pad(n),view=views.find(a=>a[0]===key);
  if(view)ground('walk'+pad(n),names[key]+' 보행 시점',groups[key],view[1],view[2],angle,target);
}
for(const f of ['doors','detail','journey']){
  const list='refs/residence/'+f+'-views.json';
  if(available(list))for(const p of read(list)){
    views.push([p.id,p.x,p.z,p.poses]);groups[p.id]=p.gu;names[p.id]=p.name;
  }
}
const gu=['서초구','중구','중랑구','송파구','강남구','영등포구','용산구','종로구'];
for(const [i,key] of keys.entries()){
  const view=previous.find(v=>v[0]===key);
  views.push(view);
  names[key]=hubTitles[i];groups[key]=gu[i];
}
if(new Set(views.flatMap(v=>v[3].map(p=>p[0]))).size!==views.reduce((n,r)=>n+r[3].length,0))throw Error('Repeated comparison shot');
