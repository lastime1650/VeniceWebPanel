// Rebuild the real 114 service side from the runtime tile and verify its visible ranges.
import './runtime.mjs';
import fs from 'node:fs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const dir='../../../src/character/world/seoul/';
const {rapidChunk,rapidInfoOf,rapidFacade,rapidEaves}=await import(dir+'rapidBuildings.ts');
const {FrontageIndex,atFace}=await import(dir+'buildingFaces.ts');
const {facadeOf,dongNumber,FACADE}=await import(dir+'facade.ts');
const {extrude}=await import(dir+'rapidExtrusion.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {courtTerrain}=await import(dir+'estateCourtPlan.ts');
const {BuildingKit}=await import(dir+'buildingKit.ts');
const {mapleServiceFace,MAPLE}=await import(dir+'apartmentSurvey.ts');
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
const x=-46,z=-5;
  const buildings=[];
  for(let a=x-1;a<=x+1;a++)for(let b=z-1;b<=z+1;b++)buildings.push(...await get(a,b));
  const front=new FrontageIndex([{buildings,segs:[]}],x*200-70,z*200-70,340);
  await ground.ensure(x*200-215,z*200-215,x*200+415,z*200+415);
const matches=buildings.filter(({pts})=>{const title=rapidInfoOf(pts)?.title;return title?.site==='메이플자이'&&title.dong===114;});
assert.equal(matches.length,1);
const building=matches[0];
    const [pts,height,minH,kind,name,colour,levels]=building.row;
    const info=rapidInfoOf(pts);
    const plan=front.plan(pts,[],false);
    const fc=rapidFacade(facadeOf(kind,height,minH,levels,colour,r),info),fac=fc.fac;
    const [base,mean]=heights(pts);
    const h=mean+rapidEaves(pts,height,minH,info);
    const geo=extrude(pts,base+minH,h,new THREE.Color(),r,fac,minH,dongNumber(name),-1,plan,0,H);
const f=plan.faces[0];
assert(geo&&mapleServiceFace(f)&&f.clear&&f.paint===MAPLE.RETURN);
assert.equal(plan.faces.filter(mapleServiceFace).length,1);
const b=new BuildingKit(front,()=>false,H,[]);
b.upper({pts,plan,fc,base,top:h,year:info.year,levels,flat:true},f,false);
assert.equal(b.stats.mapleService,1);
const batch=b.build();
assert(batch&&b.ranges.length);
const view=readStation();
function readStation(){
  const capture=JSON.parse(fs.readFileSync('refs/residence/baseline/poses/p139.json'));
  return new THREE.Vector3(...capture.find(v=>v[0]==='rv-p139-284').slice(1,4));
}
batch.update(view);
const {mesh}=batch;
assert(mesh.visible&&mesh.count>200&&mesh.count*20===b.data.length);
const matrix=new THREE.Matrix4(),centre=new THREE.Vector3();
const centres=[];
for(let i=0;i<mesh.count;i++){
  mesh.getMatrixAt(i,matrix);
  const a=matrix.elements;
  if(Math.abs(a[9])>.001 || Math.abs(Math.hypot(a[8],a[10])-.014)>.0001)continue;
  centre.setFromMatrixPosition(matrix);
  const u=(centre.x-f.x)*f.ux+(centre.z-f.z)*f.uz;
  const d=(centre.x-f.x)*f.nx+(centre.z-f.z)*f.nz;
  assert(Math.abs(d-.068)<.001);
  centres.push({u:round(u),y:round(centre.y-base)});
}
assert(centres.length>=26);
assert(centres.some(p=>Math.abs(p.u-12.948)<.0011&&Math.abs(p.y-2.58)<.001));
assert(centres.some(p=>Math.abs(p.u-9.78)<.0011&&Math.abs(p.y-4.48)<.001));
const assets=mesh.count;
batch.update(new THREE.Vector3(0,0,0));
assert(!mesh.visible||mesh.count===0);
batch.update(view);assert.equal(mesh.count,assets);
batch.dispose();geo.walls.dispose();geo.roof.dispose();
const result={dong:114,wall:0,assets,centres,base,storey:fac[1],eyeRelative:view.y-base};
atomicWrite('refs/residence/maple-service.json',JSON.stringify(result,null,2));
console.log(assets,centres.length,centres.slice(0,3),round(view.y-base));
