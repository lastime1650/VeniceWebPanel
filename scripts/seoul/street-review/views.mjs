// All coordinates are in project X/Z metres. Road-view 2025/26 is for local QA only.
import fs from 'node:fs';
import {views as city} from '../city-review/views.mjs';
export const views=[],references={};
export const list=['naruteo','seocho','taebong'];
for(const id of list){
  const [name,x,z,previous]=city.find(g=>g[0]===id);
  const path='refs/roadview/rapid/seocho/'+({naruteo:'yIxf-oWXsN6rhRu1FDFjUw',seocho:'ubGJL1lNaNJhCpzjc35_gw',taebong:'fcVMUGANtyAkZmr7k1Aerg'}[id]);
  const meta=JSON.parse(fs.readFileSync(path+'/meta.json','utf8'));
  const poses=[];
  for(const s of meta.shots.filter(t=>t.tilt===0||id==='naruteo'&&t.file==='pan-273-t30.jpg')){
    const n='rv-'+id+'-'+s.file.slice(4,-4),r=s.pan*Math.PI/180;
    references[n]={date:meta.photodate.slice(0,10),name:meta.title,file:path+'/'+s.file,pan:s.pan,fov:s.fov,tilt:s.tilt,eye:2.65};
    poses.push([n,x,'g2.65',z,x+30*Math.sin(r),null,z-30*Math.cos(r)]);
  }
  views.push([name,x,z,poses]);
  const r=(id==='naruteo'?59.8:id==='seocho'?16:238.71)*Math.PI/180;
  views.push([id+'-land',x,z,[[id+'-plan',x,'g116',z+.01,x,'g0',z],
    [id+'-eye',x,'g1.7',z,x+22*Math.sin(r),'g1.7',z-22*Math.cos(r)]]]);
}
for(const key of ['b18','city','junghwa','lotte','gangnam','yeouido','hannam','gwang']){
  const [id,x,z,poses]=city.find(g=>g[0]===key);
  views.push([id,x,z,poses.filter(p=>p[0]===key)]);
}

export const complexes=[
  ['maple','메이플자이',-8985,-1009,254,172,280],
  ['lagrande','래미안 라그란데',-4836,-10855,-187,277,325],
  ['foreon','올림픽파크포레온',2210,-2226,240,-252,367],
];
for(const [id,,x,z,a,b,h] of complexes)views.push([id,x,z,[
  [id+'-sky',x+a,'g'+h,z+b,x,'g28',z],
  [id+'-top',x,'g475',z+.01,x,'g0',z],
]]);

// Both approaches are outside the changed area or use an explicit world altitude.
// Clear the higher old surface in both runs. A separate moving pass follows the new road.
views.push(['eco',-8027.276,4295.915,[
  ['eco-front',-8060.386,'g2',4333.595,-8028,'g-0.22',4302.2],
  ['eco-road',-8028.168,.62,4307.924,-8050.5,-1.95,4329.53],
  ['eco-top',-8027.276,'g160',4295.925,-8027.276,'g0',4295.915]
]]);
