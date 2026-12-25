import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { atomicWrite } from '../../render/atomic-write.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';
if(process.env.RENDER_LANE!=='public')throw Error('Use the public lane');
await acquireRenderLock('Seoul traffic records and signs');
const root='refs/traffic/work/',dir='public/seoul-traffic/';
const read=p=>JSON.parse(fs.readFileSync(p)),sha=d=>crypto.createHash('sha256').update(d).digest('hex');
const atlas=read(root+'atlas.json'),field=read(root+'field.json');
const guide=read(root+'guide.json');
const accepted=read('refs/traffic/guide-check.json').rows.filter(r=>r[4]&&['g','b','J','T','B'].includes(r[3]));
assert.deepEqual(Object.keys(guide).sort(),accepted.map(row=>row[1]).sort());
assert(accepted.length>0&&accepted.every(r=>guide[r[1]].layout===r[3]));
const doc=read('refs/traffic/audit.json');
assert.equal(field.base,read('public/seoul-hdroads/index.json').base);
const items=Object.values(field.tiles).flatMap(t=>Object.entries(t.signs));
assert.equal(items.length,doc.signs.approved);
const solo=Object.values(field.tiles).flatMap(t=>t.posts);
assert.equal(solo.length,doc.standalone.candidates);
for(const [x,z,heading,code]of solo)assert(atlas.cells[code]&&[x,z,heading].every(Number.isFinite));
for(const [id,c]of items)assert(atlas.cells[c],id);
assert.equal(new Set(items.map(r=>r[0])).size,items.length);
assert.equal(Object.values(field.tiles).reduce((p,t)=>p+t.cameras.length,0),doc.cameras.approved);
const backup='backup/rendering-traffic-20261215-2137/public/seoul-traffic/';
for(const d of [dir,backup])fs.mkdirSync(d,{recursive:true});
function commit(name,bytes){
  const p=dir+name;
  if(fs.existsSync(p)){
    const m=fs.statSync(p).mtimeMs,original=fs.readFileSync(p);
    if(sha(original)===sha(bytes))return;
    const f=backup+sha(original)+'-'+name;
    if(!fs.existsSync(f))fs.writeFileSync(f,original,{flag:'wx'});
    assert.equal(m,fs.statSync(p).mtimeMs);
  }
  atomicWrite(p,bytes);
  assert.equal(sha(fs.readFileSync(p)),sha(bytes));
}
for(const p of atlas.pages){
  const data=fs.readFileSync(root+p.name);
  assert.equal(sha(data),p.sha);
  commit(p.name,data);
}
commit('guide-v1.json',Buffer.from(JSON.stringify(guide)));
const bytes=Buffer.from(JSON.stringify({v:1,...field,atlas}));
commit('field-v1.json',bytes);
console.log('Registered',items.length,'faces',Object.keys(atlas.cells).length,'drawings',Object.keys(guide).length,'guides',sha(bytes));
