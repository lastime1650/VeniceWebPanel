// Compare the decoded screenshots. Read-only, full frame including background and credits.
// MAE describes repeatability between builds. It does not measure realism.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root='refs/traffic-photo/';
function rgb(tag,key){
 const src=root+tag+'/'+key+'.png',png=fs.readFileSync(src);
 assert.equal(png.readUInt32BE(16),1280);
 assert.equal(png.readUInt32BE(20),760);
 const data=execFileSync('ffmpeg.exe',['-v','error','-threads','1','-i',src,'-pix_fmt','rgb24','-f','rawvideo','-frames:v','1','pipe:1'],{maxBuffer:1280*760*4});
 assert.equal(data.length,1280*760*3);return data;
}
function delta(a,b){
 let sum=0,over=0;const hist=new Uint32Array(256);
 for(let i=0;i<a.length;i++){
    const d=Math.abs(a[i]-b[i]);hist[d]++;sum+=d;if(d>10)over++;
 }
 let n=0,p99=0;
 for(;p99<256;p99++){n+=hist[p99];if(n>=a.length*.99)break}
 return {mae:+(sum/a.length).toFixed(5),p99,pctOver10:+(100*over/a.length).toFixed(4)};
}
const list=fs.readdirSync(root+'before').filter(p=>p.endsWith('.png')).map(p=>p.slice(0,-4));
assert.equal(list.length,34);
const records=[];
for(const key of list){
 const dev=rgb('final',key),dist=rgb('dist',key),before=rgb('before',key);
 records.push({key,devDist:delta(dev,dist),beforeDist:delta(before,dist)});
}
function summary(k){
 const sorted=[...records].sort((a,b)=>a[k].mae-b[k].mae);
 return {medianMae:+((sorted[16][k].mae+sorted[17][k].mae)/2).toFixed(5),
   largest:sorted.at(-1).key,maxMae:sorted.at(-1)[k].mae};
}
const totals={devDist:summary('devDist'),beforeDist:summary('beforeDist')};
fs.writeFileSync(root+'pixels.json',JSON.stringify({totals,records},null,2));
console.log(JSON.stringify(totals));
