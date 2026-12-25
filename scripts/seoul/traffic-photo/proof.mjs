// Test the exported TS, actual street GLBs and published records off-map.
// Only the two private module bindings are exposed by the in-memory test bundle.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
import fs from 'node:fs';

const base='refs/traffic-photo/',root='./src/character/world/seoul/';
await acquireRenderLock('Seoul traffic fixture and type proof');
const edge=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11','--enable-gpu']});
guardBrowser(edge);
try{
 const p=await edge.newPage();
 const errors=[];
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
 p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
 await p.route('**/traffic-proof',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">'}));
 await p.goto('http://localhost:5173/traffic-proof');
 const code=await build({plugins:[{name:'verify-local-factories',setup(b){b.onLoad({filter:/hdFacilities\.ts$/},args=>({contents:fs.readFileSync(args.path,'utf8')+'\nexport {getMats,loadModel};',loader:'ts'}))}}],stdin:{contents:`
 import * as T from 'three';
 import {fixture,standardPlate,getSigMats,updateTrafficSignals} from '${root}hdFacilities';
 import {loadGuideSigns,guideSignsIn,guideSignTexture,crossRoadOf} from '${root}guideSigns';
 import {readyPlates} from '${root}trafficPlates';
 import {getMats,loadModel} from '${root}hdFacilities';
 import {streetPart,trafficPhotosReady,trafficPart} from '${root}trafficSurfaces';
 import {materials,Kit} from '${root}infrastructureKit';
 import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
 window.kit={getMats,loadModel,trafficPhotosReady,streetPart,trafficPart,materials,Kit,GLTFLoader,T,fixture,standardPlate,getSigMats,updateTrafficSignals,loadGuideSigns,guideSignsIn,guideSignTexture,crossRoadOf,readyPlates};`,
 resolveDir:process.cwd()},bundle:true,format:'iife',write:false,define:{'import.meta.env.DEV':'false','import.meta.env.BASE_URL':'"/"'}});
 await p.addScriptTag({content:code.outputFiles[0].text});
 if(errors.length)throw Error(errors.join(','));
 const a=await p.evaluate(async(glbs)=>{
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
   const {getMats,loadModel,streetPart,trafficPart,trafficPhotosReady,materials,Kit,GLTFLoader}=window.kit;
   const catalogue={},all=[],slots={},assets={};
   const add=(name,geo,mat,slot)=>{
     const id=mat.userData.trafficPhoto;
     if(!id||geo.attributes.uv1?.count!==geo.attributes.position.count||
        !geo.attributes.uv1?.array.every(Number.isFinite))bad.push([name,slot,'surface/UV']);
     if(/^(greyPaint|darkPaint|roof)$/.test(slot)&&mat.metalness!==0)bad.push([name,slot,'exposed substrate']);
     if(slot==='castIron'&&mat.metalness>.58)bad.push([name,slot,'iron response']);
     slots[slot]=id;all.push({name,geo,mat,slot});
   };
   for(const name of [...names,...Object.keys(field.atlas.cells)]){
     for(const p of (names.includes(name)?fixture(name):standardPlate(name)))add(name,p.geo,p.mat,p.slot);
   }
   for(const name of ['h2','h3','h4','v2','v3','v4','ped'])for(const p of fixture('head_'+name,Math.PI/2))add('axisB-'+name,p.geo,p.mat,p.slot);
   const M=getMats(),loader=new GLTFLoader();
   for(const name of glbs){
     const gltf=await loader.loadAsync('/seoul-street/models/'+name+'.glb');
     gltf.scene.updateMatrixWorld(true);
     catalogue[name]={source:[],active:[]};
     gltf.scene.traverse(o=>{
       if(!o.isMesh)return;
       const geometry=o.geometry,slot=o.material.name;
       const m=M[slot]||({plateCctv:M.plateInfo,signFace:M.white})[slot];
       if(!m){bad.push([name,slot,'unknown slot']);return}
       geometry.applyMatrix4(o.matrixWorld);
       const mat=streetPart(geometry,m,slot,name);
       add(name,geometry,mat,slot);
       catalogue[name].source.push([slot,mat.userData.trafficPhoto]);
     });
     for(const p of await loadModel(name)){
       add(name,p.geo,p.mat,p.slot);catalogue[name].active.push([p.slot,p.mat.userData.trafficPhoto]);
     }
     if(!catalogue[name].source.length||!catalogue[name].active.length)bad.push([name,'empty']);
   }
   const group=new T.Group(),mats=materials(),kit=new Kit(group,mats,'proof');
   for(const name of ['flat','steel','pane','glass','wood','lamp'])kit.face(name,0x60ad65,[0,0,0],[1,0,0],[1,1,0],[0,1,0]);
   kit.finish();
   kit.panel(document.createElement('canvas'),[0,0,0],[1,0,0],[1,1,0],[0,1,0],'print');
   for(const mesh of group.children)add('infra',mesh.geometry,mesh.material,mesh.name);
   for(const slot of ['rubber','bump','tactile','reflector','concrete','canvas','wood','drain','manhole']){
     const geo=new T.BoxGeometry(),mat=new T.MeshStandardMaterial();
     trafficPart(geo,mat,slot);add('additional',geo,mat,slot);
   }
   await trafficPhotosReady();
   for(const {mat,slot,name}of all){
     for(const [k,t] of [['normal',mat.normalMap],['rough',mat.roughnessMap],['diff',mat.map]]){
       if(!t?.image?.width||t.image.width<=1){bad.push([name,slot,k,'no image']);continue}
       if(k==='diff'&&mat.userData.trafficPrint){
         if(t.channel!==0)bad.push([name,slot,'UV0 overwritten']);continue;
       }
       if(t.userData.polyHaven!==mat.userData.trafficPhoto||t.channel!==1||!t.userData.src?.endsWith('.jpg')||
         t.colorSpace!==(k==='diff'?T.SRGBColorSpace:T.NoColorSpace))bad.push([name,slot,k,'invalid channel']);
       (assets[mat.userData.trafficPhoto]??={})[k]=[t.image.width,t.image.height,t.repeat.x];
     }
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
   return {bad,types,max,geometry,phases,sheets,models,slots,assets,catalogue,checks:all.length};
 },fs.readdirSync('public/seoul-street/models').filter(n=>n.endsWith('.glb')).map(n=>n.slice(0,-4)));
 for(const [i,s]of [...a.sheets,...a.models].entries()){
   s.path=(s.id?'guide-'+i:s.key)+'.png';fs.writeFileSync(base+s.path,Buffer.from(s.image,'base64'));delete s.image;
 }
 fs.writeFileSync(base+'proof.json',JSON.stringify({...a,errors}));
 console.log('types',JSON.stringify(a.types),'max',a.max,'tested',Object.keys(a.geometry).length,'phases',a.phases.length,'issues',a.bad.length,JSON.stringify(a.bad.slice(0,2)));
 console.log('GLBs',Object.keys(a.catalogue).length,'bindings',a.checks,'sets',Object.keys(a.assets).length);
 await import('./verify.mjs');
}finally{await edge.close()}
