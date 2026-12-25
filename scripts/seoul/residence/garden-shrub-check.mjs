/** Validate the actual source scan and every shrub aspect class on the active SCG1 keys. */
import './runtime.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.matchMedia=()=>({matches:false});
globalThis.fetch=async url=>new Response(fs.readFileSync('public'+url.split('?')[0]));
THREE.TextureLoader.prototype.load=url=>{assert.ok(fs.existsSync('public'+url));return new THREE.Texture()};
const dir='../../../src/character/world/seoul/';
const {addUnderstory,shrubShape,updateEstateGarden}=await import(dir+'estateGardenPlants.ts');
const {shootsReady}=await import(dir+'estateGardenShoots.ts');
const {loadTree}=await import(dir+'treeModels.ts');
const root='public/seoul-estate-garden/';
const manifest=JSON.parse(fs.readFileSync(root+'index.json','utf8'));
const files=manifest.tiles.map(key=>path.join(root,manifest.key,key+'.bin'));
const ipark=JSON.parse(fs.readFileSync('refs/residence/garden-ipark.json','utf8'));
files.push(path.join(root,'ipark-'+ipark.key+'.bin'));
const report={fileCount:files.length,crowns:[0,0,0],mappedHedges:0,mappedFlowers:0,scenes:[],scanTriangles:[],
  excess:0,basePlaneError:0,degenerate:0,hiddenAway:0,maxNearShoots:0,sharedMaterials:0,sharedGeometry:0};
const examples={};
for(const file of files){
  const raw=zlib.gunzipSync(fs.readFileSync(file));
  const n=raw.readUInt32LE(12),end=32+8*(n+raw.readUInt32LE(16));
  for(let off=32+n*8;off<end;off+=8){
    const form=raw[off+6];
    if(form===6){report.mappedHedges++;continue;}
    if(form===7){report.mappedFlowers++;continue;}
    if(form!==5)continue;
    const t={form,d:raw[off+5]/10,h:raw[off+4]/10,source:raw[off+7]};
    const k=shrubShape(t);report.crowns[k]++;
    examples[t.d+'-'+t.h]=t;
  }
}
assert.ok(report.crowns.every(n=>n>0));
const sample=Object.values(examples);
const unique=new Set(),materials=new Set(),M=new THREE.Matrix4(),v=new THREE.Vector3();
let i=0;
for(const slope of [0,.14,-.25]){
  const H=(x,z)=>slope*(x+z*.47);
  const items=sample.map((t,i)=>{
    const x=2.31*(i%9),z=2.27*Math.floor(i/9);
    return {...t,x,z,y:H(x,z),ry:i*2.1};
  });
  const g=new THREE.Group();
  addUnderstory(g,items,H);
  const stats={slope,instances:0,triangles:0,moves:0};
  for(let step=0;step<items.length;step+=6){
    const t=items[step],cam=new THREE.Vector3(t.x,t.y+1.46,t.z);
    updateEstateGarden(g,cam);
    if(!i++){
      await loadTree('shrub_04',1);
      await new Promise(resolve=>setImmediate(resolve));
      assert.ok(shootsReady());
      updateEstateGarden(g,cam);
    }
    let shoots=0;
    for(const mesh of g.children){
      if(!mesh.visible)continue;
      assert.ok(mesh.geometry.userData.shared);
      const attr=mesh.geometry.getAttribute('position'),index=mesh.geometry.getIndex();
      if(!unique.has(mesh.geometry)){
        unique.add(mesh.geometry);materials.add(mesh.material);
        assert.ok(attr.array.every(Number.isFinite));
        if(!mesh.name.includes('shoots')){
          const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
          for(let k=0;k<index.count;k+=3){
            a.fromBufferAttribute(attr,index.getX(k));
            b.fromBufferAttribute(attr,index.getX(k+1)).sub(a);
            c.fromBufferAttribute(attr,index.getX(k+2)).sub(a);
            if(b.cross(c).lengthSq()<1e-18)report.degenerate++;
          }
          for(let j=0;j<attr.count;j++)report.excess=Math.max(report.excess,Math.hypot(attr.getX(j),attr.getZ(j))-.5,attr.getY(j)-1);
        }else report.scanTriangles.push(index.count/3);
      }
      if(!mesh.name.includes('shoots'))continue;
      shoots+=mesh.count;
      stats.triangles+=mesh.count*index.count/3;
      for(let k=0;k<mesh.count;k++){
        mesh.getMatrixAt(k,M);
        const x=M.elements[12],z=M.elements[14];
        report.basePlaneError=Math.max(report.basePlaneError,Math.abs(H(x,z)-M.elements[13]-.028));
        const match=items.find(q=>Math.hypot(x-q.x,z-q.z)<q.d*.5);
        assert.ok(match);
        for(let j=0;j<attr.count;j++){
          v.fromBufferAttribute(attr,j).applyMatrix4(M);
          report.excess=Math.max(report.excess,Math.hypot(v.x-match.x,v.z-match.z)-match.d*.5,v.y-match.y-match.h);
        }
      }
    }
    stats.instances+=shoots;stats.moves++;
    assert.ok(shoots>0);
    report.maxNearShoots=Math.max(report.maxNearShoots,shoots);
    updateEstateGarden(g,new THREE.Vector3(500,500,500));
    assert.ok(g.children.every(m=>!m.visible));
    report.hiddenAway++;
  }
  report.scenes.push(stats);
}
report.sharedMaterials=materials.size;report.sharedGeometry=unique.size;
report.aspectSamples=sample.length;
assert.equal(report.degenerate,0);
assert.ok(report.excess<.00001&&report.basePlaneError<.00001);
assert.ok(report.maxNearShoots<=68);
assert.equal(report.sharedMaterials,4);
assert.equal(report.sharedGeometry,8);
assert.deepEqual(report.scanTriangles.sort((a,b)=>a-b),[1489,3694]);
const dst='refs/residence/garden-shrub-check.json';
fs.writeFileSync(dst+'.tmp',JSON.stringify(report,null,2));
fs.renameSync(dst+'.tmp',dst);
console.log(report);
