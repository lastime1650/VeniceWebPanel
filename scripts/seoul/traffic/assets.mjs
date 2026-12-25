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
const names=['/seoul-traffic/','field-v1.json','guide-v1.json','trafficSection','trafficMobile','trafficFixed','trafficDome','head_ped'];
const keys=new Set(names);
for(const name of fs.readdirSync('dist/assets')){
  if(!name.endsWith('.js'))continue;
  const src=fs.readFileSync('dist/assets/'+name,'utf8');
  assert(!src.includes('SYN-SEOUL-'),name);
  if(names.some(k=>src.includes(k))){
    report.bundles.push(name);
    for(const key of names)if(src.includes(key))keys.delete(key);
  }
}
report.bundleMissing=[...keys];
const pkg=JSON.parse(fs.readFileSync('refs/traffic/checks.json')).package;
report.traffic={};
for(const [file,sha]of Object.entries(pkg)){
  const buf=fs.readFileSync('dist/seoul-traffic/'+file);
  const hash=crypto.createHash('sha256').update(buf).digest('hex');
  assert.equal(hash,sha,file);report.traffic[file]=hash;
}
fs.writeFileSync('refs/traffic/assets.json',JSON.stringify(report));
console.log(report.files,report.bytes,'mismatches',report.missing.length,report.different.length,report.bundleMissing);
assert(!report.missing.length&&!report.different.length&&report.bundles.length&&!keys.size);
assert(report.b18.length===2&&report.b18.every(b=>b[1]===3));
