import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const dir='../../../src/character/world/seoul/';
const local='refs/residence/';
const json=name=>JSON.parse(fs.readFileSync(name,'utf8'));
const dry=process.argv.includes('--stage');
globalThis.matchMedia=()=>({matches:false});
const meta=json(local+'play-counts.json');
const packed=dry?local+'play-packed.bin':'public/seoul-estate-play/'+meta.key+'.bin';
globalThis.fetch=async url=>{
  const key=String(url).split('?')[0];
  if(dry&&key==='/seoul-estate-play/index.json')return Response.json({key:meta.key,count:meta.installed,version:1});
  const p=dry&&key.startsWith('/seoul-estate-play/')?packed:'public'+key;
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=(url)=>{
  assert.ok(fs.existsSync('public'+url),url);
  return new THREE.Texture();
};
const {estatePlayReady,estatePlayBlocked,estatePlayStatus,addEstatePlay}=await import(dir+'estatePlayStore.ts');
const {playEnvelope,PlayHardware}=await import(dir+'estatePlayHardware.ts');
const {hdCovers,hdStreetField,planeH}=await import(dir+'hdRoads.ts');
const H=(x,z)=>planeH(ground,x,z);
await estatePlayReady();
const stats=estatePlayStatus();
assert.equal(stats.errors,0);
assert.equal(stats.total,meta.installed);
const result={key:meta.key,stats,envelopes:{},covered:0,adjacent:0,controls:[],count:0,denied:0,equipment:0};
const lookup=new Set(),rows=JSON.parse(zlib.gunzipSync(fs.readFileSync(packed)));
// The packed counts still describe the source. Keep an independent total
// for the 60/135 field correction that is applied before scene conflicts.
const corrected=rows.filter(([, ,items,source])=>source===3&&items.some(a=>a[0]===9&&Math.abs(a[1]+3906.25)<.1));
assert.equal(corrected.length,1);
assert.deepEqual(corrected[0][2].map(a=>a[0]),[9,4,5,6]);
result.envelopes[11]=playEnvelope(11);
assert.ok(result.envelopes[11].r<2.15);
for(const [k,v]of Object.entries(meta.equipment)){
  const envelope=playEnvelope(+k);
  result.envelopes[k]=envelope;
  assert.ok(envelope.lo<.06&&envelope.hi>0);
  result.equipment+=v;
}
let i=0;
for(const [floor,path,items] of rows){
  const coords=floor[0],xx=coords.filter((_,j)=>j%2===0),zz=coords.filter((_,j)=>j%2===1);
  const x0=Math.floor((Math.min(...xx)+Math.max(...xx))/400)*200;
  const z0=Math.floor((Math.min(...zz)+Math.max(...zz))/400)*200;
  for(const [kind,x,z,a,s,r] of items){
    assert.ok(result.envelopes[kind].r*s<r,kind+' '+r);
    assert.ok(estatePlayBlocked(x,z,.1),x+','+z);
    result.covered++;
    if(kind>=9||i%240===0)lookup.add(x0+','+z0);
  }
  i++;
  for(const part of [floor,path])for(const ring of part)for(let j=0;j<ring.length;j+=2){
    const x=ring[j],z=ring[j+1];
    assert.ok(estatePlayBlocked(x,z,.02));
    if(x<x0||x>=x0+200||z<z0||z>=z0+200)result.adjacent++;
  }
}
assert.equal(result.covered,result.equipment);
result.observedCorrection={points:[60,135],removed:[4,6],replacement:[5,11],candidates:result.equipment-2};
// Differential check on actual, rotated template vertices. A foot at either
// side of the local x axis must follow grade identically. Roofs must not tilt.
const supports={vertices:0,level:0,maxErrorM:0};
const ramp=(x,z)=>x*.139-z*.083;
for(const kind of Object.keys(result.envelopes).map(Number)){
  function shape(H){
    const parts=new PlayHardware(),group=new THREE.Group();
    parts.add([kind,0,0,1.074,1,4],H,1);
    parts.put(group);
    return group.children[0].geometry.getAttribute('position');
  }
  const a=shape(()=>0),b=shape(ramp);
  const prior=supports.vertices;
  for(let j=0;j<a.count;j++){
    const y=a.getY(j)-.148;
    if(y<=.000001)supports.vertices++;
    if(y>=.44)supports.level++;
    const lift=ramp(a.getX(j),a.getZ(j))*(1-Math.max(0,Math.min(1,y/.44)));
    supports.maxErrorM=Math.max(supports.maxErrorM,Math.abs(b.getY(j)-a.getY(j)-lift));
  }
  assert.ok(supports.vertices>prior,kind+' base');
}
assert.ok(supports.maxErrorM<.000002,JSON.stringify(supports));
result.supports=supports;
let verified=0;
for(const k of lookup){
  const [x,z]=k.split(',').map(Number);
  const field=await hdStreetField(x,z);
  const g=new THREE.Group();
  addEstatePlay(g,x,z,H,(u,v,p)=>hdCovers(field,u,v,p));
  const counts=g.userData.estatePlay;
  assert.ok(counts,k);
  verified+=counts.verified;
  let tris=0,maxLift=0;
  for(const o of g.children){
    if(!o.isMesh)continue;
    const p=o.geometry.getAttribute('position');
    assert.ok(p.array.every(Number.isFinite),k);
    tris+=(o.geometry.index?.count??p.count)/3*(o.count??1);
    if(!o.name.match(/-mat|-access|-earth/))continue;
    for(let t=0;t<p.count;t++){
      const expected=o.name.endsWith('access')?.232:.148;
      const delta=p.getY(t)-H(p.getX(t),p.getZ(t));
      maxLift=Math.max(maxLift,Math.min(Math.abs(delta-expected),Math.abs(delta+.26)));
    }
  }
  result.count+=counts.items;
  result.denied+=counts.skipped;
  result.controls.push({x,z,tris,maxLift,...counts});
}
assert.equal(verified,2);
const target=local+'play-'+(dry?'stage':'runtime')+'.json';
fs.writeFileSync(target+'.tmp',JSON.stringify(result,null,2));
fs.renameSync(target+'.tmp',target);
console.log(stats,result.covered,result.adjacent,result.count,result.denied,verified,Math.max(...result.controls.map(c=>c.maxLift)));
