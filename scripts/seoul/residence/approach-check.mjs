// CPU-only check of the TypeScript geometry generators with the actual HD and DTM tiles.
// DOM-only loading is stubbed here. WebGL/shader and visual tests run in the parent QA pass.
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {createRequire} from 'node:module';
const req=createRequire(import.meta.url), THREE=req('three');
const root='src/character/world/seoul/';
const cache=new Map();
const localFetch=async path=>{
  const src='public'+path.split('?')[0];
  return fs.existsSync(src)?new Response(fs.readFileSync(src)):new Response(null,{status:404});
};
function signal(){return Object.fromEntries(['lensR','lensY','lensGa','lensG','pedR','pedG'].map(k=>[k,new THREE.MeshStandardMaterial()]))}
const known=['estateCourtPlan','estateApproach','estateApproachData','residencePavingData','residencePaving','taebongTerrain','taebongStructure','naruteoPlay','naruteoChurch','taebongCrossing','naruteoSurvey','naruteoStreet','seochoEntry','streetField','jagokCrossing','roadGaps','hdRoads','railCells','portalMarks','railCorridor','landscapeDetails','civilWorks','infrastructureKit','roads'];
known.push('resolvedEstatesGatesData','estateApproachDistricts','estateApproachSurfaceData','estateApproachCourt');
const fakeCanvas=()=>new Proxy({canvas:{}},{get:(target,k)=>target[k]??(()=>{})});
const doc={createElement:()=>({getContext:fakeCanvas})};
import {registerHooks} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
registerHooks({
  resolve(id, parent, next) {
    if (id.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(id + '.ts', parent.parentURL);
      if (existsSync(url)) return {url:url.href, shortCircuit:true};
    }
    return next(id,parent);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url,context);
    const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
    const source = ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:options}).outputText;
    return {format:'module',source,shortCircuit:true};
  }
});
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};

