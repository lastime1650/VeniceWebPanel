// Keep the asset certificate for this pass separate from other groups' review folders.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
const report={files:0,bytes:0,missing:[],different:[],b18:[],bundles:[]};
function compare(sub=''){
  for(const row of fs.readdirSync(path.join('public',sub),{withFileTypes:true})){
    const name=path.posix.join(sub,row.name);
    if(row.isDirectory()){compare(name);continue}
    if(!row.isFile())throw Error('unexpected link '+name);
    const src=fs.readFileSync('public/'+name);
    report.bytes+=src.length;report.files++;
    if(!fs.existsSync('dist/'+name))report.missing.push(name);
    else if(!src.equals(fs.readFileSync('dist/'+name)))report.different.push(name);
    if(/^replica\/bld\/B18(\.lod1)?\.glb$/.test(name)){
      const data=JSON.parse(src.toString('utf8',20,20+src.readUInt32LE(12)));
      const signs=data.materials.filter(m=>m.name?.startsWith('sign:')&&m.pbrMetallicRoughness?.baseColorTexture!=null);
      report.b18.push([name,signs.length,crypto.createHash('sha256').update(src).digest('hex')]);
    }
  }
}
compare();
for(const name of fs.readdirSync('dist/assets')){
  if(name.endsWith('.js')&&fs.readFileSync('dist/assets/'+name,'utf8').includes('seoul-pavement/paint-v1.bin'))report.bundles.push(name);
}
report.sha256=crypto.createHash('sha256').update(fs.readFileSync('dist/seoul-pavement/paint-v1.bin')).digest('hex');
fs.writeFileSync('refs/pavement/assets.json',JSON.stringify(report));
console.log(JSON.stringify(report).slice(0,590));
assert(!report.missing.length&&!report.different.length&&report.bundles.length);
assert(report.b18.length===2&&report.b18.every(b=>b[1]===3));
assert.equal(report.sha256,JSON.parse(fs.readFileSync('refs/pavement/delta.json')).sha256);
