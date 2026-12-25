// Match a bearing to an actual decoded face. Pan is clockwise from north.
// This ranks what can be compared at street level, not foliage occlusion.
import './runtime.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import {captures,plans} from './views.mjs';
const dir='../../../src/character/world/seoul/';
const {rapidChunk,rapidInfoOf,rapidFacade}=await import(dir+'rapidBuildings.ts');
const {FrontageIndex}=await import(dir+'buildingFaces.ts');
const {facadeOf,dongNumber}=await import(dir+'facade.ts');
const {extrude}=await import(dir+'rapidExtrusion.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {courtTerrain}=await import(dir+'estateCourtPlan.ts');
const ground=new SeoulGround();
const H=(x,z)=>courtTerrain(x,z,ground.sample(x,z)??0);
const numbers=process.argv.slice(2).map(Number);
const round=x=>Math.round(x*100)/100;
const K=111320*Math.cos(37.5025*Math.PI/180);
const out={};
for(const [n,c] of captures){
  if(numbers.length&&!numbers.includes(n))continue;
  const x=(c.lon-127.115)*K,z=(37.5025-c.lat)*110574;
  await ground.ensure(x-440,z-440,x+440,z+440);
  const eye=H(x,z)+2.75;
  const buildings=[];
  for(let i=Math.floor((x-143)/200);i<=Math.floor((x+143)/200);i++)for(let j=Math.floor((z-143)/200);j<=Math.floor((z+143)/200);j++){
    for(const row of await rapidChunk(i,j)??[]){
      const pts=row[0],xs=pts.filter((_,i)=>i%2===0),zs=pts.filter((_,i)=>i%2);
      const bb=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
      if(x<bb[0]-115||x>bb[2]+115||z<bb[1]-115||z>bb[3]+115)continue;
      buildings.push({row,pts,bb});
    }
  }
  const front=new FrontageIndex([{buildings,segs:[]}],x-150,z-150,300);
  const faces=[];
  for(const {row,bb}of buildings){
    const [pts,h,minH,kind,name,colour,levels]=row;
    if(h<2.3||minH>4.1)continue;
    const plan=front.plan(pts,[],false);
    const info=rapidInfoOf(pts);
    const r=()=>.514;
    const fc=rapidFacade(facadeOf(kind,h,minH,levels,colour,r),info);
    const geo=extrude(pts,minH,h,new THREE.Color(),r,fc.fac,minH,dongNumber(name),-1,plan,0,()=>0);
    geo?.walls.dispose();geo?.roof.dispose();
    const rel=H((bb[0]+bb[2])*.5,(bb[1]+bb[3])*.5)-eye;
    const rec={first:pts.slice(0,2).map(round),kind,name,dong:info?.dong,site:info?.title?.site,h,levels,base:round(rel)};
    for(const [edge,f] of plan.faces.entries()){
      const s=(x-f.x)*f.nx+(z-f.z)*f.nz;
      if(s<0||s>112)continue;
      faces.push({index:faces.length,edge,s,rec,f});
    }
  }
  function trace(slope){
  const obs=[],seen=new Map();
  for(let i=0;i<720;i++){
    const pan=i*.5,a=pan*Math.PI/180,dx=Math.sin(a),dz=-Math.cos(a);
    let near=112,ray;
    for(const {index,edge,s,rec,f}of faces){
      const dot=-(f.nx*dx+f.nz*dz);
      if(dot<.001)continue;
      const d=s/dot;
      if(d>near || slope && (d*slope>rec.h+rec.base || d*slope<rec.base-2.1))continue;
      const u=(x+dx*d-f.x)*f.ux+(z+dz*d-f.z)*f.uz;
      if(u<0||u>f.length)continue;
      near=d;
      ray={index,edge,rec,paint:f.paint,role:f.residence?.role,bays:f.residence?.bays,
        apt:f.apartment,normal:[f.nx,f.nz].map(round),start:[f.x,f.z].map(round),length:round(f.length)};
    }
    if(!ray){seen.clear();continue;}
    if(!seen.has(ray.index)){seen.clear();obs.push({...ray,pan,until:pan,d:round(near)});seen.set(ray.index,obs.at(-1));}
    const o=seen.get(ray.index);o.until=pan;o.d=Math.min(o.d,round(near));
  }
  return obs;
  }
  const obs=trace(0),high=trace(Math.tan(Math.PI/6));
  out[n]={x:round(x),z:round(z),site:plans.get(n)?.site,obs,high};
  if(numbers.length){
    console.log(n,out[n].site,round(x),round(z));
    for(const a of obs.filter(r=>r.until-r.pan>=5))console.log(a.pan+'..'+a.until,a.rec.site??a.rec.name??a.rec.kind,a.rec.dong??'-',a.rec.first.join(','),'edge',a.edge,'L',a.length,'d',a.d,'role',a.role,'paint',a.paint);
  }
}
if(!numbers.length)fs.writeFileSync('refs/residence/street-ray.json',JSON.stringify(out));