globalThis.fetch=localFetch;
const rapid=await import('../../../src/character/world/seoul/rapidBuildings.ts');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
function load(name){
  if(name==='./rapidBuildings')return rapid;
  if(name.startsWith('three'))return req(name);
  if(name==='./replica')return {replicaList:()=>[],replicasReady:()=>Promise.resolve()};
  if(name==='../../render/realism')return {pbrMaterial:()=>new THREE.MeshStandardMaterial()};
  if(name==='./cuts')return {applyCut:m=>m};
  if(name==='./structures')return {structOn:()=>true};
  if(name==='./treeModels')return {formAsset:name=>name,treeField:(key,trees)=>Object.assign(new THREE.Group(),{userData:{trees}})};
  if(name==='./hdFacilities')return {hdFacilitiesCell:async()=>null,openFacBlockersIn:async()=>[],hitOpenBlocker:()=>false,getSigMats:()=>({A:signal(),B:signal()})};
  if(name==='./groundOpenings')return {infrastructureOn:()=>true};
  const key=name.replace(/^\.\//,'');
  if(!known.includes(key))return {};
  if(cache.has(key))return cache.get(key);
  const code=fs.readFileSync(root+key+'.ts','utf8');
  const js=ts.transpileModule(code+(key==='hdRoads'?'\nexport {decode}':''),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result={};cache.set(key,result);
  new Function('require','exports','fetch','document','location',js)(load,result,localFetch,doc,{search:''});
  return result;
}
const dem=new Map();
function ground(x,z){
  const i=Math.floor(x/1000),j=Math.floor(z/1000),key=i+'_'+j;
  if(!dem.has(key)){
    const raw=zlib.gunzipSync(fs.readFileSync('public/seoul-ground/'+key+'.bin'));
    const n=raw.readUInt16LE(6),base=raw.readFloatLE(20),q=raw.readFloatLE(24);
    const y=new Float64Array(n*n);
    for(let k=0;k<n*n;k++)y[k]=raw.readInt16LE(32+2*k)*q+(k%n?y[k-1]:k?y[k-n]:base);
    dem.set(key,{n,y});
  }
  const {n,y}=dem.get(key);
  return y[Math.round((z-j*1000)/5)*n+Math.round((x-i*1000)/5)];
}
const hd=load("hdRoads"),fields=load("streetField"),court=load("estateCourtPlan");
const ix=JSON.parse(fs.readFileSync('public/seoul-hdroads/index.json','utf8'));
const rigs={1:[-4761.40277326,-10727.7678486,.872,.489],6:[1969.82451744,-2392.489638,.301,-.954],16:[-11152.068,1369.263,.917,-.399],24:[2242.10274966,-2263.4166078,.30235743,-.95319462],42:[4913.50448886,-6743.4991362,1,0]};
rigs[23]=[-2198.67918,-1193.1266322,1,0];
function local(n,x,z){
 const [x0,z0,a,b]=rigs[n];return [(x-x0)*a+(z-z0)*b,(z-z0)*a-(x-x0)*b];
}
const xy=(n,s,d)=>{
 const [x,z,a,b]=rigs[n],l=1/(a*a+b*b);
 return [x+(a*s-b*d)*l,z+(b*s+a*d)*l];
};
function hdMap(id,ext,tileKey){
 const [x,z]=rigs[id], k=tileKey??(Math.floor(x/1000)+'_'+Math.floor(z/1000));
 const bytes=zlib.gunzipSync(fs.readFileSync('public/seoul-hdroads/'+k+'.bin'));
 const tile=hd.decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),ix);
 const inside=([s,d])=>s>ext[0]&&s<ext[2]&&d>ext[1]&&d<ext[3];
 const rounded=(x,z)=>local(id,x,z).map(c=>+c.toFixed(2));
 const runs=tile.runs.map(r=>[r.st,r.fl,[...r.x].map((x,i)=>rounded(x,r.z[i])).filter(inside)]).filter(([, ,t])=>t.length);
 const markList=lst=>lst.map(m=>[m.k,m.c,rounded(m.x,m.z),m.L,m.W]).filter(m=>inside(m[2]));
 return {runs:runs.map(([i,j,t])=>[i,j,t[0],t.at(-1)]),marks:markList(tile.stripes),glyphs:markList(tile.glyphs)};
}
const app=load("estateApproach");
if(process.env.APPROACH_OBSERVE){
 const layers=JSON.parse(fs.readFileSync('refs/residence/approach-district-layers.json','utf8'));
 const result={};
 for(const [id,d]of Object.entries(layers)){
   rigs[id]=[d.x,d.z,1,0];const ext=[-46,-46,46,46];const rows=[];
   for(let a=Math.floor((d.x-46)/1000);a<=Math.floor((d.x+46)/1000);a++)
    for(let b=Math.floor((d.z-46)/1000);b<=Math.floor((d.z+46)/1000);b++)if(fs.existsSync('public/seoul-hdroads/'+a+'_'+b+'.bin'))rows.push(hdMap(id,ext,a+'_'+b));
   result[id]={runs:rows.flatMap(r=>r.runs),marks:rows.flatMap(r=>r.marks),glyphs:rows.flatMap(r=>r.glyphs)};
 }
 fs.writeFileSync('refs/residence/approach-district-existing.json',JSON.stringify(result));
 console.log(Object.entries(result).map(([id,d])=>[id,d.runs.length,d.marks.length,d.glyphs.length].join('/')).join(' '));
 process.exit();
}
const source=load("estateApproachData");
const districts=load("estateApproachDistricts").districtWorks;
// Verify the actual support points of rails, mirrors, poles and bollards.
// Check after *all* neighbouring chunks are ready to avoid seam artefacts.
const anchors=[],prototype=app.Survey.prototype,instantiate=prototype.model;
prototype.model=function(s,d,h=.26){
 const r=instantiate.call(this,s,d,h);
 if(r)anchors.push([this.n,s,d,h,r.x,r.z]);
 return r;
};
const result={legacy:{},counts:{},tracks:[],seams:[],signals:0};
const num=v=>+v.toFixed(4);
const H=(x,z)=>hd.planeH((u,v)=>court.courtTerrain(u,v,ground(u,v)),x,z);
const cell=(x,z)=>[Math.floor(x/200)*200,Math.floor(z/200)*200];
const lookup=new Map(),geoms=new Map(),bad=[];
for(const id of [1,6,16,24,42]){
 const extent=id===1?[-157,-8,54,22]:id===16?[-37,2,68,26]:[-53,-13,52,13];
 const map=hdMap(id,extent);
 result.legacy[id]={runs:map.runs.length,glyphs:map.glyphs.length,stripes:map.marks.length,
   removed:map.marks.filter(m=>app.oldApproachZebra(...xy(id,...m[2]))).length};
}
assert.equal(result.legacy[24].removed,14);assert.equal(result.legacy[6].removed,13);
result.legacy.imunWest=hdMap(1,[-311,38,-190,104],'-6_-11');
const east=hdMap(1,[65,-16,119,19]);
result.legacy[120]={stripes:east.marks.length,removed:east.marks.filter(m=>app.oldApproachZebra(...xy(1,...m[2]))).length};
assert.equal(result.legacy[120].removed,28);
for(const shape of Object.values(source.approachShapes))for(const set of [shape.carr,shape.walk])for(const polygon of set){
 const p=polygon[0],x=p.filter((a,i)=>!(i%2)),z=p.filter((a,i)=>i%2);
 const [x0,z0]=cell(Math.min(...x)-.4,Math.min(...z)-.4);
 for(let a=x0;a<=Math.max(...x)+.4;a+=200)for(let b=z0;b<=Math.max(...z)+.4;b+=200){
   const k=a+'_'+b;if(lookup.has(k))continue;
   const f=await hd.hdStreetField(a,b);
   assert(f,'missing HD field '+k);
   lookup.set(k,f);
   const g=new THREE.Group();app.addEstateApproach(g,a,b,200,H);geoms.set(k,g);
 }
}
for(const {id,at:[x,z,a,b],reach}of districts){
 rigs[id]=[x,z,a,b];
 if(id===54||id===71||id===94){
   const map=hdMap(id,[-25,-12,25,12]);
   const removed=map.marks.filter(m=>app.oldApproachZebra(...xy(id,...m[2]))).length;
   result.legacy[id]={stripes:map.marks.length,removed};
   assert.equal(removed,id===54?8:id===71?10:20);
 }
 for(let i=Math.floor((x-reach)/200)*200;i<=x+reach;i+=200)
 for(let j=Math.floor((z-reach)/200)*200;j<=z+reach;j+=200){
   const k=i+'_'+j;if(lookup.has(k))continue;
   const f=await hd.hdStreetField(i,j);if(!f)continue;
   lookup.set(k,f);const g=new THREE.Group();app.addEstateApproach(g,i,j,200,H);geoms.set(k,g);
 }
}
function field(x,z){const [a,b]=cell(x,z);return lookup.get(a+'_'+b);}
function grade(x,z){
 const f=field(x,z);if(!f)return {drive:10,walk:-6,covered:false};
 return {drive:fields.sampleField(f,x,z),walk:fields.sampleField({x0:f.x0,z0:f.z0,d:f.w},x,z),covered:hd.hdCovers(f,x,z,.25)};
}
const ids=[1,6,16,24,42,...districts.map(t=>t.id)];
const panels={};
for(const id of ids)result.counts[id]={chunks:[],road:0,walk:0,wrongSide:0,edge:0,trees:0,triangles:0,labels:0,seams:0};
for(const [k,g]of geoms){
 for(const m of g.children){
  const [, ,str,kind]=m.name.split('-'),id=+str,c=result.counts[id];
  if(!c.chunks.includes(k))c.chunks.push(k);
  if(kind==='trees'){
   c.trees+=m.userData.trees.length;
   for(const tree of m.userData.trees){
    const {drive,walk}=grade(tree.x,tree.z);
    if(walk<0||drive<=0)bad.push([id,'tree',...local(id,tree.x,tree.z).map(num),num(drive),num(walk)]);
   }
   continue;
  }
  const geo=m.geometry,at=geo.getAttribute('position'),normal=geo.getAttribute('normal');
  assert(at.array.every(Number.isFinite));assert(normal.array.every(Number.isFinite));assert(Math.max(...geo.index.array)<at.count);
  c.triangles+=geo.index.count/3;
  if(kind==='signal')result.signals+=geo.index.count/48;
  if(!['surface','paint','stencils'].includes(kind))continue;
  const points=geo.getAttribute('uv');assert(points.array.every(Number.isFinite));
  assert.equal(at.count%4,0);
  for(let i=0;i<at.count;i+=4){
   let x=0,z=0,dh=0;
   for(let j=i;j<i+4;j++){
    const u=at.getX(j),v=at.getZ(j);
    x+=u*.25;z+=v*.25;dh+=(at.getY(j)-H(u,v))*.25;
    if(normal.getY(j)<=0)bad.push([id,'down',...local(id,u,v).map(num)]);
   }
   if(kind==='stencils')c.labels++;
   if(id>=45){
     const rgb=geo.getAttribute('color');
     const col=rgb?[rgb.getX(i),rgb.getY(i),rgb.getZ(i)].map(q=>+q.toFixed(2)):[1,1,1];
     const tone=kind==='stencils'?'decal':kind==='surface'?(col[0]>3?'hump':col[0]<.6?'cycle':'red'):col[0]>2*col[2]?'yellow':'white';
     ((panels[id]??={})[tone]??=[]).push(Array.from({length:4},(_,j)=>[num(at.getX(i+j)),num(at.getZ(i+j))]));
   }
   let {drive,walk}=grade(x,z);
   const paved=dh>.18,offset=paved?Math.min(walk,drive):-drive;
   if(offset<-.05){
     bad.push([id,kind,...local(id,x,z).map(num),num(drive),num(walk),num(dh)]);
     c.wrongSide++;
   }else if(offset<.03)c.edge++;
   if(paved)c.walk++;else c.road++;
  }
 }
}
function traverse(id,name,coords){
 let n=0,gaps=0,blocked=0,maxSlope=0,length=0,prev,steepest=0,highest=-Infinity,lowest=Infinity;
 for(let i=1;i<coords.length;i++){
  const a=coords[i-1],b=coords[i],dist=Math.hypot(a[0]-b[0],a[1]-b[1]),steps=Math.ceil(dist*4);length+=dist;
  for(let j=0;j<steps;j++){
   const [x,z]=xy(id,a[0]+(b[0]-a[0])*j/steps,a[1]+(b[1]-a[1])*j/steps);
   const {drive,walk,covered}=grade(x,z),y=H(x,z);
   if(prev){const v=Math.abs(y-prev[1])/Math.hypot(x-prev[0],z-prev[2]); if(v>maxSlope){maxSlope=v;steepest=num(local(id,x,z)[0]);}}
   lowest=Math.min(lowest,y);highest=Math.max(highest,y);
   if(drive>0){gaps++;if(gaps<3)bad.push([name,...local(id,x,z).map(num),num(drive),num(walk)]);}
   if(!covered)blocked++;
   prev=[x,y,z];n++;
  }
 }
 result.tracks.push({id,name,n,uncovered:blocked,gaps,metres:num(length),height:[num(lowest),num(highest)],maxSlope:num(maxSlope),steepest});
}
for(const id of [1,6,16,24]){
 const profile=source.approachProfiles[id];
 for(const sign of [-1,1])traverse(id,sign>0?'east or north':'west or south',profile.slice(id===6?1:0,id===6?-1:undefined).map(([s,n,c,t])=>[s,(c+(sign>0?t:n))*.5]));
}
traverse(16,'oneperla',[[13.3,2.87],[13.3,14.4]]);
traverse(1,'lagrande gate 2',[[-42.6,-20.96],[-42.6,-12.6],[-42,1.9]]);
traverse(1,'lagrande gate 4',[[-38.9,24.46],[-38.8,15.7],[-38.2,1.9]]);
traverse(6,'library exit',[[1.88,-14.82],[1.88,-10.73],[1.41,-3.2]]);
traverse(6,'library entry',[[-.91,-3.2],[-.94,-10.73],[-.94,-14.82]]);
for(let u=-2.3;u<3.3;u+=.15)for(let d=-15.73;d<-4.1;d+=.25)assert(app.approachFence(...xy(6,u,d)),'legacy fence crossed exit');
traverse(24,'gate8',[[-19.6,-24.92],[-19,-3.31]]);
traverse(42,'fitness',[[-29.95,18.74],[-22.9,17.65],[-20.4,16.1],[-18.65,10.35],[-17.55,6.22],[-15.63,3.92],[-10.2,2.25],[10.6,-1.74],[13.92,-4.1],[15.95,-8.53]]);
function coverAt(id,kind,s,d){
 const [x,z]=xy(id,s,d);
 const name='estate-approach-'+id+'-'+(kind==='drive'?'threshold':'lip');
 // A whole strip cell is owned by its centre. A few triangles straddle
 // a tile boundary such as z=-2400 through the library threshold.
 const near=new Set([-.67,.67].flatMap(dx=>[-.67,.67].map(dz=>cell(x+dx,z+dz).join('_'))));
 for(const key of near){
 const m=geoms.get(key)?.children.find(t=>t.name===name);
 if(!m)continue;
 const at=m.geometry.getAttribute('position'),q=m.geometry.index.array;
 const cross=(a,b)=>(at.getX(b)-at.getX(a))*(z-at.getZ(a))-(at.getZ(b)-at.getZ(a))*(x-at.getX(a));
 for(let j=0;j<q.length;j+=3){
  const a=q[j],b=q[j+1],c=q[j+2];
  if(cross(a,b)<1e-6&&cross(b,c)<1e-6&&cross(c,a)<1e-6)return true;
 }
 }
 return false;
}
result.gates=[];
for(const [n,d,sign,lanes]of [[16,2,1,[[.0,9.25,'walk'],[9.25,17.3,'drive'],[17.3,22.6,'walk']]],[24,-26,1,[[-28.12,-26.7,'walk'],[-26.7,-16.8,'drive'],[-16.8,-14.09,'walk']]],[6,-15.8,1,[[-2.57,3.6,'drive']]]]){
 for(const [a,b,kind] of lanes){
  let maxHandover=0,missed=0,samples=0,worst=[],uncovered=0,checked=0;
  for(let s=a+.4;s<b-.4;s+=.1){
   samples++;
   const hit=dy=>{const f=grade(...xy(n,s,d+dy*sign));return kind==='drive'?f.drive<=0:f.walk>=0&&f.drive>=0;};
   let h=0;while(h<1.21&&!hit(h))h+=.01;
   for(let t=0;t<1.25;t+=.025){
    if(!hit(t)&&!coverAt(n,kind,s,d+sign*t))uncovered++;
    checked++;
   }
   if(kind==='drive')assert(app.approachPortal(...xy(n,s,d)),'curb across portal');
   if(h>.12)missed++;
   if(h>maxHandover){maxHandover=h;worst=[num(s),num(h)];}
  }
  result.gates.push({n,range:[a,b],kind,samples,rawOver12cm:missed,rawWorst:worst,checked,uncovered});
 }
}
result.walks=[];
for(const [name,a,b,d,rate,sign]of [['gate2',-45.12,-34.01,-21.65-.58*.1016,-.1016,1],['gate4',-43.14,-35.11,26-.31*.0971,-.0971,-1]]){
 let uncovered=0,checked=0;
 for(let s=a+.40;s<b-.38;s+=.1){
   const datum=d+(s-a)*rate;
   assert(app.approachPortal(...xy(1,s,datum)));
   for(let v=0;v<1.25;v+=.025){
     const y=datum+v*sign;
     if(grade(...xy(1,s,y)).drive>0&&!coverAt(1,'drive',s,y))uncovered++;
     checked++;
   }
 }
 result.gates.push({n:1,name,range:[a,b],kind:'drive',checked,uncovered});
}
function walk(id,name,coords,crossings=[]){
 let apron=0;
 let n=0,gaps=0,maxGrade=0,minInset=99,length=0,prev;
 for(let i=1;i<coords.length;i++){
  const a=coords[i-1],b=coords[i],dist=Math.hypot(a[0]-b[0],a[1]-b[1]),steps=Math.ceil(dist*4);length+=dist;
  for(let j=0;j<steps;j++){
   const [x,z]=xy(id,a[0]+(b[0]-a[0])*j/steps,a[1]+(b[1]-a[1])*j/steps);
   const r=grade(x,z),y=H(x,z);minInset=Math.min(minInset,r.walk);
   if(prev)maxGrade=Math.max(maxGrade,Math.abs(y-prev[1])/Math.hypot(x-prev[0],z-prev[2]));
   const u=local(id,x,z)[0];
   if(r.drive<=0&&r.covered&&crossings.some(([a,b])=>u>=a&&u<=b))apron++;
   else if(r.walk<0||r.drive<0){gaps++;if(gaps<3)bad.push([name,...local(id,x,z).map(num),num(r.drive),num(r.walk)]);}
   prev=[x,y,z];n++;
  }
 }
 result.walks.push({id,name,n,gaps,sharedDriveway:apron,metres:num(length),maxGrade:num(maxGrade),minInset:num(minInset)});
}
walk(1,'imun west', [[-128,11.6],[-104,5.3],[-85,.1],[-68.51,-3.2],[-56,-4.92],[-49,-5.61]]);
walk(1,'imun north',[[-27,-6.91],[0,-6.87],[18,-6.8],[38,-6.76]]);
walk(1,'imun south',[[-26,15.3],[8,15.45],[38,15.56]]);
walk(6,'library south',[[-42,-9.14],[-25,-9.66],[-13.97,-10.12],[-5.6,-10.26]]);
walk(6,'library north',[[6.6,-10.16],[25,-10.38],[41,-10.57]]);
walk(16,'bangbae south',[[-37,23.50],[-23,22.6],[8,20.64],[21,19.73],[42,18.73],[65,17.89]]);
walk(16,'bangbae north-west',[[-38,10.24],[-3,7.53],[1.16,6.67]]);
walk(16,'bangbae north-east',[[26,5.51],[45,4.94],[66,4.45]]);
walk(23,'recenz junction',[[-8.34,9.95],[-2.9,4.3],[1.4,-1.9],[.3,-4.2]]);
walk(23,'recenz east',[[-1.34,.57],[12.4,9.37]]);
walk(24,'myeongil east',[[-52,7.25],[-39,7.16],[-31,6.84],[-22,6.62],[4,6.45],[59,5.02]]);
walk(24,'myeongil west',[[ -8,-12.7],[5,-12.26],[29,-11.99],[60,-11.96]]);
walk(42,'fitness entrance',[[-18.4,3.41],[-15.96,1.15],[-9.94,-.8],[3.15,-3.27],[9.26,-4.35]]);
walk(118,'cheonjang north park',[[-53.45,11.53],[-52.32,6.41],[-49.54,4.04],[-46.45,3.03],[-17.25,4.16],[17.97,5.54],[20.03,5.86],[43.8,9.45]]);
walk(119,'cheonjang south park',[[-28.6,7.97],[11.18,4.42],[15.12,4.30],[16.78,4.72],[17.88,5.67],[18.64,7.70],[18.86,9.25],[18.55,15.45]]);
traverse(118,'cheonjang north primary',[[-45.6,-1.38],[-24,-2.16],[2,-3.5],[21,-1.91],[37,-.8]]);
traverse(119,'cheonjang south primary',[[-26.8,3.32],[-13,.59],[0,-.94],[12,-2.18],[24.8,-2.62]]);
result.trimKerb=[];
traverse(26,'dongil southern lane',[[-118.27,1.05],[-77.53,1.08],[9.37,1.12],[78.31,1.93],[134.64,2.15]]);
walk(26,'riverzen perimeter',[[-111.2,16.48],[-98.92,16.48],[-98.92,9.17],[133,9.17]]);
walk(143,'church exterior',[ [5.23,-2.99],[9.97,-2.99],[16.94,-2.99] ]);
traverse(150,'woosung perimeter',[[-23.41,-28.62],[-16.01,-19.25],[-8.48,-10.03],[-2,-2.94],[0,0],[4.27,4.24],[11.42,8.51],[17.12,8.97],[60.7,10.39]]);
walk(150,'woosung sidewalk',[[-14.57,-25.95],[-9,-18.99],[-4.23,-12.89],[-3.23,-9.21],[-1.64,-5.87],[.83,-2.21],[3.44,.13],[6.34,2.23],[9.85,3.45],[30.45,3.44],[55.32,4.12]]);
traverse(152,'sindonga car park',[[-32.16,-1.94],[-11.609,1.014],[0,0],[13,-.8],[18.08,-1.67],[19.53,-5.35],[19.52,-10.97],[19.08,-14.85]]);
traverse(152,'sindonga bend',[[9.56,-.23],[15.92,1.44],[18.46,4.64],[18.25,19.17]]);
traverse(93,'maebong 18-gil',source.approachProfiles[93].slice(2,-4).map(([s,,m])=>[s,m]));
walk(93,'maebong school',source.approachProfiles[93].slice(2,-2).map(([s,,,d])=>[s,d+1.24]));
traverse(145,'imun north gate',[[-35.73,.28],[-14.97,.41],[-12.73,4.54],[-12.73,22.62]]);
traverse(145,'imun north bend',[[3.01,.63],[8.13,3.76],[8.13,20.8],[8.17,40.54]]);
walk(145,'imun entry west',[[-55.27,5.64],[-26.65,6.67],[-18.12,8.47]]);
walk(145,'imun entry east',[[-3.64,8.74],[.53,8.62],[2.9,12.51],[4.02,31.13]]);
traverse(146,'imun east court',[[-18.51,5.69],[-11.41,.16],[-7,-.63],[45,-.43],[52,-.91],[54.31,-4.27],[55.45,-17.51],[56.12,-25.43],[57.33,-39.95],[58.26,-48.65]]);
walk(146,'imun court fringe',[[-16.81,7.19],[-12.15,4.15],[-9.59,3.07],[-6.21,2.76],[36.31,2.76],[45.24,2.93],[50.23,3.17]]);
traverse(149,'imun market south',[[-65.86,3.58],[-60.59,3.43],[-52,2.15],[-45,1.75],[-21,1.5],[1,1.38],[15,1.32],[30,2.06],[45,2.69],[59,2.74]]);
walk(149,'imun market east',[[-58.44,-3.61],[-23.91,-2.89],[0,-2.51],[40,-1.91],[46.47,-5.75]]);
walk(149,'imun market west',[[-56.27,9.38],[-43.17,7.73],[-38,5.86],[-29.51,5.68],[-25.55,7.87],[4.59,6.45],[33.93,7.14],[44.96,7.63]]);
for(const [a,b]of [[5.2,10],[14.65,17]]){
 let samples=0,uncovered=0;
 for(let s=a+.02;s<b;s+=.05)for(let d=-1.56;d>=-2.96;d-=.025){
  const y=grade(...xy(143,s,d));
  if((y.drive<0||y.walk<0)&&!coverAt(143,'walk',s,d))uncovered++;
  samples++;
 }
 result.gates.push({n:143,name:'church landing',range:[a,b],kind:'walk',checked:samples,uncovered});
}
traverse(120,'imun eastbound',[[62,7.6],[80,5.86],[93,3.04],[122,-4.11],[153,-8.24],[180,-10.97],[190.1,-12.33],[201,-11.02],[204.4,-10.44],[208,-10.26],[252,-9.6],[272.7,-8.1],[282,-6.4],[288,-5.48]]);
traverse(120,'imun westbound',[[288,-18.8],[280.9,-21.8],[271,-23.2],[258.3,-24.3],[208,-23.1],[201,-21.5],[190,-19.5],[154,-17.71],[124,-13.74],[101,-8.49],[83,-3.56],[69,.04]]);
traverse(120,'imun 34-gil',[[116.4,-9.1],[122.9,1.9],[131.1,15.9],[135.5,25.3],[136.7,29.8]]);
traverse(120,'imun podium',[[140.1,-34.33],[146.25,-13.05]]);
walk(120,'east shops',source.approachProfiles[120].slice(9).map(([s,n])=>[Math.min(s,289),n-2.51]),[[140.3,149.0]]);
walk(120,'east houses',source.approachProfiles[120].slice(8).map(([s,n,m,t])=>[Math.min(s,289),t+2.67]),[[122.9,128.92]]);
walk(120,'imun south corner',[[96.7,7.62],[101.9,6.13],[109.82,4.56]]);
traverse(86,'jeongneung 52-gil',[[-26.32,.31],[-13.7,.35],[1,.26],[9.1,.43],[12.47,1.73],[17.91,5.88],[22.71,8.74],[28.18,11.29]]);
traverse(86,'jeongneung side street',[[-14.42,.14],[-14.54,-6.1],[-14.68,-17.89],[-16.86,-33.29],[-17.49,-42.12]]);
walk(86,'north side',[[-11.33,-4.47],[-3.61,-3.66],[7.82,-3.49],[13.4,-2.36],[19.74,-.15]]);
walk(86,'south side',[[-8.71,5.78],[6.83,5.72],[11.34,5.07],[13.05,5.87]]);
for(const [a,d,b,e]of [[42.84181,7.53038,-5.30566,7.63493],[-5.30566,7.63493,-36.163,7.55328]]){
 const seg=app.trimApproachKerb(...xy(113,a,d),...xy(113,b,e));
 assert(seg);const start=local(113,seg[0],seg[1])[0],end=local(113,seg[2],seg[3])[0];
 assert(start< -10.54&&end< -10.54||start>19.48&&end>19.48);
 result.trimKerb.push({start:num(start),end:num(end)});
}
for(const [key,f]of lookup)for(const [dx,dz]of [[200,0],[0,200]]){
 const other=lookup.get((f.x0+dx)+'_'+(f.z0+dz));if(!other)continue;
 const P=fields.SF_N;let mismatch=0,signMismatch=0,maxNear=0,worst;
 for(let k=0;k<P;k++){
  const i=dx?k*P+P-1:P*(P-1)+k,j=dx?k*P:k;
  if(Math.sign(f.w[i])!==Math.sign(other.w[j])||Math.sign(f.d[i])!==Math.sign(other.d[j]))signMismatch++;
  if(Math.abs(f.d[i])<3.41||f.w[i]>=-1){
   const mag=Math.max(Math.abs(f.d[i]-other.d[j]),Math.abs(f.w[i]-other.w[j]));
   if(maxNear<mag){maxNear=mag;worst=[f.x0+(dx?200:k),f.z0+(dz?200:k),f.d[i],other.d[j],f.w[i],other.w[j]].map(num);}
  }
  mismatch=Math.max(mismatch,Math.abs(f.d[i]-other.d[j]),Math.abs(f.w[i]-other.w[j]));
 }
 result.seams.push({key,edge:dx?'east':'south',maxDistanceDelta:num(mismatch),maxNear:num(maxNear),signMismatch,worst});
}
result.problemExamples=ids.flatMap(n=>bad.filter(e=>e[0]===n).slice(0,5)).concat(bad.filter(e=>typeof e[0]==='string').slice(0,5));
const before=(x,z)=>hd.planeH(ground,x,z);
result.courtGrades={};
for(const [id,at,a,b]of [[150,[12,22,35,42],5.87,16.84],[152,[-28,-18,-8,1],-8,5.69]]){
 const sections=at.map(s=>{
   const rise=f=>num(Math.abs(f(...xy(id,s,b))-f(...xy(id,s,a))));
   return {s,a,b,former:rise(before),current:rise(H)};
 });
 const access=[];
 if(id===152)for(let d=-15;d<=19;d+=.5){
   const pt=xy(id,19.2,d);
   access.push([d,num(before(...pt)),num(H(...pt))]);
 }
 const bounds=JSON.parse(fs.readFileSync('refs/residence/approach-court-edges.json','utf8'))[id];
 const check=arr=>{
   let maximum=0,at;
   for(const [s,d]of arr){
     const [x,z]=xy(id,s,d),src=ground(x,z);
     const delta=Math.abs(src-court.courtTerrain(x,z,src));
     if(delta>maximum){maximum=delta;at=[s,d]}
   }
   return {n:arr.length,maximum:num(maximum),at};
 };
 const gauges={building:check(Object.values(bounds.stock).flat()),road:check(bounds.oldHD),walk:check(bounds.oldWalk)};
 const plants=bounds.trees.filter(([s,d])=>{
   // SCG1 uses tenth-metre quantisation. Preserve exact half-metres at
   // the HD nearest-sample ties when inverting the local comparison frame.
   const [x,z]=xy(id,s,d).map(u=>Math.round(10*u)/10);
   return !hd.hdCovers(field(x,z),x,z,1.6)&&!load('estateApproachCourt').parkingCourtRoot(x,z);
 });
 result.courtGrades[id]={sections,access,gauges,candidates:bounds.trees.length,unmasked:plants};
 console.log(id,gauges,plants);
 assert.equal(plants.length,0);
 for(const g of Object.values(gauges))assert.equal(g.maximum,0);
}
const supports=anchors.map(([id,s,d,h,x,z])=>{
 const {drive,walk}=grade(x,z);
 const ground=drive<0?.10:walk>0?.26:0;
 return [id,s,d,h,drive,walk,ground,x,z].map(num);
});
result.supports={count:supports.length,air:supports.filter(a=>a[3]>.1&&a[3]>a[6]).length};
result.supports.duplicate=supports.filter((p,i)=>supports.slice(0,i).some(t=>
   Math.hypot(p[7]-t[7],p[8]-t[8])<.19&&!(p[0]===45&&p[1]===7.17&&p[2]===2.45)
 )).length;
fs.writeFileSync('refs/residence/approach-supports.json',JSON.stringify(supports));
fs.writeFileSync('refs/residence/approach-district-patches.json',JSON.stringify(panels));
if(bad.length)console.log([...new Set(bad.map(([k,t,s,d])=>[k,t,Math.round(s),Math.round(d)].join(':')))].slice(0,40));
fs.writeFileSync('refs/residence/approach-runtime.json',JSON.stringify(result,null,2));
console.log(result.problemExamples,result.tracks.filter(t=>t.gaps||t.uncovered||t.maxSlope>.18),result.walks.filter(t=>t.gaps));
assert.equal(bad.length,0,'clipped paint, downward triangle, tree or travel discontinuity');
assert.equal(result.supports.air,0,'airborne fixture post');
assert.equal(result.supports.duplicate,0,'duplicate fixture post, excluding shared school sign and light');
assert(result.tracks.every(t=>!t.gaps&&!t.uncovered)&&result.walks.every(t=>!t.gaps));
assert(result.gates.every(t=>!t.uncovered));
