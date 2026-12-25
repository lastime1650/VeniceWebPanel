// Test the same exported TS and published records off-map. No city assets or
// photographs are injected into the software under test.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const base='refs/traffic/',root='./src/character/world/seoul/';
await acquireRenderLock('Seoul traffic fixture and type proof');
const edge=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11','--enable-gpu']});
guardBrowser(edge);
try{
 const p=await edge.newPage();
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
 await p.route('**/traffic-proof',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">'}));
 await p.goto('http://localhost:5173/traffic-proof');
 const code=await build({stdin:{contents:`
 import * as T from 'three';
 import {fixture,standardPlate,getSigMats,updateTrafficSignals} from '${root}hdFacilities';
 import {loadGuideSigns,guideSignsIn,guideSignTexture,crossRoadOf} from '${root}guideSigns';
 import {readyPlates} from '${root}trafficPlates';
 window.kit={T,fixture,standardPlate,getSigMats,updateTrafficSignals,loadGuideSigns,guideSignsIn,guideSignTexture,crossRoadOf,readyPlates};`,
 resolveDir:process.cwd()},bundle:true,format:'iife',write:false,define:{'import.meta.env.DEV':'false','import.meta.env.BASE_URL':'"/"'}});
 await p.addScriptTag({content:code.outputFiles[0].text});
 if(errors.length)throw Error(errors.join(','));
 const a=await p.evaluate(async()=>{
   const {T,fixture,standardPlate,getSigMats,updateTrafficSignals,loadGuideSigns,guideSignsIn,guideSignTexture,crossRoadOf,readyPlates}=window.kit;
   await Promise.all([readyPlates(),loadGuideSigns((x,z)=>({x,z}))]);
   const field=await (await fetch('/seoul-traffic/field-v1.json')).json(),bad=[],geometry={},types={},sheets=[];
   const names=['lamp','secLamp','lampHead','smartPole','smartC','smartCamera','trafficFixed','trafficSection','trafficDome','trafficMobile','securityDome','cctv','trafficPole','trafficBeam','foot76','shoe','saddle',...['h2','h3','h4','v2','v3','v4','ped'].map(n=>'head_'+n)];
   for(const name of [...names,...Object.keys(field.atlas.cells)]){
     const parts=names.includes(name)?fixture(name):standardPlate(name);
     if(!parts.length)bad.push(name);
     const bounds=new T.Box3();let triangles=0;
     for(const {geo,mat,slot}of parts){
       geo.computeBoundingBox();bounds.union(geo.boundingBox);
       for(const a of Object.values(geo.attributes))if(!a.array.every(Number.isFinite))bad.push([name,slot,'nonfinite']);
       if(!mat||!geo.userData.shared)bad.push([name,slot,'part']);
       triangles+=(geo.index?.count??geo.attributes.position.count)/3;
       if(slot==='signFace'){
         const uv=geo.attributes.uv;
         if(!(uv.getX(0)<uv.getX(1)&&uv.getY(0)>uv.getY(2)&&mat.map.image.width===2048))bad.push([name,'uv']);
       }
     }
     geometry[name]={triangles,slots:parts.map(p=>p.slot),bounds:[...bounds.min.toArray(),...bounds.max.toArray()].map(v=>+v.toFixed(4))};
   }
   const axes=getSigMats(),phases=[];
   const state=t=>{updateTrafficSignals(t);return Object.values(axes).map(v=>Object.keys(v).filter(n=>v[n].emissiveIntensity>.15).join(' '))};
   for(let i=0;i<192;i++){
     const t=i/4,[a,b]=state(t);
     if(state(t+48).join()!==[a,b].join()||a.includes('lensG')&&b.includes('lensG'))bad.push(['signal',t]);
     if(!i||phases.at(-1)[1]!==a||phases.at(-1)[2]!==b)phases.push([t,a,b]);
   }
   const data=guideSignsIn(-1e6,-1e6,1e6,1e6),seen=new Set();
   const proto=CanvasRenderingContext2D.prototype,orig=proto.fillText;
   let at='',ink=0;
   proto.fillText=function(str,x,y,...args){
      const m=this.measureText(str),t=this.getTransform();ink++;
      const xMin=t.e+t.a*(x-m.actualBoundingBoxLeft),xMax=t.e+t.a*(x+m.actualBoundingBoxRight);
      const yMin=t.f+t.d*(y-m.actualBoundingBoxAscent),yMax=t.f+t.d*(y+m.actualBoundingBoxDescent);
      if(xMin<-.5||yMin<-.5||xMax>this.canvas.width+.5||yMax>this.canvas.height+.5)bad.push([at,str,'crop',xMin,yMin,xMax,yMax]);
      return orig.call(this,str,x,y,...args);
   };
   let max=0;
   for(const s of data){
      ink=0;at=s.id;
      const item=guideSignTexture(s,crossRoadOf(s)),{tex,w,h}=item,c=tex.image;
      const tag=s.layout;
      if(!ink||!tag||!(w>0&&h>0&&c.width<=4096&&c.height<=4096)||seen.has(s.id))bad.push([s.id,'empty, duplicate or oversized']);
      seen.add(s.id);types[tag]=(types[tag]??0)+1;max=Math.max(max,c.width,c.height);
      const key=tag==='B'&&s.bands[0]!==s.bands[1]&&s.bands.every(Boolean)?'split':tag;
      if((s.id.includes('강북구)-[도봉로]-하-5')||(!sheets.some(a=>a.key===key)&&s.d.length>1))&&sheets.length<7){
        const dst=document.createElement('canvas');dst.width=490;dst.height=Math.round(490*h/w);dst.getContext('2d').drawImage(c,0,0,dst.width,dst.height);
        sheets.push({key,id:s.id,image:dst.toDataURL().split(',')[1]});
      }
      tex.dispose();c.width=1;
   }
   proto.fillText=orig;
   const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
   renderer.setSize(420,360);renderer.setClearColor(0x536273);
   const scene=new T.Scene(),camera=new T.PerspectiveCamera(31,420/360,.02,50);
   const sky=new T.HemisphereLight(0xf8fbff,0xc2c3c4,1.8),sun=new T.DirectionalLight(0xfff5e6,2.55);
   sun.position.set(3,6,2);scene.add(sun,sky);
   const models=[];
   for(const name of ['trafficFixed','trafficDome','trafficSection','trafficMobile','lampHead','head_h4','head_ped']){
      const group=new T.Group();
      for(const part of fixture(name))group.add(new T.Mesh(part.geo,part.mat));
      scene.add(group);
      const box=new T.Box3().setFromObject(group),centre=box.getCenter(new T.Vector3()),sz=box.getSize(new T.Vector3());
      const dist=Math.max(sz.x*.9,sz.y,sz.z)*2.25;
      camera.position.set(.66,name==='lampHead'?-1.5:-.3,1).normalize().multiplyScalar(dist).add(centre);camera.lookAt(centre);
      updateTrafficSignals(17);renderer.render(scene,camera);
      models.push({key:name,image:renderer.domElement.toDataURL().split(',')[1]});
      scene.remove(group);
   }
   renderer.dispose();
   return {bad,types,max,geometry,phases,sheets,models};
 });
 for(const [i,s]of [...a.sheets,...a.models].entries()){
   s.path=(s.id?'guide-'+i:s.key)+'.png';fs.writeFileSync(base+s.path,Buffer.from(s.image,'base64'));delete s.image;
 }
 fs.writeFileSync(base+'proof.json',JSON.stringify({...a,errors}));
 console.log('types',JSON.stringify(a.types),'max',a.max,'tested',Object.keys(a.geometry).length,'phases',a.phases.length,'issues',a.bad.length,JSON.stringify(a.bad.slice(0,2)));
 assert(!errors.length,JSON.stringify(errors));assert(!a.bad.length);assert.equal(Object.values(a.types).reduce((p,n)=>p+n,0),JSON.parse(fs.readFileSync(base+'guide-check.json')).applied);
}finally{await edge.close()}
