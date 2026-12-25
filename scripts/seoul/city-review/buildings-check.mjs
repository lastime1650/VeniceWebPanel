// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as THREE from 'three';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
const json = path => JSON.parse(local(path));
globalThis.fetch = async path => {
  assert.match(path,/^\/seoul-bld(-dong)?\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

const {rapidChunk, rapidInfoOf, rapidFacade, skylineTile} = await import('../../../src/character/world/seoul/rapidBuildings.ts');
const {FrontageIndex, inside} = await import('../../../src/character/world/seoul/buildingFaces.ts');
const {facadeOf, FACADE, dongNumber} = await import('../../../src/character/world/seoul/facade.ts');
const {extrude} = await import('../../../src/character/world/seoul/rapidExtrusion.ts');
const {BuildingKit} = await import('../../../src/character/world/seoul/buildingKit.ts');

const facilities = Object.keys(json('seoul-bld/index.json').tiles);
const summary = {tiles:0, multiRing:0, degenerate:0, courtyards:0, apertureArea:0, maxRoofError:0, apartments:0,
  numbered:0, labels:0, examples:{}, rejected:[], overlapping:[], trimInstances:0};
const areas = ['리센츠','헬리오시티','은마아파트','잠실엘스'];
const pano=JSON.parse(readFileSync('refs/roadview/rapid/gangnam/b5eZIEjK4GHwYBEMNF7R4w/meta.json','utf8'));
const px=(pano.lon-127.115)*111320*Math.cos(37.5025*Math.PI/180), pz=-(pano.lat-37.5025)*110574;
// Approximate horizontal centres of the painted digit groups in the original 1400×860 panos.
const readback={302:[104.28,930],304:[104.28,700],305:[59.8,956],306:[59.8,742],308:[59.8,424]};
summary.projection=[];
for (const name of areas) summary.examples[name] = {matched:0,withFace:0,min:999,max:0};
const focus = new Set(['-1_0','-2_0','-3_-2','-3_-1','-4_-2','-4_-1','-5_0','-5_1','-1_2']);
summary.bamgogae = {};
const area = f => {
  let total = 0;
  for (let i=0,j=f.length-2;i<f.length;j=i,i+=2) total += (f[i]*f[j+1]-f[i+1]*f[j]);
  return Math.abs(total)*.5;
};
function check(pts,h,min,kind,name,colour,levels) {
  const info=rapidInfoOf(pts);
  const rng = ()=>.42;
  const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,rng),info);
  const apt=fc.fac[0]===FACADE.APT;
  if(!apt&&!info.courtyard)return;
  const index=new FrontageIndex([],pts[0],pts[1],200);
  const plan=index.plan(pts,[],false);
  const geo=extrude(pts,min,h,fc.tint,rng,fc.fac,min,dongNumber(name),name?1:-1,plan,0);
  assert(geo);
  for(const mesh of Object.values(geo)) for(const attr of Object.values(mesh.attributes))
    assert(attr.array.every(Number.isFinite));
  const pos=geo.roof.attributes.position;
  const idx=geo.roof.index.array;
  let roof=0;
  for(let i=0;i<idx.length;i+=3) {
    const [a,b,c]=idx.subarray(i,i+3);
    const y=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
    if(y < -.003)summary.rejected.push({name,x:pts[0],z:pts[1],y});
    roof+=.5*y;
    for(const hole of info.holes??[]) {
      const x=(pos.getX(a)+pos.getX(b)+pos.getX(c))/3,z=(pos.getZ(a)+pos.getZ(b)+pos.getZ(c))/3;
      if(inside(hole,x,z))summary.overlapping.push({name,x,z});
    }
  }
  if(info.courtyard) {
    const voids=info.holes.reduce((a,f)=>a+area(f),0);
    const expected=area(pts)-voids;
    summary.courtyards++;
    summary.apertureArea+=voids;
    summary.maxRoofError=Math.max(summary.maxRoofError,Math.abs(roof-expected)/expected);
    assert(Math.abs(roof-expected)<.001*expected+.15,'roof area '+String(name));
  }
  if (apt) {
    summary.apartments++;
    const surfaceNumbers=geo.walls.attributes.aNum.array.filter(t=>t>0);
    if (name==='더아크리온강남아파트' && [302,304,305,306,307,308].includes(info.dong) ||
      name==='LH수서1단지아파트' && [104,105].includes(info.dong)) {
      const surfaces=plan.faces.filter(f=>f.paint!==undefined);
      const west=surfaces.find(f=>[-2,-6,-7].includes(f.paint));
      assert(west && west.nx<-.94);
      assert(surfaces.length >= ([305,307].includes(info.dong)?1:2));
      assert.equal(surfaceNumbers.length,info.dong===307?0:6);
      summary.bamgogae[info.dong]=surfaces.map(f=>[f.paint,+f.length.toFixed(2)]);
      if(readback[info.dong]) {
      const x=west.x+west.ux*west.length*.735,z=west.z+west.uz*west.length*.735;
      const bearing=Math.atan2(x-px,pz-z)*180/Math.PI;
      const [pan,observed]=readback[info.dong];
      const fov=pano.shots.find(s=>s.pan===pan).fov;
      const projected=700+430*Math.tan((bearing-pan)*Math.PI/180)/Math.tan(fov*Math.PI/360);
      summary.projection.push({dong:info.dong,pan,observed,projected:+projected.toFixed(1),dx:+(projected-observed).toFixed(1)});
      }
    }
    assert(surfaceNumbers.length===0||surfaceNumbers.length===6);
    if(info.dong) {
      summary.numbered++;
      if(surfaceNumbers.length) {
        summary.labels++;
        assert(surfaceNumbers.every(t=>t===info.dong));
      }
      for(const a of areas) if(name?.includes(a)){
        const e=summary.examples[a];
        e.matched++;e.withFace+=Number(surfaceNumbers.length>0);
        e.min=Math.min(e.min,info.dong);e.max=Math.max(e.max,info.dong);
      }
    }
    if(levels && h/levels>=2 && h/levels<=5.5)assert.equal(Math.floor(h/fc.fac[1]),levels);
    if(summary.apartments%17===1 || name==='더아크리온강남아파트'){
      const kit=new BuildingKit(index,()=>false,()=>0,[]);
      kit.add({pts,plan,fc,base:0,top:h,flat:!info.roof&&!info.courtyard,levels:levels??0,year:info.year});
      const batch=kit.build();
      if(batch){
        batch.update(new THREE.Vector3(pts[0],2,pts[1]));
        summary.trimInstances+=batch.mesh.count;
        assert(batch.mesh.instanceMatrix.array.every(Number.isFinite));
        batch.dispose();
      }
    }
  }
  geo.walls.dispose();
  geo.roof.dispose();
}

