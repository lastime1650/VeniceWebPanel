/** Spatial evidence at all archived residence points, including empty views.
 * An angular sample checks potential sources, not visibility through walls.
 * No extrapolation, no textures and no scene or source-file changes. */
import './runtime.mjs';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
globalThis.fetch=async url=>{
  const p=path.resolve('public',url.split('?')[0].replace(/^\//,''));
  assert.ok(p.startsWith(path.resolve('public')+path.sep));
  if(!fs.existsSync(p))return new Response(null,{status:404});
  return new Response(fs.readFileSync(p));
};
globalThis.matchMedia=()=>({matches:false});
const dir='../../../src/character/world/seoul/';
const {canopyStatus,coverIn}=await import(dir+'canopy.ts');
const {estateGardenIn,estateGardenStatus}=await import(dir+'estateGarden.ts');
const read=file=>JSON.parse(fs.readFileSync(file));
const base='refs/residence/city/';
const photos=read('refs/roadview/residence/captures.json');
const drawings=read(base+'grove-guarded.json');
const pilot=read(base+'pilot/final/qa.json').shots;
const regions=new Map(),points={};
const puts=(point,i,j)=>{
  const key=i+','+j;
  if(!regions.has(key))regions.set(key,{i,j,queries:[]});
  regions.get(key).queries.push(point);
};
const toLon=111320*Math.cos(Math.PI*37.5025/180);
const bearing=Math.PI/180;
function empty(){return {canopy:0,low:0,tree:0,shrub:0,designTree:0,designShrub:0};}
for(const photo of Object.values(photos))for(const id of photo.points){
  const x=(photo.lon-127.115)*toLon,z=(37.5025-photo.lat)*110574;
  const poses=pilot.filter(s=>s.pose[0].startsWith('rv-p'+String(id).padStart(3,'0')+'-'));
  const item=points[id]={id,x,z,date:photo.photodate,all:empty(),directions:{},coverage:[]};
  for(const {pose:[key,px,,pz,a,,b]} of poses){
    item.directions[key]={forward:Math.atan2(a-px,pz-b)/bearing,near:empty(),far:empty()};
  }
  for(let i=Math.floor((x-45)/200);i<=Math.floor((x+45)/200);i++)
    for(let j=Math.floor((z-45)/200);j<=Math.floor((z+45)/200);j++)puts(item,i,j);
}
function scan(t,label,item){
  const dx=t.x-item.x,dz=t.z-item.z,d=Math.hypot(dx,dz);
  if(d>45)return;
  item.all[label]++;
  const theta=Math.atan2(dx,-dz);
  for(const side of Object.values(item.directions)){
    if(Math.cos(theta-side.forward*bearing)<Math.cos(43*bearing))continue;
    side[d<=21?'near':'far'][label]++;
  }
}
for(const {i,j,queries} of [...regions.values()].sort((a,b)=>Math.floor(a.i/5)-Math.floor(b.i/5)||Math.floor(a.j/5)-Math.floor(b.j/5))){
  const [garden,canopy]=await Promise.all([estateGardenIn(i,j),coverIn(i,j)]);
  for(const p of queries){
    for(const t of canopy)scan(t,t.low?'low':'canopy',p);
    if(garden)for(const t of garden.plants)scan(t,t.form<5?'tree':'shrub',p);
  }
}
for(const p of Object.values(points)){
  for(const t of drawings.trees)scan(t,'designTree',p);
  for(const t of drawings.beds)scan(t,'designShrub',p);
  delete p.coverage;
}
const result={archive:Object.keys(points).length,cells:regions.size,canopy:canopyStatus(),garden:estateGardenStatus(),
  scope:'Raw candidates inside 45m. Pilot sectors use horizontal bearing +/-43 degrees with a break at 21m. No clipping, vegetation material, street trees, visibility or reconstructed individual edges are counted.',points};
assert.equal(result.canopy.errors+result.garden.errors,0);
const file=base+'grove-sight.json';
fs.writeFileSync(file+'.tmp',JSON.stringify(result,null,2));fs.renameSync(file+'.tmp',file);
console.log(result.archive,result.cells,result.canopy,result.garden);
for(const i of [51,53,23]) console.log(i,points[i].all,Object.entries(points[i].directions).slice(0,1));
