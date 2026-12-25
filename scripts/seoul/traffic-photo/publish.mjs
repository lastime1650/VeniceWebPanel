import {acquireRenderLock} from '../../render/render-lock.mjs';
import {atomicWrite} from '../../render/atomic-write.mjs';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
if(process.env.RENDER_LANE!=='public')throw Error('Use RENDER_LANE=public');
await acquireRenderLock('Seoul traffic photo surfaces');
const stage='refs/traffic-photo/work/pack/',dest='public/seoul-traffic-photo/v1/';
const manifest='surfaces.json',files=new Map();
const info=fs.readFileSync(stage+manifest),src=JSON.parse(fs.readFileSync('refs/traffic-photo/sources.json')).sources;
const sets=JSON.parse(info).sets;
if(Object.keys(sets).length!==7)throw Error('Incomplete asset pack');
for(const [id,{maps}] of Object.entries(sets)){
  for(const slot of ['diff','nor','rough']){
    const map=maps[slot];
    if(map.originalMd5!==src[id].maps[slot].md5)throw Error('Unverified '+id);
    for(const [ext,key]of [['jpg','jpeg'],['mix.ktx2','ktx2']]){
      const f=id+'/'+slot+'.'+ext,buf=fs.readFileSync(stage+f);
      if(createHash('sha256').update(buf).digest('hex')!==map[key])throw Error('Hash '+f);
      files.set(f,buf);
    }
  }
}
files.set(manifest,info);
for(const [f,buf]of files){
  if(fs.existsSync(dest+f)&&!fs.readFileSync(dest+f).equals(buf))throw Error('Use a new version for changed '+f);
}
for(const [f,buf]of files)if(!fs.existsSync(dest+f))atomicWrite(dest+f,buf);
console.log(files.size,'assets',Array.from(files.values()).reduce((n,b)=>n+b.length,0),'bytes');