for(const key of facilities){
  const tile=await skylineTile(key);
  assert(tile);
  summary.tiles++;
  const chunks = new Set();
  for(let i=0;i<tile.n;i++){
    if (tile.ringStart[i+1]-tile.ringStart[i]>1) {
      summary.multiRing++;
      const areas = [];
      for (let r=tile.ringStart[i]+1;r<tile.ringStart[i+1];r++) {
        areas.push(area(tile.verts.subarray(2*tile.vertStart[r],2*tile.vertStart[r+1]))*.05*.05);
      }
      if (Math.max(...areas)<=.01) summary.degenerate++;
    }
    if(tile.ringStart[i+1]-tile.ringStart[i]<2&&!(focus.has(key)&&tile.small[i*8]===1)) continue;
    if(!Number.isFinite(tile.cx[i]))continue;
    chunks.add([Math.floor(tile.cx[i]/200),Math.floor(tile.cz[i]/200)].join(','));
  }
  for(const c of chunks){
    const [i,j]=c.split(',').map(Number);
    const list=await rapidChunk(i,j);
    for(const row of list)check(...row);
  }
}
// Fixture representing a frontage with one real POI slot and an empty (-2) frontage.
for(const sign of [false,true]){
  const index=new FrontageIndex([],0,0,200);
  const pts=[0,0,10,0,10,8,0,8], plan=index.plan(pts,[],false);
  const fc=facadeOf('retail',14,0,4,null,()=>.4);
  plan.front={face:0,first:sign?0:-1,count:sign?1:0,word:sign?0:-2,indices:[]};
  const kit=new BuildingKit(index,()=>false,()=>0,sign?[{type:'sign',text:'',blade:1}]:[]);
  kit.add({pts,plan,fc,base:0,top:14,flat:false,levels:4,year:0});
  const batch=kit.build();
  batch.update(new THREE.Vector3(0,2,0));
  const sh={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};
  batch.mesh.material.onBeforeCompile(sh,{});
  for (const glsl of Object.values(sh)) {
    let open=0;
    for(const token of glsl.replace(/\/\/[^\n]*/g,'').match(/[{}]/g)) {
      open+=token==='{'?1:-1;
      assert(open>=0);
    }
    assert.equal(open,0);
  }
  assert(batch.mesh.instanceMatrix.array.every(Number.isFinite));
  assert.equal(batch.mesh.geometry.attributes.aPanel.array.some(v=>v!==0 && (Math.abs(v)<=64 || v< -100)),sign);
  batch.dispose();
}
console.log(JSON.stringify(summary));
assert.equal(summary.courtyards,summary.multiRing-summary.degenerate);
assert(summary.numbered>200);
assert.equal(Object.keys(summary.bamgogae).length,8);
assert(!summary.rejected.length&&!summary.overlapping.length);
writeFileSync('refs/city-review/buildings-geometry.json',JSON.stringify(summary,null,2)+'\n');
