/** Ground, 200 m ownership and envelope tests for existing planted slopes.
 * Calls the actual scene assembly and both near instance emitters. */
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
const file='refs/residence/city/grove-contact.json';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>new Response(fs.readFileSync('public'+url.split('?')[0]));
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const dir='../../../src/character/world/seoul/';
const {gardenVerge}=await import(dir+'estateGardenVerge.ts');
const {streetPlants}=await import(dir+'estateGardenVergeData.ts');
const {Rods}=await import(dir+'estateGardenKit.ts');
const {groveFringe}=await import(dir+'groveFringe.ts');
const {lowShoots,shootsReady}=await import(dir+'estateGardenShoots.ts');
const {loadTree}=await import(dir+'treeModels.ts');
const {planeH}=await import(dir+'hdRoads.ts');
const H=(x,z)=>planeH(ground,x,z);
const prior=JSON.parse(fs.readFileSync('refs/residence/garden-verge-runtime.json')).summary;
const final={profiles:{},counts:{},note:'Each shrub independently tested at 1.6 m eye height. Counts are contacts, not simultaneous draws.'};
const merge=(ob,field)=>ob[field]=(ob[field]??0)+1;
const matrix=new THREE.Matrix4(),eye=new THREE.Vector3();
const reference=new THREE.Group(),fringe={},shots=[{},{}];
lowShoots(reference,shots,[{x:0,y:0,z:0,d:1,h:.44,form:5,ry:0,source:3}],()=>0,eye,true);
await loadTree('shrub_04',1);await new Promise(r=>setImmediate(r));
assert.ok(shootsReady());
const envelopes=new WeakMap();
function envelope(g){
  let p=envelopes.get(g);if(p)return p;
  let r=0,y=1e6,top=-1e6;
  const a=g.getAttribute('position');
  for(let i=0;i<a.count;i++){
    r=Math.max(r,Math.hypot(a.getX(i),a.getZ(i)));
    y=Math.min(y,a.getY(i));top=Math.max(top,a.getY(i));
  }
  p={r,y,top};envelopes.set(g,p);return p;
}
function terrain(visible){
  // Independently intersect the actual float32 ground vertices, without
  // using the interpolation closure passed to the instance generator.
  const buckets=new Map();
  for(const o of visible.children){
    if(!/-(soil|grass|turf|lawn)$/.test(o.name))continue;
    const a=o.geometry.getAttribute('position');
    for(let k=0;k<a.count;k+=3){
      const x=a.getX(k),z=a.getZ(k),y=a.getY(k);
      const ux=a.getX(k+1)-x,uz=a.getZ(k+1)-z,uy=a.getY(k+1)-y;
      const vx=a.getX(k+2)-x,vz=a.getZ(k+2)-z,vy=a.getY(k+2)-y;
      const det=ux*vz-vx*uz;
      if(Math.abs(det)<1e-8)continue;
      for(let i=Math.floor(x+Math.min(0,ux,vx));i<=x+Math.max(0,ux,vx);i++)
        for(let j=Math.floor(z+Math.min(0,uz,vz));j<=z+Math.max(0,uz,vz);j++){
          const key=i*65536+j;
          if(!buckets.has(key))buckets.set(key,[]);
          buckets.get(key).push({x,z,y,ux,uz,uy,vx,vz,vy,det});
        }
    }
  }
  return (x,z,y)=>{
    let nearest=Infinity;
    for(const q of buckets.get(Math.floor(x)*65536+Math.floor(z))??[]){
      const a=((x-q.x)*q.vz-(z-q.z)*q.vx)/q.det,b=((z-q.z)*q.ux-(x-q.x)*q.uz)/q.det;
      if(a<-.003||b<-.003||a+b>1.003)continue;
      const delta=y-q.y-a*q.uy-b*q.vy;
      if(Math.abs(delta)<Math.abs(nearest))nearest=delta;
    }
    assert.ok(Number.isFinite(nearest),[x,z,y].join(','));
    return nearest;
  };
}
for(const [key,source]of Object.entries(streetPlants)){
  const [x,z]=key.split(',').map(Number);
  for(const n of new Set(source.map(row=>row[0]))){
    // Isolate one observed site. No source file writes, restore after call.
    const group=new THREE.Group(),rows=[],trees={};
    streetPlants[key]=source.filter(r=>r[0]===n);
    try{gardenVerge(group,x,z,H,rows,trees,new Rods(),new Rods(),()=>false);}
    finally{streetPlants[key]=source;}
    const grade=terrain(group);
    const stats=final.profiles[n]??={trees:0,shrubs:0,fringe:0,shoots:0,
      clearRadius:1,minCover:1,maximumError:0,unsupported:0};
    stats.trees+=Object.values(trees).flat().length;
    stats.shrubs+=rows.length;
    for(const t of rows){
      const bed=t.support(t.x,t.z);
      assert.ok(Number.isFinite(bed),n);
      stats.maximumError=Math.max(stats.maximumError,Math.abs(grade(t.x,t.z,bed)));
      eye.set(t.x,t.y+1.6,t.z);
      groveFringe(reference,fringe,[t],H,eye,0);
      lowShoots(reference,shots,[t],H,eye,true);
      for(const im of reference.children){
        if(!im.visible)continue;
        const grass=im.name.endsWith('grass'),shape=envelope(im.geometry);
        for(let k=0;k<im.count;k++){
          im.getMatrixAt(k,matrix);
          const a=matrix.elements;
          assert.ok(a.every(Number.isFinite));
          const radius=shape.r*Math.hypot(a[0],a[2]);
          const [X,Y,Z]=a.slice(12,15);
          const side=t.d*.5-Math.hypot(X-t.x,Z-t.z)-radius;
          const low=grade(X,Z,Y)+shape.y*a[5];
          const top=t.y+t.h-(Y+shape.top*a[5]);
          if(!Number.isFinite(t.support(X,Z,Math.max(0,radius-.001))))stats.unsupported++;
          stats.clearRadius=Math.min(stats.clearRadius,side);
          stats.minCover=Math.min(stats.minCover,-low);
          assert.ok(low<0&&top>0&&side>0,[n,low,top,side].join(','));
          merge(stats,grass?'fringe':'shoots');
        }
      }
    }
  }
}
const sum=key=>Object.values(final.profiles).reduce((a,t)=>a+t[key],0);
for(const key of ['trees','shrubs','fringe','shoots','unsupported'])final.counts[key]=sum(key);
for(const [n,p]of Object.entries(final.profiles)){
  assert.equal(p.trees,prior[n].trees);
  assert.equal(p.shrubs,prior[n].shrubs);
  assert.equal(p.unsupported,0);
}
lowShoots(reference,shots,[],H,eye,false);
groveFringe(reference,fringe,[],H,eye,50);
assert.ok(reference.children.every(o=>!o.visible));
fs.writeFileSync(file+'.tmp',JSON.stringify(final,null,2));fs.renameSync(file+'.tmp',file);
console.log(final.counts);
