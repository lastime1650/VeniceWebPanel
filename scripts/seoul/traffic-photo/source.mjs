// Download only the CC0 surface data, never the preview renders.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const sets={blue_metal_plate:'2k',metal_plate_02:'2k',weathered_pvc_tank:'2k',rubber_tiles:'2k',concrete_wall_008:'1k',rough_linen:'1k',oak_veneer_01:'1k'};
const path='refs/traffic-photo', src=path+'/work/src';
const get=url=>execFileSync('curl.exe',['--fail','--silent','--show-error','--retry','3','-A','VeniceWeb/1.0 local PBR assets','--max-time','70',url],{maxBuffer:32*1024*1024});
const info=url=>JSON.parse(get('https://api.polyhaven.com/'+url)), md5=b=>createHash('md5').update(b).digest('hex');
const proof={license:'https://polyhaven.com/license',standard:'https://docs.polyhaven.com/en/technical-standards/textures',sources:{}};
for(const [id,res] of Object.entries(sets)){
  fs.mkdirSync(src+'/'+id,{recursive:true});
  const {authors,dimensions}=info('info/'+id),data=info('files/'+id);
  const maps={};
  for(const [file,key] of Object.entries({diff:'Diffuse',nor:'nor_gl',rough:'Rough'})){
    const {url,size,md5:hash}=data[key][res].jpg;
    if(!url.startsWith('https://dl.polyhaven.org/file/ph-assets/Textures/'))throw Error(url);
    const dst=src+'/'+id+'/'+file+'.jpg',local='public/textures/pbr/'+id+'/'+file+'.jpg';
    const source=[dst,local].find(p=>fs.existsSync(p)&&md5(fs.readFileSync(p))===hash);
    const buf=source?fs.readFileSync(source):get(url);
    if(size!==buf.length||md5(buf)!==hash)throw Error(id+'/'+key);
    if(source!==dst)fs.writeFileSync(dst,buf);
    maps[file]={url,size,md5:hash};
  }
  console.log(id,res,dimensions.map(Math.round),Object.values(maps).reduce((a,m)=>a+m.size,0));
  proof.sources[id]={page:'https://polyhaven.com/a/'+id,authors,mm:dimensions.map(Math.round),res,maps};
}
fs.writeFileSync(path+'/sources.json',JSON.stringify(proof,null,2)+'\n');
