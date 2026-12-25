// Sample the local 5 m grid inside OSM water polygons only. Preserve islands and approaches.
// build.py --bridges supplies the new axes. A standalone run refreshes the existing survey.
import fs from 'node:fs';
import zlib from 'node:zlib';
const idx=new Map(),cache=new Map();
function h(x,z) {
  const i=Math.floor(x/1000),j=Math.floor(z/1000),k=i+'_'+j;
  if(!idx.has(k)){
    const b=zlib.gunzipSync(fs.readFileSync('public/seoul-ground/'+k+'.bin')),n=b.readUInt16LE(6),off=b.readFloatLE(20),q=b.readFloatLE(24),a=[];
    for(let l=0,r=0;l<n;l++){let t=r+=b.readInt16LE(32+2*l*n);for(let m=0;m<n;m++){if(m)t+=b.readInt16LE(32+2*(l*n+m));a.push(off+t*q)}}
    idx.set(k,a)
  }
  return idx.get(k)[Math.round((x-i*1000)/5)+201*Math.round((z-j*1000)/5)];
}
function inside(x,z,f){let r=false;for(let i=0,j=f.length-2;i<f.length;j=i,i+=2){if((f[i+1]>z)!=(f[j+1]>z)&&x<(f[j]-f[i])*(z-f[i+1])/(f[j+1]-f[i+1])+f[i])r=!r}return r}
async function water(x,z){
 const i=Math.floor(x/200),j=Math.floor(z/200),k=i+'_'+j;
 if(!cache.has(k)){
   const response=await fetch('http://localhost:3847/api/seoul/chunk?cx='+i+'&cz='+j);
   if(!response.ok)throw Error('Seoul chunk '+k+' HTTP '+response.status);
   const r=await response.json();
   cache.set(k,(r?.a??[]).filter(a=>a[0]==='water'));
 }
 return cache.get(k).some(a=>inside(x,z,a[1][0])&&!a[1].slice(1).some(f=>inside(x,z,f)))
}

const file='public/seoul-landmarks/bridges.json';
const specs=JSON.parse(fs.readFileSync(process.argv.includes('--stdin')?0:file));
for (const spec of specs){
  const {key,x,z,axis:[s,o,d,w,L]}=spec;
  const scale=1/Math.hypot(s,1),p=(a,u)=>[x+(s*a+u+o+a*d)*scale,z+(a-s*(u+o+a*d))*scale];
  const samples=[];
  for(let a=-L;a<=L;a+=10)for(const u of [-80,80]){
    const point=p(a,u);
    if(await water(...point))samples.push(h(...point));
  }
  if(samples.length<10)throw Error(key+' river survey failed');
  samples.sort((a,b)=>a-b);
  // 수면 = 관리 수위 (terrain-river data/seoul/ground/river/bridge-levels.json, 2026-12-14). 없으면 옛 방식 (물 안 땅 35 % — 강바닥을 낮춘 뒤에는 4 m 낮다)
  const managed=fs.existsSync('data/seoul/ground/river/bridge-levels.json')?JSON.parse(fs.readFileSync('data/seoul/ground/river/bridge-levels.json','utf8')).levels?.[key]:undefined;
  const level=managed??Number(samples[Math.floor(samples.length*.35)].toFixed(2));
  const runs=[];
  const extent=Math.ceil((L+380)/5),cx=Math.round(x/5),cz=Math.round(z/5);
  for(let j=cz-extent;j<=cz+extent;j++){
    let run;
    for(let i=cx-extent;i<=cx+extent;i++){
      const dx=i*5-x,dz=j*5-z,a=(s*dx+dz)*scale,u=(dx-s*dz)*scale-o-a*d;
      if(Math.abs(a)>L+265||Math.abs(u)>w+55)continue;
      let wet=true;
      for(const [v,t] of [[0,0],[-4,-4],[-4,4],[4,-4],[4,4]]){
        if(!await water(5*i+v,5*j+t)){wet=false;break}
      }
      if(!wet)continue;
      if(run&&run[2]===i-1)run[2]=i;
      else {run=[j,i,i];runs.push(run)}
    }
  }
  if(!runs.length)throw Error(key+' empty river');
  spec.river={level,runs};
  console.log(key,level,runs.length,runs.reduce((n,[,a,b])=>n+b-a+1,0),'wet cells');
}
fs.writeFileSync(file,JSON.stringify(specs));
