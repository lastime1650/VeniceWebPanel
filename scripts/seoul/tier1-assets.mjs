// Run after npm.cmd run build. Compare each published asset with the output byte for byte.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const residence=process.argv.includes('--residence');
const streetReview=residence||process.argv.includes('--street');
const review = streetReview || process.argv.includes('--review');
const tier4 = review || process.argv.includes('--tier4'), tier3 = tier4 || process.argv.includes('--tier3'), tier2 = process.argv.includes('--tier2');
const root = residence ? 'refs/residence' : streetReview ? 'refs/street-review' : review ? 'refs/city-review' : tier4 ? 'refs/tier4' : tier3 ? 'refs/tier3' : tier2 ? 'refs/tier2' : 'refs/tier1';
const result = { files:0, bytes:0, missing:[], differ:[], glbPairs:0, streetErrors:[], replica:[], bundles:[] };
const list = dir=>fs.readdirSync(dir,{withFileTypes:true});
function check(rel='') {
  for(const e of list(path.join('public',rel))){
    const key = path.posix.join(rel,e.name);
    if (e.isDirectory()) {check(key); continue;}
    if (!e.isFile()) throw Error('Unexpected link '+key);
    const pub = fs.readFileSync('public/'+key);
    result.files++;
    result.bytes += pub.length;
    if(!fs.existsSync('dist/'+key)) result.missing.push(key);
    else if(!pub.equals(fs.readFileSync('dist/'+key))) result.differ.push(key);
    if(/^replica\/bld\/B18(\.lod1)?\.glb$/.test(key)){
      const data = JSON.parse(pub.toString('utf8',20,20+pub.readUInt32LE(12)));
      const signs = data.materials.filter(m=>m.name?.startsWith('sign:'));
      result.replica.push({key,bytes:pub.length,sha256:createHash('sha256').update(pub).digest('hex'),
        embeddedSigns:signs.filter(m=>m.pbrMetallicRoughness?.baseColorTexture!=null).length});
    }
  }
}
check();
if (residence) {
  const expected=JSON.parse(fs.readFileSync(root+'/models/checked.json','utf8'));
  result.residence=[];
  for(const name of ['ricenz','jangseung']){
    const key='replica/bld/residence/'+name+'.glb';
    const reference=fs.readFileSync(root+'/models/'+name+'.glb');
    const info=JSON.parse(reference.toString('utf8',20,20+reference.readUInt32LE(12)));
    const same=fs.existsSync('public/'+key)&&reference.equals(fs.readFileSync('public/'+key))
      &&fs.existsSync('dist/'+key)&&reference.equals(fs.readFileSync('dist/'+key));
    const meshes=info.meshes.reduce((n,m)=>n+m.primitives.length,0);
    result.residence.push({key,same,meshes,bytes:reference.length,sha256:createHash('sha256').update(reference).digest('hex')});
    if(!same||meshes!==expected[name]?.meshes)process.exitCode=1;
  }
}
const street = 'public/seoul-street/';
const models = dir=>fs.readdirSync(dir).filter(n=>n.endsWith('.glb'));
for(const name of new Set([...models(street),...models(street+'models')])){
  const a=street+name,b=street+'models/'+name;
  if(!fs.existsSync(a)||!fs.existsSync(b)||!fs.readFileSync(a).equals(fs.readFileSync(b)))result.streetErrors.push(name);
  else result.glbPairs++;
}
for(const e of list('dist/assets')){
  if(e.name.endsWith('.js')&&fs.readFileSync('dist/assets/'+e.name,'utf8').includes(streetReview?'hd-naruteo-':review?'seoul-cover/':tier4?'seoul-infrastructure/':tier3?'seoul-landscape/':tier2?'seoul-landmark-':'seoul-building-details'))result.bundles.push(e.name);
}
fs.mkdirSync(root,{recursive:true});
fs.writeFileSync(root+'/assets.json',JSON.stringify(result,null,2));
console.log(result);
if(result.missing.length || result.differ.length || result.streetErrors.length || !result.glbPairs || result.replica.length!==2 || !result.bundles.length)process.exitCode=1;
if (tier3) {
  const reference=JSON.parse(fs.readFileSync('refs/tier2/assets.json','utf8'));
  if (reference.glbPairs!==result.glbPairs || result.replica.some(r=>
    r.embeddedSigns!==3 || reference.replica.find(a=>a.key===r.key)?.sha256!==r.sha256))
    throw Error('B18 or street model inventory changed since Tier 2');
}
