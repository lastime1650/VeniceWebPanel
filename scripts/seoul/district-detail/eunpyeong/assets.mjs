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
const sets=JSON.parse(fs.readFileSync('dist/seoul-traffic-photo/v1/surfaces.json')).sets;
report.channels=0;
for(const [id,set] of Object.entries(sets)){
  for(const [slot,m]of Object.entries(set.maps)){
    for(const [ext,key]of [['jpg','jpeg'],['mix.ktx2','ktx2']]){
      const b=fs.readFileSync('dist/seoul-traffic-photo/v1/'+id+'/'+slot+'.'+ext);
      assert.equal(crypto.createHash('sha256').update(b).digest('hex'),m[key]);report.channels++;
      if(key==='ktx2'){
        const dfd=b.readUInt32LE(48),n=set.crop[2];
        assert.equal(b.toString('hex',0,12),'ab4b5458203230bb0d0a1a0a');
        assert.equal(b.readUInt32LE(20),n);assert.equal(b.readUInt32LE(24),n);
        assert.equal(b.readUInt32LE(40),1+Math.floor(Math.log2(n)));
        assert.equal(b[dfd+12],slot==='nor'?166:163);
        assert.equal(b[dfd+14],slot==='diff'?2:1);
      }
    }
  }
}
assert.equal(report.channels,42);
const names=['district-utility/','district-green/bonseobu','district-green/pine','district-green/seoreung','eungamSequence','bonseobu-survey','district-guide/eungam-25','/seoul-traffic-photo/v1/','trafficPhoto',...Object.keys(sets),'/seoul-traffic/','field-v1.json','guide-v1.json','trafficSection','trafficMobile','trafficFixed','trafficDome','head_ped',...Object.keys(JSON.parse(fs.readFileSync('refs/district-detail/approaches.json','utf8')))];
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
fs.writeFileSync('refs/district-detail/eunpyeong/assets.json',JSON.stringify(report));
console.log(report.files,report.bytes,'mismatches',report.missing.length,report.different.length,report.bundleMissing);
assert(!report.missing.length&&!report.different.length&&report.bundles.length&&!keys.size);
assert(report.b18.length===2&&report.b18.every(b=>b[1]===3));
