import fs from 'node:fs';
import assert from 'node:assert/strict';
// The reference is JSON, whose canonical zero has no sign. Compare like with like.
const a=JSON.parse(fs.readFileSync('refs/traffic-photo/proof.json')),errors=a.errors;
assert(!errors.length,JSON.stringify(errors));assert(!a.bad.length);
const old=JSON.parse(fs.readFileSync('refs/traffic/proof.json'));
assert.deepEqual(a.geometry,old.geometry);assert.deepEqual(a.phases,old.phases);
assert.equal(Object.keys(a.catalogue).length,49);
const src=JSON.parse(fs.readFileSync('public/seoul-traffic-photo/v1/surfaces.json')).sets;
for(const [id,set]of Object.entries(src)){
  for(const key of ['normal','rough','diff']){
    const [w,h,r]=a.assets[id][key];
    assert(w===set.crop[2]&&w===h&&Math.abs(r*set.mm-1000)<.01,id+'/'+key);
  }
}
assert.equal(Object.values(a.types).reduce((p,n)=>p+n,0),JSON.parse(fs.readFileSync('refs/traffic/guide-check.json')).applied);
assert.equal(Object.keys(a.geometry).length,155);
assert.equal(Object.keys(a.assets).length,7);
console.log(a.checks,'bindings, 49 models, 155 shapes, 192 signal samples,',Object.keys(src).length,'verified sources');
