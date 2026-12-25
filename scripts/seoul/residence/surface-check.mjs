// Test the live facade router, generated GLSL defines, uniforms and triangle ranges.
// Browser captures exercise the actual D3D compiler and pixel shading separately.
import './runtime.mjs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {facadeMaterial,facadeGroups,facadeProgram}=await import('../../../src/character/world/seoul/facade.ts');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
THREE.ImageLoader.prototype.load=()=>({});
const context=new Proxy({measureText(){return {width:123}},createLinearGradient(){return context}},
  {get(o,n){return o[n]??(()=>{})}});
globalThis.document={createElement:()=>({getContext:()=>context})};
const modes={street:[[0,4],[-5,2]],apartment:[[0,1],[-11,1],[-90,1]],
  survey:[[-22,2],[-39,1]],witness:[[-40,1],[-80,5]],deck:[[-81,1],[-88,1]],imun:[[-120,1],[-137,4],[-139,1]]};
const rows=Object.entries(modes).flatMap(([s,rs])=>rs.map(r=>[...r,s]));
for(const [code,style,mode]of rows)assert.equal(facadeProgram(code,style),mode);
const scope={texture:new THREE.Texture(),extent:new THREE.Vector4(1,2,3,4)};
const base=facadeMaterial('plaster',2.4,[.8,1.45],null,'street',scope);
const results={modes:{},triangles:0,groups:0,disposals:0};
const materials=new Set();
for(const count of [rows.length,22558]){
  const g=new THREE.BufferGeometry(),txt=new THREE.BufferAttribute(new Float32Array(count*12),4);
  const fac=txt.clone();
  for(let i=0;i<count*3;i++){
    const [code,style]=rows[Math.floor(i/3)%rows.length];
    txt.setX(i,code);fac.setX(i,style);
  }
  g.setAttribute('aTxt',txt);g.setAttribute('aFac',fac);
  const m=facadeGroups(g,base);
  assert.equal(m.length,Object.keys(modes).length);
  assert.equal(g.index.array.BYTES_PER_ELEMENT,count*3>65535?4:2);
  const seen=new Set();
  for(const {start,count:n,materialIndex:j} of g.groups){
    const v=m[j],mode=Object.keys(modes)[j];
    assert(v.customProgramCacheKey().endsWith('-'+mode));
    const sh={...THREE.ShaderLib.standard,uniforms:{}};
    v.onBeforeCompile(sh,{});
    assert.equal(sh.uniforms.uRoofs.value,scope.texture);
    assert.equal(sh.uniforms.uRoofSteps.value,13);
    assert.equal(sh.uniforms.uRoofExtent.value,scope.extent);
    const flags=[...sh.fragmentShader.matchAll(/^#define ESTATE_(\w+) 1$/gm)].map(a=>a[1]);
    assert.deepEqual(flags,mode==='street'?[]:mode==='apartment'?['APARTMENT']:mode==='survey'?['OBSERVED']:[mode.toUpperCase(),'OBSERVED']);
    results.modes[mode]=flags;
    assert.equal(start%3,0);assert.equal(n%3,0);
    for(let i=start;i<start+n;i++){
      const a=g.index.getX(i);
      assert.equal(facadeProgram(txt.getX(a),fac.getX(a)),mode);
      assert.equal(a%3,i%3);
      assert(a>=0&&a<count*3);
      seen.add(a);
    }
    materials.add(v);results.triangles+=n/3;results.groups++;
  }
  assert.equal(seen.size,count*3);g.dispose();
}
for(const m of materials)m.addEventListener('dispose',()=>results.disposals++);
base.dispose();
assert.equal(results.disposals,Object.keys(modes).length);
fs.writeFileSync('refs/residence/surface-check.json',JSON.stringify(results,null,2)+'\n');
console.log(results);
