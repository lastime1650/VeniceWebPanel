// Exercise decoded geometry and real DEM for all measured or inferred entrances.
// This run checks geometry only. Frontage, retail overrides, scenery and the
// building replica cores have a separate, genuinely rendered screen test.
import './runtime.mjs';
import fs from 'node:fs';
import {freemem} from 'node:os';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const dir='../../../src/character/world/seoul/';
const {rapidChunk,rapidInfoOf,rapidFacade,rapidEaves}=await import(dir+'rapidBuildings.ts');
const {FrontageIndex,atFace}=await import(dir+'buildingFaces.ts');
const {facadeOf,dongNumber,FACADE}=await import(dir+'facade.ts');
const {extrude}=await import(dir+'rapidExtrusion.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {entranceClearance}=await import(dir+'residencePlan.ts');
const {courtTerrain}=await import(dir+'estateCourtPlan.ts');
const read=f=>JSON.parse(fs.readFileSync('refs/residence/'+f+'.json','utf8'));
const {version,source,candidates}=read('doors-geo');
const profile=read('profiles-review');
assert.equal(source,profile.source);
assert.equal(version,profile.revision);
const ground=new SeoulGround();
const H=(x,z)=>{
  const h=ground.sample(x,z);assert(Number.isFinite(h),'DEM absent '+x+'/'+z);
  return courtTerrain(x,z,h);
};
const r=()=>.514,round=n=>+n.toFixed(3);
function heights(f) {
  let m=Infinity,s=0,n=0;
  for(let i=0;i<f.length;i+=2){
    const x=f[i],z=f[i+1],h=H(x,z); m=Math.min(m,h);s+=h;n++;
    const j=(i+2)%f.length,L=Math.hypot(f[j]-x,f[j+1]-z),k=Math.floor(L/10);
    for(let q=1;q<=k;q++){const t=q/(k+1),hh=H(x+(f[j]-x)*t,z+(f[j+1]-z)*t);m=Math.min(m,hh);s+=hh;n++}
  }
  return [m-.2,s/n];
}
function eye(f,u,front,far,apt) {
  const height=H(...point(f,u,.25));
  const dist=apt?[8.3,7.1,5.8,4.5]:[6.6,5.4,4.4];
  for(const d of far?[17.7,13.9,11.25]:dist) for(const shift of far?[-.41,.41,0]:[.34,-.25,0]){
    const eye=point(f,u+d*shift,d);
    if(Math.abs(H(...eye)-height)>d*.1)continue;
    let bad=false;
    for(let b=.65;b<=d+.45;b+=.33)for(const w of [-.52,0,.52]){
      const p=point(f,u+b*shift+w,b);
      if(front.occupied(...p)){bad=true;break}
    }
    if(!bad)return eye.map(round);
  }
}
function point(f,u,d){
  const p=atFace(f,u,d);
  return[p.x,p.z];
}
const buckets=new Map();
for(const [i,c]of candidates.entries()){
  const [x,z]=c.centre.map(n=>Math.floor(n/200)),k=x+','+z;
  if(!buckets.has(k))buckets.set(k,{x,z,rows:[]});
  buckets.get(k).rows.push(i);
}
const result={version,source,count:candidates.length,chunks:buckets.size,active:[],skip:[],reasons:{},types:{},sameFace:0,maxErrorM:0};
const cache=new Map();
async function get(i,j){
  const key=i+','+j;
  if(!cache.has(key)){
    const contents=[];
    for(const row of await rapidChunk(i,j)??[]){
      const pts=row[0],xs=pts.filter((_,n)=>n%2===0),zs=pts.filter((_,n)=>n%2);
      const bb=[Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs)];
      contents.push({row,pts,bb});
    }
    cache.set(key,contents);
    if(cache.size>54)cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
let count=0;
for(const {x,z,rows}of buckets.values()){
  assert(freemem()>2*1024**3,'Low available memory');
  const buildings=[];
  for(let a=x-1;a<=x+1;a++)for(let b=z-1;b<=z+1;b++)buildings.push(...await get(a,b));
  const front=new FrontageIndex([{buildings,segs:[]}],x*200-70,z*200-70,340);
  await ground.ensure(x*200-215,z*200-215,x*200+415,z*200+415);
  for(const i of rows){
    const c=candidates[i];
    const skip=why=>{result.skip.push([i,why]);result.reasons[why]=(result.reasons[why]??0)+1;};
    const building=buildings.find(({pts})=>{
      const hint=rapidInfoOf(pts)?.residence;
      return Math.abs(c.first[0]-pts[0])<.01&&Math.abs(c.first[1]-pts[1])<.01&&
        hint?.[0]===c.centre[0]&&hint?.[1]===c.centre[1]&&hint?.some((v,k)=>k>=5&&k%3===2&&v===c.edge&&hint[k+1]===c.cm&&hint[k+2]===c.code);
    });
    assert(building,['stale source',i,c.key,c.index].join('/'));
    const [pts,height,minH,kind,name,colour,levels]=building.row;
    const info=rapidInfoOf(pts);
    const plan=front.plan(pts,[],false);
    const fac=rapidFacade(facadeOf(kind,height,minH,levels,colour,r),info).fac;
    const [base,mean]=heights(pts);
    const h=mean+rapidEaves(pts,height,minH,info);
    const geo=extrude(pts,base+minH,h,new THREE.Color(),r,fac,minH,dongNumber(name),-1,plan,0,H);
    if(!geo){skip('tiny');continue;}
    const f=plan.faces[c.edge],wall=f.residence,entry=wall?.entries.find(e=>e.source===c.code&&Math.round(100*e.u)===c.cm);
    const p=point(f,c.cm/100,0),error=Math.hypot(p[0]-c.target[0],p[1]-c.target[1]);
    assert(error<.001,'orientation '+[i,error]);
    result.maxErrorM=Math.max(result.maxErrorM,error);
    if(entry){
      const home=geo.walls.getAttribute('aHome');
      const uv=geo.walls.getAttribute('uv'),pos=geo.walls.getAttribute('position');
      let found=0;
      for(let j=0;j<home.count;j+=6) {
        if(home.getZ(j)!==c.cm||Math.abs(home.getW(j)*.01-2-entry.rise)>.006)continue;
        const dx=pos.getX(j)-pos.getX(j+1),dz=pos.getZ(j)-pos.getZ(j+1);
        if(Math.abs(uv.getX(j)-uv.getX(j+1)-Math.hypot(dx,dz))>.005)continue;
        const along=(c.target[0]-pos.getX(j+1))*f.ux+(c.target[1]-pos.getZ(j+1))*f.uz;
        if(along<-.003||along>Math.hypot(dx,dz)+.003)continue;
        if(Math.abs((c.target[0]-pos.getX(j+1))*f.nx+(c.target[1]-pos.getZ(j+1))*f.nz)<.003)found++;
      }
      assert.equal(found,1,'wall slice '+i);
      const same=wall.entries.length;
      if(same>1)result.sameFace++;
      const shape={i,role:wall.role,period:wall.period,rise:round(entry.rise),count:plan.faces.reduce((n,f)=>n+(f.residence?.entries.length??0),0),same,
        eye:eye(f,entry.u,front,false,c.kind===1),back:eye(f,entry.u,front,true,c.kind===1)};
      result.active.push(shape);
      const type=(c.kind===1?'apt':'home')+(c.code<3?'Mapped':'Approach');
      result.types[type]=(result.types[type]??0)+1;
    }else{
      if(f.paint!==undefined)skip('custom');
      else if(!wall)skip('style-'+fac[0]);
      else if(h-base<2.9)skip('headroom');
      else {
        const reason=entranceClearance(plan,f,c.cm/100,c.code,fac[0]===FACADE.APT,wall.period,h-base,fac[1],base,H);
        assert(typeof reason==='string','unexpected omission '+i);
        skip(reason);
      }
    }
    geo.walls.dispose();geo.roof.dispose();
  }
  if(++count%300===0)console.log('chunks',count,process.memoryUsage().rss>>20);
}
assert.equal(result.active.length+result.skip.length,candidates.length);
await atomicWrite('refs/residence/doors-geometry.json',JSON.stringify(result));
const {active,skip,...stats}=result;
console.log({...stats,active:active.length,skip:skip.length});
