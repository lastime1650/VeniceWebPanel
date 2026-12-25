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
const known=['streetField','jagokCrossing','taebongCrossing','taebongStructure','taebongTerrain','hdFacilities','roadGaps','hdRoads','railCells','portalMarks','railCorridor','landscapeDetails','civilWorks','infrastructureKit','roads'];
const fakeCanvas=()=>new Proxy({canvas:{}},{get:(target,k)=>target[k]??(()=>{})});
const doc={createElement:()=>({getContext:fakeCanvas})};
function load(name){
  if(name.startsWith('three'))return req(name);
  if(name==='./replica')return {replicaList:()=>[],replicasReady:()=>Promise.resolve()};
  if(name==='../../render/realism')return {pbrMaterial:()=>new THREE.MeshStandardMaterial()};
  if(name==='./cuts')return {applyCut:m=>m};
  if(name==='./structures')return {structOn:()=>true};
  if(name==='./hdFacilities')return {...load('hdFacilities'),hdFacilitiesCell:async()=>null,getSigMats:()=>({A:signal(),B:signal()})};
  if(name==='./groundOpenings')return {infrastructureOn:()=>true};
  const key=name.replace(/^\.\//,'');
  if(key==='naruteoSurvey')return {naruteoCell:()=>false,formerNaruteoZebra:()=>false};
  if(!known.includes(key))return {};
  if(cache.has(key))return cache.get(key);
  const code=fs.readFileSync(root+key+'.ts','utf8')+(key==='hdRoads'?'\nexport {decode,inRings};':'');
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result={};cache.set(key,result);
  new Function('require','exports','fetch','document','location',js)(load,result,localFetch,doc,{search:''});
  return result;
}
const dem=new Map(),adjust=load('./taebongTerrain').taebongTerrain;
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
  return adjust(x,z,y[Math.round((z-j*1000)/5)*n+Math.round((x-i*1000)/5)]);
}
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const hd=load('./hdRoads'), sf=load('./streetField');

