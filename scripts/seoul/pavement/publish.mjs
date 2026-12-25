import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
import {acquireRenderLock} from '../../render/render-lock.mjs';
if(process.env.RENDER_LANE!=='public')throw Error('Use the public lane');
await acquireRenderLock('Seoul HD paint overlay');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const root='public/seoul-hdroads/';
const ix=json(root+'index.json'),stock=json('refs/pavement/stock.json');
const bytes=fs.readFileSync('refs/pavement/work/paint-v1.bin');
const patch=JSON.parse(zlib.gunzipSync(bytes));
assert.equal(sha(bytes),json('refs/pavement/delta.json').sha256);
assert.equal(ix.base,stock.base);assert.equal(patch.base,ix.base);assert.equal(patch.builtAt,ix.builtAt);
assert.equal(Object.keys(ix.tiles).length,Object.keys(stock.tiles).length);
for(const k in ix.tiles){
  assert.equal(stock.tiles[k][0],sha(fs.readFileSync(root+k+'.bin')),k);
  if(patch.tiles[k])assert.deepEqual(patch.tiles[k].n,stock.tiles[k].slice(1));
}
const p='public/seoul-pavement/paint-v1.bin';
fs.mkdirSync('public/seoul-pavement',{recursive:true});
if(fs.existsSync(p)){
  const prev=fs.statSync(p).mtimeMs;
  const file=fs.readFileSync(p);
  if(sha(file)!==sha(bytes)){
    fs.writeFileSync('backup/rendering-pavement-20261215-2021/'+sha(file)+'.bin',file);
    assert.equal(prev,fs.statSync(p).mtimeMs);
    atomicWrite(p,bytes);
  }
} else atomicWrite(p,bytes);
assert.equal(sha(bytes),sha(fs.readFileSync(p)));
console.log('Survey tiles checked',Object.keys(ix.tiles).length,'correction tiles',Object.keys(patch.tiles).length,bytes.length);
