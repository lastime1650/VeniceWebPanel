/**
 * GPU-free geometry audit. Compiles the same Three.js chunk functions in memory.
 * Skip the remote PBR loader and the optional shrub scan fetch only. The
 * geometry, LOD selection, household foliage code and plant transforms run.
 */
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const THREE = require('three');
const root = 'src/character/world/seoul';
const bundle = await build({
  stdin: { contents: `export * from './districtGreen'; export * as survey from './districtGreenSurvey'; export * from './districtGreenSeoreung'; export * from './districtGreenHospital'; export {loadTree} from './treeModels'; export {treeMaterials} from './trees';`,
    resolveDir: root, loader: 'ts' },
  bundle: true, platform:'node', format:'cjs', external:['three'], write:false,
  plugins:[{ name:'offline', setup(b) {
    b.onResolve({filter:/\/realism$/}, () => ({ path:'pbr', namespace:'offline' }));
    b.onResolve({filter:/\/photoreal\/tiers$/}, () => ({ path:'quality', namespace:'offline' }));
    b.onLoad({namespace:'offline',filter:/.*/}, ({path}) => ({ contents:path==='quality'
      ? "export function defaultTier(){return 'desktop'} export function initialQuality(){return {treeVariants:true}}"
      : "import * as T from 'three'; export const worldMapped=m=>m; export function pbrMaterial(){ return new T.MeshStandardMaterial(); }",
      resolveDir:root }));
    // Observe plant positions before the renderer culls distant instances.
    b.onLoad({filter:/estateGardenPlants\.ts$/}, ({path}) => ({
      loader:'ts', contents:fs.readFileSync(path,'utf8').replace('const box=new THREE.Box3()',
        'g.userData.samples=items; const box=new THREE.Box3()') }));
  }}]
});
const module = {exports:{}};
new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,require);
const {survey,buildDistrictGreen,updateDistrictGreen,districtTree,districtCrown,districtIslandTrees} = module.exports;
const {X,Z,street,pines,outlines,equipment} = survey;
const H = (x,z) => (x-X)*.027+(z-Z)*.051+3;
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
globalThis.fetch=async(url)=>{
  assert.match(url,/^\/plant-models\/ginkgo(?:_v[12])?\/(?:tree\.json|lod[01]\.bin)$/);
  return new Response(fs.readFileSync('public'+url));
};
const trunk = [], tiles=[], samples=[], cells=new Map();
for (let i=-2; i<=1; i++) for (let j=-2; j<=1; j++) {
  const x0=X+200*i,z0=Z+200*j,g=new THREE.Group();
  trunk.push(...districtIslandTrees(x0,z0,200));
  cells.set([x0,z0].join(','),g);
}
const blocked = (x,z,pad) => trunk.some(t => Math.hypot(t.x-x,t.z-z)<.35+pad);
for (const [name,g] of cells) {
  const [x0,z0]=name.split(',').map(Number);
  for (let rep=0; rep<2; rep++) buildDistrictGreen(g,x0,z0,200,H,blocked);
  if (!g.children.length) continue;
  assert.equal(g.children.length,1);
  const group=g.children[0], {ids,shrubs}=group.userData.districtGreen;
  assert.equal(group.userData.samples.length,shrubs);
  const vertices=group.children.map(child => {
    const attrs=child.geometry.attributes;
    for (const attr of Object.values(attrs)) assert.ok(attr.array.every(Number.isFinite));
    const p=attrs.position, count=p.count;
    let area=0;
    for(let i=0; i<count; i++) {
      const a=p.getX(i),b=p.getZ(i),c=p.getY(i);
      assert.ok(a>=x0 && b>=z0 && a<x0+200 && b<z0+200);
      const lift=c-H(a,b);
      if (child.name.endsWith('/soil')) {
        assert.ok(Math.abs(lift-.334) < .0002);
        if (i%3===0) {
          const det=(p.getX(i+1)-a)*(p.getZ(i+2)-b)-(p.getX(i+2)-a)*(p.getZ(i+1)-b);
          assert.ok(det<.0001);
          area-=det*.5;
        }
      } else assert.ok(lift>.233 && lift<.378);
    }
    return {name:child.name,triangles:count/3,area};
  });
  for (const item of group.userData.samples) {
    assert.ok(Number.isFinite(item.y) && item.support(item.x,item.z,item.d*.5)===item.y);
    samples.push([item.x,item.z,item.d,item.h]);
  }
  const camera=new THREE.Vector3(X-11,5,Z-84);
  updateDistrictGreen(g,camera);
  const visible=()=>group.children.filter(c=>c.isInstancedMesh && c.visible).reduce((n,c)=>n+c.count,0);
  assert.equal(visible(),shrubs);
  updateDistrictGreen(g,camera.set(X,10,Z-410));
  assert.equal(visible(),0);
  updateDistrictGreen(g,camera.set(X+3,6,Z-79));
  assert.equal(visible(),shrubs);
  tiles.push({name,ids,shrubs,vertices});
}
assert.equal(tiles.length,2);
assert.deepEqual(tiles.flatMap(t=>t.ids).sort(),[0,1,2]);
assert.equal(trunk.length,pines.length);
assert.equal(new Set(trunk.map(t=>[t.x,t.z].join(','))).size,pines.length);
const pineMetrics=[];
const pair=module.exports.treeMaterials();
for (const n of [0,3,5]) {
  const group=new THREE.Group(), accepted=trunk.slice(0,n);
  const selected=module.exports.addDistrictPines(group,[...accepted,{x:X+1,z:Z-12,k:4}],H,pair);
  assert.equal(selected?.size??0,n);
  assert.ok(accepted.every(t=>selected.has(t)));
  assert.equal(pair[1].color.getHex(),0x626b5a);
  assert.equal(group.userData.extra?.mats.length??0,n?1:0);
  let total=0, triangles=0;
  for (const field of group.children) {
    const mesh=field.children[0], box=field.userData.crownBox;
    const leaf=mesh.material[1];
    assert.equal(pair[0],mesh.material[0]);
    assert.equal(leaf.map,pair[1].map);
    assert.equal(leaf,group.userData.extra.mats[0]);
    assert.notEqual(leaf,pair[1]);
    assert.equal(leaf.vertexColors,false);
    assert.deepEqual(leaf.color.toArray(),[.88,1.56,.96]);
    assert.ok(mesh.geometry.userData.shared && mesh.geometry.groups.length===2);
    assert.ok(box.cy>box.H0*.65 && box.hy>0 && box.cy+box.hy<=box.H0+.0001);
    total+=mesh.count;
    triangles+=mesh.count*(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
    const matrix=new THREE.Matrix4();
    for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix);
      const t=field.userData.fieldTrees[i];
      assert.ok(Math.abs(matrix.elements[13]-H(t.x,t.z)-.205)<.001);
      assert.ok(Math.abs(matrix.elements[5]*box.H0-t.h)<.001);
    }
  }
  assert.equal(total,n);
  pineMetrics.push({trees:total,variants:group.children.length,triangles});
}
for (const [u,v,h,cw] of pines) assert.deepEqual(districtCrown(X+u,Z+v),{h,cw});
for (const [a,b,x,z,h,cw] of street) {
  assert.deepEqual(districtTree(a,b),[x,z]);
  assert.equal(districtTree(a+.1,b),undefined);
  assert.deepEqual(districtCrown(x,z),h ? {h,cw}:undefined);
}
const {seoreung,hedges}=module.exports;
const fieldGroup=new THREE.Group(), ginkgo=street.slice(0,3).map(([,,x,z])=>({x,z,k:1}));
const raised=module.exports.addDistrictPines(fieldGroup,ginkgo,H,pair);
assert.equal(raised.size,2);
assert.equal(fieldGroup.userData.extra,undefined);
assert.ok(!raised.has(ginkgo[2]));
await new Promise(resolve=>setImmediate(resolve));
const pruning=[];
for (const field of fieldGroup.children) {
  const t=field.userData.fieldTrees[0], asset=field.name.slice(6);
  for (let lod=0;lod<2;lod++) {
    const base=await module.exports.loadTree(asset,lod);
    const orig=base.parts.find(p=>p.name==='leaves').geo;
    const crown=field.getObjectByName('tree'+lod+':leaves').geometry;
    const bark=field.getObjectByName('tree'+lod+':branches').geometry;
    assert.notEqual(crown,orig);
    assert.equal(orig.userData.shared,true);
    assert.equal(crown.userData.shared,false);
    assert.ok(Math.abs(bark.boundingBox.min.y)<.001);
    const scale=t.h/field.userData.crownBox.H0;
    const before=orig.boundingBox.min.y*scale-.26,after=crown.boundingBox.min.y*scale-.26;
    const topShift=(crown.boundingBox.max.y-orig.boundingBox.max.y)*scale;
    assert.ok(before<.9 && after>2.6 && Math.abs(topShift)<.05);
    pruning.push({x:t.x,z:t.z,asset,lod,before,after,topShift});
  }
}
assert.equal(pruning.length,4);
const near=new THREE.Group();
for(const [a,b,x,z,h,cw] of seoreung) {
  assert.deepEqual(districtTree(a,b),[x,z]);
  assert.deepEqual(districtCrown(x,z),h?{h,cw}:undefined);
}
for(let i=0;i<2;i++) buildDistrictGreen(near,-17000,-11400,200,H,()=>false);
assert.equal(near.children.length,1);
const {hospitalRim,hospitalSeats,hospitalTrees,atHospital}=module.exports;
const seats=hospitalSeats.map(([s,d,w])=>[[-1,-1],[-1,1],[1,1],[1,-1]].map(([i,j])=>atHospital(s+i*(w*.5+.026),d+j*.427)));
const {samples:allShrubs,districtGreen}=near.children[0].userData;
const roadHedges=allShrubs.slice(0,districtGreen.curb).map(t=>[t.x,t.z,t.d]);
const bedPlants=allShrubs.slice(districtGreen.curb).map(t=>[t.x,t.z,t.d]);
const hospitalGroup=new THREE.Group();
const small=districtIslandTrees(-17000,-11400,200);
assert.equal(small.length,5);
assert.equal(module.exports.addDistrictPines(hospitalGroup, small,H,pair).size,5);
assert.equal(hospitalGroup.children.reduce((n,f)=>n+f.children[0].count,0),5);
assert.ok(bedPlants.length);
assert.ok(allShrubs.every(t=>Number.isFinite(t.y)));
assert.ok(roadHedges.length);
process.stdout.write(JSON.stringify({X,Z,street,pines,outlines,equipment,trunk,tiles,samples,pineMetrics,
  seoreung,hedges,roadHedges,pruning,hospitalRim,seats,hospitalTrees,bedPlants}));
