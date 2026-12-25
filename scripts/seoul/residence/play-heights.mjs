import fs from 'node:fs';
import zlib from 'node:zlib';
const history=new Map();
function heights(name){
  const source='public/seoul-ground/'+name+'.bin';
  if(!fs.existsSync(source))return null;
  const raw=zlib.gunzipSync(fs.readFileSync(source));
  const n=raw.readUInt16LE(6),ox=raw.readInt32LE(12),oz=raw.readInt32LE(16),step=raw.readFloatLE(8);
  const h=[],q=raw.readFloatLE(24),base=raw.readFloatLE(20);
  let start=0;
  for(let j=0;j<n;j++){
    start+=raw.readInt16LE(32+2*j*n);
    let v=start;h.push(base+v*q);
    for(let i=1;i<n;i++){v+=raw.readInt16LE(32+2*(j*n+i));h.push(base+v*q);}
  }
  return (x,z)=>{
    const xi=(x-ox)/step,zi=(z-oz)/step,i=Math.floor(xi),j=Math.floor(zi),k=i+j*n;
    const u=xi-i,v=zi-j;
    if(u===0&&v===0)return h[k];
    return u+v<=1?h[k]+(h[k+1]-h[k])*u+(h[k+n]-h[k])*v:h[k+n+1]+(h[k+n]-h[k+n+1])*(1-u)+(h[k+1]-h[k+n+1])*(1-v);
  };
}
export function ground(x,z){
  const name=Math.floor(x/1000)+'_'+Math.floor(z/1000);
  if(!history.has(name)){
    history.set(name,heights(name));
    while(history.size>60)history.delete(history.keys().next().value);
  }
  const a=history.get(name);
  return a?a(x,z):NaN;
}