const buf=zlib.gunzipSync(fs.readFileSync('public/seoul-hdroads/-9_4.bin')), index=JSON.parse(fs.readFileSync('public/seoul-hdroads/index.json','utf8'));
const td=hd.decode(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length),index),api=load('./taebongCrossing');
const zs=td.stripes.filter(m=>api.taebongZebra(m.x,m.z));
const gs=[],fields=new Map();
for(const z0 of [4200,4400]){
  const g=await hd.hdRoadsCell(-8200,z0,200,ground);
  const f=await hd.hdStreetField(-8200,z0);
  fields.set(z0,f);
  gs.push(g);
}
const isRoad=(x,z)=>td.polys.some(pg=>[0,1,3].includes(pg.cls)&&hd.inRings(pg.rings,x,z));
const marks={},t=new api.Taebong({quad(){}},()=>0,()=>true);
for(const mark of td.glyphs){
  const code=index.glyphs[mark.k];
  if(t.mark(mark,code,()=>{},isRoad))marks[code]=(marks[code]??0)+1;
}
const output={bars:zs.length,marks,turnBays:td.runs.filter(r=>api.taebongTurnBay(r.x,r.z)).length,paintTriangles:0,hitCenters:0,otherPaint:0,geometry:{}};
const hits=new Set(),seen=new Set();
for(const g of gs)for(const m of g.children){
  const p=m.geometry.attributes.position,co=m.geometry.attributes.color;
  if(m.name.startsWith('hd-taebong')){
    const h=m.name.endsWith('paving')?.104:.119;
    const entry=output.geometry[m.name]??={vertices:0,deltaMm:0,outside:0,walkOnly:0,fieldBorder:0,duplicateQuads:0,edgeMidpointOutside:0};
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),d=sf.sampleField(fields.get(z<4400?4200:4400),x,z);
      assert(Number.isFinite(x+y+z+d));entry.vertices++;
      entry.deltaMm=Math.max(entry.deltaMm,Math.round(Math.abs(y-hd.planeH(ground,x,z)-h)*100000)/100);
      if(d>.02)entry.fieldBorder++;
      if(i%4===0){
        const key=[0,1,2,3].map(q=>[p.getX(i+q),p.getZ(i+q)].join('/')).sort().join('|');
        if(seen.has(key))entry.duplicateQuads++;
        seen.add(key);
      }
      const next=i%4===3?i-3:i+1;
      if(!isRoad((x+p.getX(next))/2,(z+p.getZ(next))/2))entry.edgeMidpointOutside++;
      if(!isRoad(x,z)){
        entry.outside++;
        if(td.polys.some(p=>p.cls===2&&hd.inRings(p.rings,x,z)))entry.walkOnly++;
      }
    }
  }
  if(m.name!=='hd-paint')continue;
  for(let i=0;i<p.count;i+=3){
    const x=p.getX(i),z=p.getZ(i);
    if(Math.abs(x+8126)>55||Math.abs(z-4400)>55)continue;
    const yellow=Math.abs(co.getX(i)-api.schoolYellow.r)+Math.abs(co.getY(i)-api.schoolYellow.g)<.0001;
    if(yellow)output.paintTriangles++;
    for(const bar of zs){
      if(Math.abs(x-bar.x)>4||Math.abs(z-bar.z)>4)continue;
      const cross=(j,k)=>(p.getX(i+j)-bar.x)*(p.getZ(i+k)-bar.z)-(p.getZ(i+j)-bar.z)*(p.getX(i+k)-bar.x);
      const a=cross(0,1),b=cross(1,2),c=cross(2,0);
      if((a>=0&&b>=0&&c>=0)||(a<=0&&b<=0&&c<=0)){
        if(yellow)hits.add(bar);
        else output.otherPaint++;
      }
    }
  }
}
output.hitCenters=hits.size;
const inventory=gs[0].children.filter(m=>m.name.startsWith('infra-taebong'));
const stone=inventory.find(m=>m.name==='infra-taebong-stone');
const pane=inventory.find(m=>m.name==='infra-taebong-pane');
const reflectors=inventory.find(m=>m.name==='infra-taebong-flat');
const localAngle=45.88*Math.PI/180,d=Math.sin(localAngle),e=Math.cos(localAngle);
const xy=(s,u)=>[-8109.96315189+s*d+u*e,4384.4581332-s*e+u*d];
const ray=new THREE.Raycaster();
const blocks=await load('./hdFacilities').openFacBlockersIn(-8215,4250,-7980,4485);
let minY=Infinity,maxY=-Infinity,roadSamples=0,missed=0,through=0;
for(let s=104.25;s<=135.75;s+=.5)for(let u=-24;u<=11;u+=.25){
  const [x,z]=xy(s,u);
  if(!isRoad(x,z))continue;
  const h=hd.planeH(ground,x,z)+.1;
  const hits=(ray.set(new THREE.Vector3(x,h,z),new THREE.Vector3(0,1,0)),ray.intersectObject(stone,false));
  roadSamples++;
  if(!hits.length){missed++;continue;}
  minY=Math.min(minY,hits[0].distance);maxY=Math.max(maxY,hits[0].distance);
}
const pts=pane.geometry.attributes.position;
for(let i=0;i<pts.count;i+=4){
  for(const f of [0,.25,.5,.75,1]){
    const x=pts.getX(i)*(1-f)+pts.getX(i+1)*f,z=pts.getZ(i)*(1-f)+pts.getZ(i+1)*f;
    if(isRoad(x,z))through++;
  }
}
output.arch={roadSamples,missed,minClearanceM:+minY.toFixed(3),maxClearanceM:+maxY.toFixed(3)};
output.screen={panes:pts.count/4,roadConflicts:through,openFeatures:blocks.length,flexPosts:reflectors.geometry.index.count/480};
console.log(JSON.stringify(output,null,2));
assert(roadSamples>6600&&missed===0&&minY>5.7);
assert.equal(through,0);
assert.equal(output.screen.flexPosts,3);
assert.equal(zs.length,113);
assert.equal(output.paintTriangles,zs.reduce((n,m)=>n+2*Math.ceil(m.L),0));
assert.equal(output.hitCenters,113);
assert.equal(output.otherPaint,0);
assert.deepEqual(marks,{'534':4,'5392':3});
assert.equal(output.turnBays,1);
assert.equal(Object.keys(output.geometry).length,2);
for(const value of Object.values(output.geometry)){
  assert.equal(value.duplicateQuads+value.outside+value.walkOnly+value.edgeMidpointOutside,0);
  assert(value.deltaMm<.1);
}
fs.writeFileSync('refs/street-review/taebong-check.json',JSON.stringify(output,null,2)+'\n');
