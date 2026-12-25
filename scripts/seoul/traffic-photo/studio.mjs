// Matched, off-map studio views. Use the actual pre-change factories from the project backup.
// This is for type and finish review and carries no placement evidence.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {build} from 'esbuild';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
const ref='refs/traffic-photo/studio/',backup='backup/rendering-traffic-photo-20261215-2315/';
await acquireRenderLock('Seoul traffic material studio comparison');
fs.mkdirSync(ref,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11','--enable-gpu']});
guardBrowser(browser);
const errors=[],result={};
try{
 for(const rev of ['before','final']){
  const old=rev==='before',p=await browser.newPage();
  p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400))});
  await p.route('**/studio-compare',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">'}));
  await p.goto('http://localhost:5173/studio-compare');
  const code=await build({plugins:[{name:'original-hardware',setup(b){
   b.onLoad({filter:/\.ts$/},args=>{
     const rel=path.relative(process.cwd(),args.path),saved=backup+rel;
     const src=old&&fs.existsSync(saved)?saved:args.path;
     if(!/hdFacilities\.ts$/.test(src)&&src===args.path)return;
     let contents=fs.readFileSync(src,'utf8');
     if(/hdFacilities\.ts$/.test(src))contents+='\nexport {loadModel};';
     return {contents,loader:'ts',resolveDir:path.dirname(args.path)};
   });
  }}],stdin:{contents:`
    import * as T from 'three';
    import {loadModel} from './src/character/world/seoul/hdFacilities';
    ${old?'':"import {trafficPhotosReady} from './src/character/world/seoul/trafficSurfaces';"}
    window.studio={T,loadModel,ready:${old?'async()=>{}':'trafficPhotosReady'}};`,
    resolveDir:process.cwd()},bundle:true,format:'iife',write:false,define:{'import.meta.env.DEV':'false','import.meta.env.BASE_URL':'"/"'}});
  await p.addScriptTag({content:code.outputFiles[0].text});
  const data=await p.evaluate(async()=>{
    const {T,loadModel,ready}=window.studio;
    const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
    renderer.setSize(720,460);renderer.setClearColor(0x708092);
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,720/460,.012,100);
    const key=new T.DirectionalLight(0xfff3da,2.72);
    key.position.set(4,5,3);
    scene.add(key,new T.HemisphereLight(0xedf3ff,0xc1b7ae,1.92));
    const out={};
    for(const [id,label,names,aim,eye] of [
      ['smartC','카메라형 스마트폴',['smartC','smartCamera'],[0,5.08,.5],[1.68,4.44,1.56]],
      ['smartPole','조명형 스마트폴',['smartPole'],[0,9.48,1.47],[.75,8.51,1.99]],
      ['trafficMobile','이동식 카메라',['trafficMobile']],
      ['trafficSection','구간 장비',['trafficSection']],
      ['trafficFixed','고정식 카메라',['trafficFixed']],
      ['brtShelter','중앙차로 승강장',['brtShelter']],
      ['taxiShelter','택시 승강장',['taxiShelter']],
      ['bikeKiosk','자전거 대여기',['bikeKiosk']],
      ['bikeDock','자전거 거치대',['bikeDock']],
      ['shadeOpen','그늘막',['shadeOpen']],
      ['elevator','승강기',['elevator']],
      ['guardrail','방호울타리',['guardrail']]
    ]){
      const group=new T.Group();scene.add(group);
      let scanned=0,parts=0;
      for(const n of names){
        const body=await loadModel(n);
        if(!body.length)throw Error('Empty model '+n);
        await ready();
        for(const piece of body){
          const {geo,mat}=piece;
          const m=new T.Mesh(geo,mat);if(n==='guardrail')m.scale.z=2;
          group.add(m);parts++;
          if(mat.userData.trafficPhoto&&mat.normalMap.image.width>1&&mat.roughnessMap.image.width>1&&geo.hasAttribute('uv1'))scanned++;
        }
      }
      const box=new T.Box3().setFromObject(group),size=box.getSize(new T.Vector3()),target=aim?new T.Vector3(...aim):box.getCenter(new T.Vector3());
      const dist=Math.max(size.x*.78,size.z*.72,size.y)*2.18;
      if(eye)camera.position.set(...eye);else camera.position.set(.67,.27,1).normalize().multiplyScalar(dist).add(target);
      camera.lookAt(target);renderer.render(scene,camera);
      out[id]={label,parts,scanned,camera:[...camera.position.toArray(),...camera.quaternion.toArray()],
        image:renderer.domElement.toDataURL().split(',')[1]};
      scene.remove(group);
    }
    renderer.dispose();
    return out;
  });
  for(const [id,r]of Object.entries(data)){
    const img=Buffer.from(r.image,'base64');
    fs.writeFileSync(ref+id+'-'+rev+'.png',img);
    assert(img.length>5700,id);
    delete r.image;
    if(old)result[id]={before:r};
    else{
      result[id].final=r;
      assert.deepEqual(r.camera,result[id].before.camera);
      assert.equal(r.parts,result[id].before.parts);
      assert.equal(r.parts,r.scanned);
      assert(!img.equals(fs.readFileSync(ref+id+'-before.png')),id);
    }
    console.log(rev,id,r.parts,r.scanned,img.length);
  }
  await p.close();
 }
 fs.writeFileSync(ref+'checks.json',JSON.stringify({result,errors},null,2));
 assert.equal(errors.length,0,JSON.stringify(errors));
}finally{await browser.close()}
