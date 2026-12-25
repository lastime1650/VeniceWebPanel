/** City-wide decoder, anchor, road, walking edge and canopy envelope checks.
 * Windows PowerShell: use RENDER_LANE=batch with scripts/render/render-lock.mjs.
 * No browser or graphics context. All inputs are read-only and local.
 */
import './runtime.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {gzipSync} from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
const read=p=>JSON.parse(fs.readFileSync(p));
const dir='../../../src/character/world/seoul/';
const output='refs/residence/city/grove-check.json';
function save(file,x){
  fs.writeFileSync(file+'.tmp',JSON.stringify(x,null,2));
  fs.renameSync(file+'.tmp',file);
}
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).replace(/^\//,'').split('?')[0]);
  assert.ok(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const {estateGardenIn,estateGardenStatus,applyEstateSurface,estateGardenField,updateEstateGarden}=await import(dir+'estateGarden.ts');
const {courtBlock}=await import(dir+'estateCourtPlan.ts');
const {courtRootConflict}=await import(dir+'estateCourtSoil.ts');
const {estatePlayBlocked,estatePlayReady,estatePlayStatus}=await import(dir+'estatePlay.ts');
const {gardenAnnexBlocked,gardenApproachBlocked,gardenHardscapeIn}=await import(dir+'estateGardenAnnex.ts');
const {CityBlocks}=await import(dir+'cityBlocks.ts');
const {groveTwigs}=await import(dir+'groveTwigs.ts');
const {growing,crownFamily}=await import(dir+'groveGrowth.ts');
const {loadTree,formAsset}=await import(dir+'treeModels.ts');
const {residentialTreeGeometry}=await import(dir+'groveTrees.ts');
const {addUnderstory}=await import(dir+'estateGardenPlants.ts');
const {shootsReady}=await import(dir+'estateGardenShoots.ts');
const hash=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
const modelKeys=['zelkova','pine','ginkgo','metasequoia','chestnut'];
await estatePlayReady();
assert.ok(!estatePlayStatus().errors&&estatePlayStatus().total>=5483);
const renderOnly=process.argv.includes('--assets');
const q={publicKey:null,tiles:0,requested:0,live:0,vertices:0,common:0,mismatches:0,walks:0,cuts:0,ends:0,
  unpaired:0,trees:0,bushes:0,forms:[0,0,0],source:[0,0,0,0,0],plantDuplicates:0,groundChanged:0,
  protectedHits:{play:0,gate:0,approach:0,annex:0,soil:0},shadeChanged:0,maxShadeChange:0,
  invalidShapes:0,maxNormalizedRadius:0,maxNormalizedHeight:0,templates:{},
  broadColorMinimum:[99,99,99],broadColorMaximum:[0,0,0],treeForms:{},limbModels:{},pine:null,hide:null};
const support=[];
for(const form of [0,1,2]){
  let r=0,h=0;
  for(const high of [false,true]){
    const geo=groveTwigs(form,high);
    const p=geo.attributes.position;
    for(let j=0;j<p.count;j++){
      r=Math.max(r,Math.hypot(p.getX(j),p.getZ(j)));
      h=Math.max(h,p.getY(j));
    }
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
    for(let j=0;j<geo.index.count;j+=3){
      a.fromBufferAttribute(p,geo.index.getX(j));b.fromBufferAttribute(p,geo.index.getX(j+1)).sub(a);
      c.fromBufferAttribute(p,geo.index.getX(j+2)).sub(a);
      if(b.cross(c).lengthSq()<1e-18)q.invalidShapes++;
    }
    assert.ok(p.array.every(Number.isFinite));
    q.templates[form+(high?'-near':'-branch')]=geo.index.count/3;
    geo.dispose();
  }
  assert.ok(r<.5&&h<=1);
  support.push({r,h});
}
assert.equal(q.invalidShapes,0);
const plants=[],pineMasks={};
for(const kind of [...modelKeys,'zelkovaM','plane']){
  for(const suffix of ['', '_v1','_v2']){
    const asset=kind+suffix;
    if(!fs.existsSync('public/plant-models/'+asset+'/tree.json'))continue;
    for(const lod of kind==='pine'?[0,1]:[1]){
      const source=await loadTree(asset,lod);
      const info={sourceOutside:0,finalOutside:0,leafAreaBefore:0,leafAreaAfter:0,vertices:0,triangles:0,crown:source.crown};
      const p0=new THREE.Vector3(),p1=new THREE.Vector3(),p2=new THREE.Vector3();
      const surface=g=>{
        let area=0;
        for(let j=0;j<g.index.count;j+=3){
          const a=g.attributes.position;
          p0.fromBufferAttribute(a,g.index.getX(j));
          p1.fromBufferAttribute(a,g.index.getX(j+1)).sub(p0);
          p2.fromBufferAttribute(a,g.index.getX(j+2)).sub(p0);
          area+=.5*p1.cross(p2).length();
        }
        return area;
      };
      for(const {geo,leaves} of source.parts){
        const orig=geo.attributes.position;
        const before=hash(orig.array);
        const local=residentialTreeGeometry(geo,kind,source.crown*.5,leaves);
        const pos=local.attributes.position;
        assert.equal(before,hash(orig.array));
        assert.equal(geo.index,local.index);assert.equal(geo.attributes.uv,local.attributes.uv);
        assert.equal(geo.userData.shared,true);assert.equal(local.userData.shared,true);
        if(leaves){info.leafAreaBefore=surface(geo);info.leafAreaAfter=surface(local);}
        if(leaves&&kind==='pine'){
          const pack=p=>[...p.array].map((v,i)=>v/(i%3===1?source.height:source.crown));
          pineMasks[lod]={previous:pack(orig),current:pack(pos),
            uv:[...geo.attributes.uv.array],faces:[...geo.index.array]};
        }
        for(let j=0;j<pos.count;j++){
          if(Math.hypot(orig.getX(j),orig.getZ(j))>source.crown*.5+1e-5)info.sourceOutside++;
          if(Math.hypot(pos.getX(j),pos.getZ(j))>source.crown*.5+1e-5)info.finalOutside++;
          assert.equal(pos.getY(j),orig.getY(j));
        }
        info.vertices+=pos.count;info.triangles+=local.index.count/3;
      }
      assert.equal(info.finalOutside,0);
      assert.ok(info.leafAreaAfter>0);
      q.limbModels[asset+'-'+lod]=info;
    }
  }
  if(modelKeys.includes(kind))plants.push({x:3+plants.length*9,z:3,h:6.2,d:4.25,form:modelKeys.indexOf(kind),source:3});
}
const session=new THREE.Group();
const pine=(await loadTree('pine',0)).parts.find(p=>p.leaves).mat;
const originalTint=pine.color.getHex(),alpha=pine.alphaTest;
estateGardenField(session,{x0:0,z0:0,edits:[],walks:[],terminals:[],plants},()=>0,()=>false);
await new Promise(resolve=>setImmediate(resolve));
const child=session.children.filter(o=>o.name==='estate-grove')[1].getObjectByName('tree0:leaves');
assert.ok(child&&child.material!==pine);
assert.equal(child.material.alphaTest,.27);
assert.ok(child.material.vertexColors&&child.geometry.attributes.color);
assert.equal(pine.alphaTest,alpha);assert.equal(originalTint,pine.color.getHex());
q.pine={alpha,applied:child.material.alphaTest,sourceUnchanged:true};
const near=new THREE.Group();
const items=Array.from({length:87},(_,k)=>{
  const x=k%10,z=Math.floor(k/10);
  return {x,z,y:0,d:1.28,h:[.31,.5,.83][k%3],ry:k*1.75,source:3,form:5};
});
addUnderstory(near,items,()=>0);
const eye=new THREE.Vector3(4,1.56,4);
updateEstateGarden(near,eye);
await loadTree('shrub_04',1);
await new Promise(r=>setImmediate(r));
assert.ok(shootsReady());updateEstateGarden(near,eye);
const shots=near.children.filter(v=>v.visible).map(v=>[v.name,v.count,v.geometry.index.count/3]);
assert.ok(shots.length>=8);
updateEstateGarden(near,new THREE.Vector3(0,0,420));
assert.ok(near.children.every(v=>!v.visible));
q.hide={layers:shots,hidden:near.children.length};
// A single stem across a walking/flight transition. Verify that the
// frame-space rib contraction is finished before the CPU drops its mesh.
const transit=new THREE.Group(),camera=new THREE.Vector3();
addUnderstory(transit,[items[0]],()=>0);
const transition={samples:0,discontinuity:0,noBase:0,collapsed:0,largestLaunch:0};
for(const direction of [1,-1]){
  let previous=0;
  for(let k=0;k<=232;k++){
    const d=direction===1?1+k*.125:30-k*.125;
    camera.set(0,1.58,d);
    updateEstateGarden(transit,camera);
    if(!transit.getObjectByName('estate-shrub-branches')?.visible)transition.noBase++;
    const blade=transit.getObjectByName('estate-shrub-leaves');
    const radius=Math.hypot(1.598,d);
    const fraction=1-THREE.MathUtils.smoothstep(radius,17.3,22.72);
    if(!blade?.visible&&fraction>1e-5)transition.discontinuity++;
    if(blade?.visible&&fraction===0)transition.collapsed++;
    if(k>0)transition.largestLaunch=Math.max(transition.largestLaunch,Math.abs(fraction-previous));
    previous=fraction;transition.samples++;
  }
}
const blade=transit.getObjectByName('estate-shrub-leaves');
const program={vertexShader:THREE.ShaderLib.standard.vertexShader};
blade.material.onBeforeCompile(program);
assert.ok(program.vertexShader.includes('smoothstep(17.3, 22.72, groveD)'));
const spine=blade.geometry.attributes.groveSpine;
assert.equal(spine.count,blade.geometry.attributes.position.count);
for(let k=0;k<spine.count;k+=2){
  for(const reader of ['getX','getY','getZ'])assert.equal(spine[reader](k),spine[reader](k+1));
}
assert.equal(transition.noBase+transition.discontinuity,0);
q.transition=transition;
if(renderOnly){
  console.log(q.pine,q.templates,q.hide);process.exit(0);
}
const fp='refs/residence/city/grove-pine.json.gz';
fs.writeFileSync(fp+'.tmp',gzipSync(JSON.stringify(pineMasks)));fs.renameSync(fp+'.tmp',fp);
const blocks=new CityBlocks(),base='public/seoul-estate-garden/';
const manifest=read(base+'index.json');
q.publicKey=manifest.key;
const prior=read('refs/residence/garden-runtime.json');
const edges=new Map(),walks=new Set();
function toggle(x,z,a,b){
  const k=[x+','+z,a+','+b].sort().join('/');
  if(walks.has(k))walks.delete(k);
  else walks.add(k);
}
for(const key of manifest.tiles){
  if(os.freemem()<850*1024*1024)throw Error('Low memory before '+key+'; source unchanged, rerun when free');
  const [i,j]=key.split('_').map(Number);q.tiles++;
  const group=await Promise.all(Array.from({length:25},(_,n)=>estateGardenIn(5*i+n%5,5*j+Math.floor(n/5))));
  for(const c of group){
    q.requested++;
    if(!c)continue;
    q.live++;
    const pixels=await blocks.vertices(c.x0,c.z0);assert.ok(pixels);
    const raw=pixels.slice(),permitHard=gardenHardscapeIn(c.x0,c.z0);
    applyEstateSurface(pixels,c);
    const word=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.length/4);
    for(let k=0;k<c.edits.length;k+=2){
      const id=c.edits[k],value=c.edits[k+1],u=id%81,v=Math.floor(id/81);
      assert.ok(id>=0&&id<81*81);
      q.vertices++;
      const x=c.x0+u*2.5,z=c.z0+v*2.5;
      const current=word[id],before=Math.max(raw[id*4+3],value>>>24);
      if((current>>>24)!==before){
        q.shadeChanged++;
        q.maxShadeChange=Math.max(q.maxShadeChange,(current>>>24)-before);
        assert.ok((value&255)>138&&((value>>>8)&255)<59&&(current>>>24)>before);
      }
      const hard=permitHard&&(gardenAnnexBlocked(x,z,.36,0)||gardenApproachBlocked(x,z,.36));
      if(!hard){
        const opacity=((value>>>16)&255)/255;
        const cover=value&255,pave=(value>>8)&255;
        const old=[Math.round(raw[id*4]*(1-opacity)+cover*opacity),
          Math.round(raw[id*4+1]*(1-opacity*pave/240)),Math.round(raw[id*4+2]*(1-opacity)+pave*opacity)];
        if(old.some((n,c)=>n!==pixels[id*4+c]))q.groundChanged++;
      }
      if(!(u%80)||!(v%80)){
        const id=x+','+z;
        const last=edges.get(id);
        if(last){
          last.count++;
          if(last.word!==word[c.edits[k]]||last.value!==value)q.mismatches++;
        }else edges.set(id,{word:current,value,count:1,expected:(!(u%80)&&!(v%80))?4:2});
      }
    }
    for(let k=0;k<c.terminals.length;k+=4){
      toggle(...c.terminals.slice(k,k+4));q.ends++;
    }
    for(let k=0;k<c.walks.length;k+=6){
      q.walks++;
      for(let a=0;a<3;a++){
        const start=k+2*a,end=k+2*((a+1)%3);
        const x=c.walks[start],z=c.walks[start+1],u=c.walks[end],v=c.walks[end+1];
        if((x===u&&!(x%200))||(z===v&&!(z%200))){toggle(x,z,u,v);q.cuts++;}
      }
    }
    const markers=new Set();
    for(const t of c.plants){
      const {x,z,d,h,form,source}=t,r=d*.5;
      const key=x+','+z;
      if(markers.has(key))q.plantDuplicates++;
      markers.add(key);
      assert.ok(x>=c.x0&&x<c.x0+200&&z>=c.z0&&z<c.z0+200);
      if(estatePlayBlocked(x,z,Math.min(.45,r)))q.protectedHits.play++;
      if(courtRootConflict(x,z,r))q.protectedHits.soil++;
      if(courtBlock(x,z,r,true))q.protectedHits.gate++;
      if(gardenAnnexBlocked(x,z,r+.14,h))q.protectedHits.annex++;
      if(gardenApproachBlocked(x,z,r+.14))q.protectedHits.approach++;
      q.source[source]++;
      if(form<5){
        const id=formAsset(modelKeys[form],x,z);
        q.treeForms[id]=(q.treeForms[id]??0)+1;q.trees++;
      }else{
        q.bushes++;
        const item={...t,y:0,ry:Math.atan2(Math.sin(x*19.23+z*3.83),Math.cos(z*17.44-x*11.59))};
        const shape=crownFamily(item);q.forms[shape]++;
        const f=growing(item,shape),basis=support[shape];
        const radial=basis.r*Math.max(f.wide,f.depth);
        const top=basis.h*f.high+basis.r*Math.hypot(f.tiltX,f.tiltZ);
        assert.ok(radial<=.5&&top<=1);
        q.maxNormalizedHeight=Math.max(top,q.maxNormalizedHeight);
        q.maxNormalizedRadius=Math.max(radial,q.maxNormalizedRadius);
        for(const [i,v]of [f.red,f.green,f.blue].entries()){
          q.broadColorMinimum[i]=Math.min(v,q.broadColorMinimum[i]);
          q.broadColorMaximum[i]=Math.max(v,q.broadColorMaximum[i]);
        }
      }
    }
  }
}
q.unpaired=walks.size;
for(const t of edges.values())assert.equal(t.count,t.expected);
q.common=edges.size;
assert.equal(q.groundChanged+q.mismatches+q.unpaired+q.plantDuplicates,0);
assert.equal(q.trees,prior.stream.trees);assert.equal(q.bushes,prior.stream.shrubs);
assert.equal(q.walks,prior.stream.walkTriangles);assert.equal(q.common,prior.stream.sharedVertices);
assert.equal(q.requested,prior.stream.chunks);
assert.equal(estateGardenStatus().errors,0);
q.decoder=estateGardenStatus();
q.surface=blocks.status();blocks.dispose();
q.notes='Counts precede runtime filters. protectedHits includes separate, overlapping exclusions. Projection bounds use the nominal crown diameter D and planted height H.';
save(output,q);
const {limbModels,treeForms,...counts}=q;
console.log(counts);
