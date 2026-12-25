// Generate scalar modulation maps from co-registered CC0 channels. No procedural noise,
// overlays, baked lighting, site imagery or colours from the original paint.
// The cropped samples exclude the source object's joins, seams and raised tank ribs.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const base='refs/traffic-photo/',dir=base+'work/',sets=JSON.parse(fs.readFileSync(base+'sources.json')).sources;
const {encodeToKTX2}=await import(pathToFileURL(path.resolve('tools/ktx/node_modules/ktx2-encoder/dist/node/index.js')).href)
  .catch(()=>import(pathToFileURL(path.resolve('tools/ktx/node_modules/ktx2-encoder/dist/index.mjs')).href));
const spec={
  // x, y, side, overlap, sRGB stddev, linear roughness stddev, normal xy gain
  blue_metal_plate:  [658,564,768,56,10,29,1],
  metal_plate_02:    [504,407,384,36,15,32,1],
  weathered_pvc_tank:[713,677,256,20, 6,19,1],
  rubber_tiles:      [561,340,384,32, 9,26,1],
  concrete_wall_008: [0,0,1024,0,17,26,1],
  rough_linen:       [0,0,960,64,19,25,1],
  oak_veneer_01:     [0,0,1024,0,15,22,1]
};
const input=(file,args,buf)=>execFileSync(file,args,{input:buf,maxBuffer:128*1024*1024});
const hash=(data,alg='sha256')=>createHash(alg).update(data).digest('hex');
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),byte=v=>clamp(Math.round(v),0,255);
function sample(source,id,slot){
  const [x,y,n,seam,albedoSD,roughSD,gain]=spec[id];
  const raw=input('python',['-I','tools/ktx/decode.py'],source),w=raw.readUInt32LE(0),h=raw.readUInt32LE(4);
  if(x+n+seam>w||y+n+seam>h||(w!==h&&id!=='rough_linen')||w!==1024*parseInt(sets[id].res))throw Error('size '+id);
  // Overlap only at cut edges, and in exactly the same coordinates in all channels.
  const ramp=i=>{if(i>=seam)return 1;const a=i/seam;return a*a*(3-2*a)};
  const out=Buffer.alloc(n*n*4,255),f=new Float32Array(n*n);
  let avg=0,sq=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const a=ramp(i),b=ramp(j),p=8+4*((y+j)*w+x+i),u=i<seam?4*n:0,v=j<seam?4*w*n:0;
    const read=c=>(raw[p+c]*a+raw[p+u+c]*(1-a))*b+(raw[p+v+c]*a+raw[p+u+v+c]*(1-a))*(1-b);
    const k=j*n+i;
    if(slot==='nor'){
      const X=(read(0)-127.5)*gain,Y=(read(1)-127.5)*gain,Z=Math.max(1,read(2)-127.5);
      const scale=127.5/Math.hypot(X,Y,Z);
      out[4*k]=byte(127.5+X*scale);out[4*k+1]=byte(127.5+Y*scale);out[4*k+2]=byte(127.5+Z*scale);
      f[k]=Math.hypot(X,Y);
    }else f[k]=slot==='diff'?.2126*read(0)+.7152*read(1)+.0722*read(2):read(1);
    avg+=f[k];sq+=f[k]*f[k];
  }
  avg/=f.length;const sd=Math.sqrt(Math.max(0,sq/f.length-avg*avg));
  if(sd<.02)throw Error(id+' '+slot+' uniform');
  if(slot!=='nor'){
    const diff=slot==='diff',scale=Math.min(6,(diff?albedoSD:roughSD)/sd);
    for(let i=0;i<f.length;i++){
      const val=byte(clamp((diff?229:191)+(f[i]-avg)*scale,diff?172:104,254));
      out[4*i]=out[4*i+1]=out[4*i+2]=val;
    }
  }
  return {pixels:{width:n,height:n,data:new Uint8Array(out)},mm:+(sets[id].mm[0]*n/w).toFixed(2),mean:+avg.toFixed(3),sd:+sd.toFixed(3)};
}
const index={license:'CC0-1.0',source:'https://polyhaven.com/license',sets:{}};
for(const [id,s] of Object.entries(sets)){
  const folder=dir+'pack/'+id+'/';fs.mkdirSync(folder,{recursive:true});
  const meta=index.sets[id]={source:s.page,authors:s.authors,crop:spec[id].slice(0,4),maps:{}};
  for(const [slot,{md5}]of Object.entries(s.maps)){
    const src=fs.readFileSync(dir+'src/'+id+'/'+slot+'.jpg');
    if(hash(src,'md5')!==md5)throw Error('source '+id);
    const {pixels,mm,mean,sd}=sample(src,id,slot);meta.mm=mm;
    const jpg=input('ffmpeg.exe',['-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s',pixels.width+'x'+pixels.height,
      '-i','pipe:0','-frames:v','1','-pix_fmt','yuvj444p','-q:v','1','-f','mjpeg','pipe:1'],pixels.data);
    const opts={imageDecoder:async()=>pixels,generateMipmap:true,isYFlip:true,isPerceptual:slot==='diff',isNormalMap:slot==='nor',
      enableDebug:false,...slot==='nor'?{needSupercompression:true,isUASTC:true,enableRDO:true,rdoQualityLevel:1.5}:
      {needSupercompression:false,isUASTC:false,qualityLevel:204,compressionLevel:2}};
    const ktx=Buffer.from(await encodeToKTX2(new Uint8Array(jpg),opts));
    // This encoder can label non-perceptual ETC1S as sRGB. Set the DFD transfer
    // explicitly for data maps, without re-encoding the block-compressed payload.
    const dfd=ktx.readUInt32LE(48);
    if(ktx.readUInt32LE(52)<28||ktx[dfd+12]!==(slot==='nor'?166:163))throw Error('Unexpected KTX2 '+id);
    ktx[dfd+14]=slot==='diff'?2:1;
    for(const [ext,data]of [['jpg',jpg],['mix.ktx2',ktx]])fs.writeFileSync(folder+slot+'.'+ext,data);
    meta.maps[slot]={originalMd5:md5,mean,sd,jpeg:hash(jpg),ktx2:hash(ktx)};
    console.log(id,slot,mm,'mm',mean,sd,ktx.length);
  }
}
fs.writeFileSync(dir+'pack/surfaces.json',JSON.stringify(index,null,2)+'\n');
