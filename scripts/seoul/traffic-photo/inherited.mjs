// Legacy surfaces on rail, bridge, entrance and tunnel components have existing PBR sets.
// Verify without modifying or repacking the original assets.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const matches={},missing=[];
for(const id of ['concrete_floor_01','concrete_wall_003','concrete_floor_worn_001','concrete_wall_008','granite_tile','granite_tile_03','oak_veneer_01','ganges_river_pebbles']){
  const data=JSON.parse(execFileSync('curl.exe',['--fail','--silent','--show-error','--retry','3','-A','VeniceWeb/1.0 local material audit','--max-time','50','https://api.polyhaven.com/files/'+id]));
  matches[id]={page:'https://polyhaven.com/a/'+id,channels:{}};
  for(const [slot,k]of Object.entries({diff:'Diffuse',nor:'nor_gl',rough:'Rough'})){
    const set=data[k],f='public/textures/pbr/'+id+'/'+slot+'.jpg',backup='refs/materials/src/'+id+'/'+slot+'.jpg';
    const file=[f,backup].find(p=>fs.existsSync(p));
    const hash=file?createHash('md5').update(fs.readFileSync(file)).digest('hex'):null;
    const res=Object.keys(set).find(r=>set[r].jpg?.md5===hash);
    matches[id].channels[slot]={file,hash,res,url:res&&set[res].jpg.url,ktx:fs.existsSync('public/textures/pbr/'+id+'/'+slot+'.mix.ktx2')};
    if(!res)missing.push([id,slot]);
  }
}
fs.writeFileSync('refs/traffic-photo/inherited.json',JSON.stringify({matches,missing},null,2));
console.log(Object.keys(matches).length,'retained sets, unmatched:',missing);
