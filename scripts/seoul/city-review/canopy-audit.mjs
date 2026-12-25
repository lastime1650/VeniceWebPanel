/** Node 26. Exercise the production decoder and CPU-side placement without WebGL or a server. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

registerHooks({ resolve(specifier, context, next) {
  // The UI governor reads browser preferences and has a parameter property.
  // This audit uses loadTree() without instantiating the browser governor.
  if (specifier === '../../render/photoreal/tiers') return {
    shortCircuit: true, url: 'data:text/javascript,export const defaultTier=()=>1,initialQuality=()=>({treeVariants:true})'
  };
  if (specifier.startsWith('.') && !specifier.endsWith('.ts') && context.parentURL?.endsWith('.ts')) {
    return next(specifier + '.ts', context);
  }
  return next(specifier, context);
} });
globalThis.fetch = async url => new Response(readFileSync('public' + String(url).split('?')[0]));
THREE.TextureLoader.prototype.load = url => {
  assert.ok(existsSync('public' + url), url);
  return new THREE.Texture();
};
const { canopyIn, canopyStatus, canopyField, decodeCrowns } = await import('../../../src/character/world/seoul/canopy.ts');
const { lawnField, updateLawn } = await import('../../../src/character/world/seoul/canopyGrass.ts');
const { loadTree } = await import('../../../src/character/world/seoul/treeModels.ts');
const { CityBlocks } = await import('../../../src/character/world/seoul/cityBlocks.ts');

const manifest = JSON.parse(readFileSync('public/seoul-canopy/index.json'));
const streamed = { count: 0, crests: 0, shoulders: 0, chunks: 0, nonempty: 0, maxCount: 0 };
for (const name of manifest.tiles) {
  const [i,j] = name.split('_').map(Number);
  const groups = await Promise.all(Array.from({length:25}, (_,k) => canopyIn(i*5 + k%5, j*5 + Math.floor(k/5))));
  for (const [k,group] of groups.entries()) {
    streamed.chunks++;
    if (group.length) streamed.nonempty++;
    streamed.maxCount = Math.max(streamed.maxCount,group.length);
    for (const t of group) {
      assert.equal(Math.floor(t.x/200), i*5 + k%5);
      assert.equal(Math.floor(t.z/200), j*5 + Math.floor(k/5));
      assert.equal(t.x - Math.floor(t.x), .5);
      assert.equal(t.z - Math.floor(t.z), .5);
      if (t.shoulder) streamed.shoulders++; else streamed.crests++;
      streamed.count++;
    }
  }
}
assert.equal(streamed.count, manifest.count);
assert.equal(streamed.crests, manifest.summits);
assert.equal(streamed.shoulders, manifest.shoulders);
assert.deepEqual(canopyStatus(), {loaded:manifest.tiles.length,errors:0,cached:32});
const first = manifest.tiles[0];
const raw = gunzipSync(readFileSync('public/seoul-canopy/' + manifest.key + '/' + first + '.bin'));
assert.throws(() => decodeCrowns(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),100,100));
assert.throws(() => decodeCrowns(new ArrayBuffer(15),0,0));
assert.deepEqual(await canopyIn(9999,9999),[]);

const barks = {};
for (const kind of ['zelkova','zelkovaM','plane','ginkgo','chestnut','pine','metasequoia']) {
  for (const lod of [0,1]) {
    const a = await loadTree(kind,lod);
    const bark = a.parts.find(q=>!q.leaves), leaves = a.parts.find(q=>q.leaves);
    assert.equal(bark.mat.map.wrapT, THREE.RepeatWrapping);
    assert.equal(bark.mat.normalMap.wrapT, THREE.RepeatWrapping);
    assert.equal(leaves.mat.map.wrapT, THREE.ClampToEdgeWrapping);
    const p = bark.geo.attributes.position, uv = bark.geo.attributes.uv, set = new Set();
    for (let k=0;k<p.count;k++) if (p.getY(k)<1.55) {
      assert.ok(Number.isFinite(uv.getY(k)));
      set.add(Math.round(uv.getY(k)*100));
    }
    assert.ok(set.size>=2, kind);
    barks[kind + lod] = set.size;
  }
}

const sites = {};
const blocks = new CityBlocks();
let rootsChecked = 0;
for (const [name,x,z,r] of [['apt',-2190,-1190,180],['helio',-690,555,250],['city',-12109,-7067,170],['b18',-7170,2010,185]]) {
  let crowns=0, crests=0, lawnCells=0, nearTufts=0, maxTufts=0, point;
  for (let i=Math.floor((x-r)/200);i<=Math.floor((x+r)/200);i++) for(let j=Math.floor((z-r)/200);j<=Math.floor((z+r)/200);j++) {
    const x0=i*200,z0=j*200;
    const ts=await canopyIn(i,j);
    for (const t of ts) if (Math.max(Math.abs(t.x-x),Math.abs(t.z-z))<r) {
      crowns++;
      if (!t.shoulder) crests++;
    }
    const s=await blocks.vertices(x0,z0);
    assert.equal(s?.length,81*81*4);
    for (let p=0;p<81*81;p++) if (Math.max(Math.abs(x0+p%81*2.5-x),Math.abs(z0+Math.floor(p/81)*2.5-z))>r) s[4*p]=0;
    const H=(a,b)=>(a-x0)*.06-(b-z0)*.03;
    if (ts.length && rootsChecked < 8) {
      const q=new THREE.Group(), geom=new THREE.BufferGeometry(), coords=[];
      for (let id=0;id<81*81;id++) {
        const a=x0+id%81*2.5,b=z0+Math.floor(id/81)*2.5;
        coords.push(a,H(a,b)-.02,b);
      }
      geom.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
      const earth=new THREE.Mesh(geom);earth.name='land-earth';q.add(earth);
      const t=ts[0];
      assert.equal(canopyField(q,ts,()=>999,(a,b)=>a!==t.x||b!==t.z),1);
      assert.equal(q.userData.canopy.rejected,ts.length-1);
      await new Promise(resolve=>setImmediate(resolve));
      const cards=q.getObjectByName('treeImpostor');
      assert.equal(cards?.count,1);
      const m=new THREE.Matrix4();cards.getMatrixAt(0,m);
      const origin=new THREE.Vector3().setFromMatrixPosition(m);
      assert.equal(origin.x,t.x);
      assert.equal(origin.z,t.z);
      assert.ok(Math.abs(origin.y-H(t.x,t.z)+.18)<.001);
      assert.equal(cards.geometry.attributes.position.count,6);
      rootsChecked++;
    }
    const g=new THREE.Group();
    lawnCells+=lawnField(g,x0,z0,s,H,()=>false);
    const camera=new THREE.Vector3(x,H(x,z)+1.7,z);
    updateLawn(g,camera);
    nearTufts+=g.children[0]?.count ?? 0;
    for (let px=x0+20;px<x0+200;px+=40) for (let pz=z0+20;pz<z0+200;pz+=40) {
      camera.set(px,H(px,pz)+1.7,pz);
      updateLawn(g,camera);
      const m=g.children[0];
      if (!m) continue;
      assert.ok(m.count<=8192);
      if (m.count>maxTufts) {maxTufts=m.count;point=[px,pz];}
      const mat=new THREE.Matrix4();
      for (let k=0;k<m.count;k+=43) {
        m.getMatrixAt(k,mat);
        const q=new THREE.Vector3().setFromMatrixPosition(mat);
        assert.ok(Math.abs(q.y-H(q.x,q.z)+.02)<.001);
        assert.ok(q.distanceTo(camera)<32);
      }
    }
    updateLawn(g,new THREE.Vector3(x0+100,100,z0+100));
    assert.equal(g.children.length,0);
    const denied=new THREE.Group();
    lawnField(denied,x0,z0,s,H,()=>true);
    updateLawn(denied,new THREE.Vector3(x0+100,1.7,z0+100));
    assert.equal(denied.children.length,0);
  }
  sites[name]={x,z,r,crowns,crests,lawnCells,nearTufts,maxTufts,point};
}
assert.equal(blocks.status().failures,0);
assert.equal(rootsChecked,8);
const report={version:manifest.key,streamed,barks,rootsChecked,sites,
  note:'Local files, mocked texture load and browser preferences. Grass counts before runtime collisions. Height/culling use a synthetic slope, with surveyed grass weights.'};
const to='refs/city-review/canopy/runtime.json';
writeFileSync(to+'.tmp',JSON.stringify(report,null,2));
renameSync(to+'.tmp',to);
console.log(JSON.stringify(report));
