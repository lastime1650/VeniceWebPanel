// Dev reference / rev / local production. One Edge instance under the default render lock.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, guardBrowser, waitProgramGate } from '../../render/lab-load.mjs';
const [tag,...only]=process.argv.slice(2), root='refs/traffic', out='refs/traffic-photo/'+tag;
if(!/^(before|final|dist|test)$/.test(tag))throw Error('Pass before, final or dist');
const core=JSON.parse(fs.readFileSync(root+'/sites.json')),extras=[];
if(true){
  const guides=JSON.parse(fs.readFileSync('public/road-signs/seoul-guide.json')).signs;
  const labels=JSON.parse(fs.readFileSync(root+'/guide-check.json')).rows;
  for(const index of [501,69,429,64,213]){
    const r=guides.find(s=>s.id===labels[index][1]);
    extras.push({id:'guide-'+index,label:r.road+' · '+index,kind:'guide',record:r.id,
      x:(r.lon-127.115)*111320*Math.cos(37.5025*Math.PI/180),z:(37.5025-r.lat)*110574});
  }
  const cams=JSON.parse(fs.readFileSync(root+'/camera-placement.json'));
  for(const [kind,label,c]of [['trafficFixed','고정식 카메라',cams.find(a=>a[0]===-1327.39&&a[4]==='enforce')],
   ['trafficSection','구간 장비',cams.find(a=>a[4]==='section'&&a[3]>4)]]){
    const [x,z]=c;extras.unshift({id:'new-'+kind,label,kind,x,z});
  }
  
}
const sites=[...tag==='focus'?[]:core,...extras].filter(s=>!only.length||only.includes(s.id));
const [{x,z}]=sites;
fs.mkdirSync(out,{recursive:true});
if(tag==='before'&&sites.some(s=>fs.existsSync(out+'/'+s.id+'.json')))throw Error('Baseline protected');
await acquireRenderLock('Seoul traffic '+tag);
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
const close=guardBrowser(browser);
let timer;
const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>close(1,'traffic stream stalled'),240000)};
const errors=[],warnings=[];
try{
  alive();
  const p=await browser.newPage({viewport:{width:1280,height:760},deviceScaleFactor:1});
  // Use the maplab QA convention for the browser's implicit /favicon.ico request.
  await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    const icon=document.createElement('link');icon.rel='icon';icon.href='data:,';document.head.append(icon);
  }));
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{
    if(m.type()==='error')errors.push([m.location().url,m.text().slice(0,1000)]);
    if(m.type()==='warning'&&/traffic|road|shader|webgl|fallback|ktx/i.test(m.text()))warnings.push(m.text().slice(0,380));
  });
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])});
  p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))errors.push([r.url(),r.failure()?.errorText])});
  const at=(37.5025-z/110574)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180)));
  await openLab(browser,p,'http://localhost:'+(tag.startsWith('dist')?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&renderer=webgl&at='+at,{tag,timeout:118000});
  await p.waitForFunction(()=>window.__lab?.photoreal.instance?.gov,null,{timeout:70000});
  await p.evaluate(()=>{
    const l=window.__lab,g=l.photoreal.instance.gov;
    g.state='run';g.cost=()=>{};g.set(0);
    document.getElementById('cam').value='orbit';window.__labHold=true;l.walker.visible=false;
    l.world.onRelocate=undefined;l.controls.maxPolarAngle=Math.PI;l.controls.enableDamping=false;
    document.querySelectorAll('body > *:not(canvas):not(#credit)').forEach(o=>o.style.display='none');
    const info=l.renderer.info;info.autoReset=false;
    const upd=l.world.update.bind(l.world);
    l.world.update=(...a)=>{if(info.render.calls)window.prevStats={...info.render};info.reset();upd(...a)};
  });
  const settle=async()=>{
    await p.waitForFunction(()=>{
      const w=window.__lab.world;
      return w.info.chunks>=(2*w.radius+1)**2&&![...w.states.values()].some(s=>s.loading)&&!w.buildQueue.length&&!w.detailQueue.length&&w.hd&&!w.hd.busy&&!w.guidePending.length&&![...w.replicas.values()].includes('loading')&&!w.buildingPending&&!w.icons?.busy&&!w.landscape?.busy&&!w.skyline?.busy&&!w.blocks?.busy&&!w.infrastructure?.busy;
    },null,{timeout:165000,polling:220});
  };
  for(const s of sites){
    alive();console.log('loading',s.id);
    await p.evaluate(({x,z})=>{
      const l=window.__lab,w=l.world;
      window.__setSignalTime?.(9);l.walker.position.set(x,w.groundAt(x,z),z);
      l.camera.position.set(x,15,z);l.controls.target.set(x+25,18,z+10);l.controls.update();
    },s);
    await p.waitForTimeout(440);await settle();await p.waitForTimeout(640);await settle();
    const gate=await waitProgramGate(p);
    if(gate.pending)throw Error('Program gate');
    const extra=extras.includes(s);
    const target=extra?await p.evaluate(({x,z,record,kind})=>{
      const w=window.__lab.world,items=[];
      w.group.updateMatrixWorld(true);
      w.group.traverse(o=>{
        if(kind==='guide'&&o.userData.guidePanel){
          const j=o.parent.userData.guide;if(!j)return;
          items.push([o.matrixWorld.toArray(),j.pw,j.id]);
        }
        if(o.isInstancedMesh&&o.name?.startsWith(kind+' / ')&&kind!=='guide'){
          for(let i=0;i<o.count;i++)items.push([Array.from(o.instanceMatrix.array.subarray(i*16,(i+1)*16)),.5,kind]);
        }
      });
      if(!items.length)return null;
      const rank=([m,,k])=>(k===record?-1000:0)+Math.hypot(m[12]-x,m[14]-z);
      const [m,wid,k]=items.sort((a,b)=>rank(a)-rank(b))[0],guide=kind==='guide';
      const u=m[8],v=m[10],tx=m[12],ty=m[13]-(guide?0:.21),tz=m[14];
      const d=guide?wid*.87+.6:1.28,a=guide?.28:.72,dx=guide?wid*2.3+6:8;
      const px=tx+u*dx+v*2,pz=tz+v*dx-u*2;
      return {k,dist:Math.hypot(tx-x,tz-z),poses:[
        [tx+u*d+v*a,ty+(guide?-.25:-.33),tz+v*d-u*a,tx,ty,tz],
        [px,w.groundAt(px,pz)+1.55,pz,tx,ty-(guide?1:2.5),tz]]};
    },s):null;
    if(extra&&!target){console.log('not placed',s.id);if(tag==='focus')continue;throw Error(s.id)}
    if(extra)console.log('target',s.id,target.k,target.dist);
    const poses=JSON.parse(fs.readFileSync(root+(extra?'/focus/':'/baseline/')+s.id+'.json')).poses;
    if(extra&&s.kind==='guide'&&target.k!==s.record)throw Error('Wrong guide for '+s.id);
    const views=[];
    for(const [id,pose] of poses.entries()){
      alive();
      await p.evaluate(([x,y,z,a,b,c])=>{
        const l=window.__lab;
        l.camera.position.set(x,y,z);l.controls.target.set(a,b,c);l.controls.update();window.__setSignalTime?.(9);
      },pose);
      await p.waitForTimeout(490);await settle();
      const stats=await p.evaluate(async()=>{
        const l=window.__lab,g=l.photoreal.instance.gov,ts=[];
        for(let i=0,n=g.draws;i<220&&ts.length<16;i++){
          const t=await new Promise(requestAnimationFrame);
          if(n!==g.draws){n=g.draws;ts.push(t)}
        }
        if(ts.length!==16)throw Error('stalled');
        const d=ts.slice(1).map((v,i)=>v-ts[i]).sort((a,b)=>a-b);
        const marks={};
        const seen=new Set(), photo={groups:0, scanned:0, materials:0, flat:0, canvas:0, unready:0, missing:[], sources:{}};
        l.world.group.traverse(o=>{
          if(!o.isMesh)return;
          const required=o.parent?.name==='hd-facilities'||o.parent?.name==='streetData'||
            o.parent?.userData.guide||o.parent?.userData.guidePanel||o.parent?.parent?.userData.guidePanel||
            /^hd-bridge-(?:rail|joint|bearings)|^rail-steel$|^hd-naruteo-furniture$|^estate-approach-\d+-(?:fittings|signal|plate)$/.test(o.name)||
            (o.name.startsWith('infra-')&&!/-(?:stone|pave|tarmac|lane)$/.test(o.name));
          for(const m of Array.isArray(o.material)?o.material:[o.material]){
            const id=m.userData.trafficPhoto, normal=m.normalMap||m.clearcoatNormalMap;
            if(!required&&!id)continue;
            photo.groups++;
            if(!seen.has(m)){
              seen.add(m);photo.materials++;if(!m.map&&!m.normalMap&&!m.roughnessMap)photo.flat++;
              if(m.map?.isCanvasTexture)photo.canvas++;
            }
            if(!id||normal?.userData.polyHaven!==id||m.roughnessMap?.userData.polyHaven!==id||
              normal.channel!==1||m.roughnessMap.channel!==1||!o.geometry.getAttribute('uv1')||
              (m.userData.trafficPrint?m.map?.channel!==0:m.map?.userData.polyHaven!==id||m.map?.channel!==1)){
              if(photo.missing.length<10)photo.missing.push([o.name,o.parent?.name,m.name,m.type]);continue;
            }
            photo.scanned++;photo.sources[id]=(photo.sources[id]||0)+1;
            if(!(normal.image?.width>1&&m.roughnessMap.image?.width>1&&m.map?.image?.width>1))photo.unready++;
            const encoding=normal.userData.src?.endsWith('.ktx2')?'ktx':'jpg';
            photo[encoding]=(photo[encoding]||0)+1;
            if(m.userData.trafficPrint)photo.prints=(photo.prints||0)+1;
          }
        });
        l.world.group.traverse(o=>{if(o.userData.guidePanel)marks.guides=(marks.guides||0)+1});
        l.world.hd.group.traverse(o=>{if(o.userData.traffic)for(const [k,v] of Object.entries(o.userData.traffic))marks[k]=(marks[k]||0)+v});
        // Hardware is measured from the actual uploaded instance transforms, not plan rows.
        // Bracket local Y=1 must land in the centre of its plate. Each pole must also
        // have its paired socket. A lamp has a 336 mm skirt below the base datum.
        if(marks.registered){
          const anchor={plates:0,unattached:0,poles:0,noBase:0,lights:0,clearOfGround:0,invalid:0};
          l.world.hd.group.traverse(g=>{
            if(!g.userData.traffic)return;
            const ends=[],feet=[],poles=[],plates=[];
            for(const im of g.children){
              if(!im.isInstancedMesh)continue;
              const [key,slot]=im.name.split(' / ');
              if(!['saddle','shoe','foot76','plate','pole76','pole267','lamp','smartPole','secLamp','smartC','trafficPole','cctv','securityDome'].includes(key))continue;
              if(key==='plate'&&slot!=='signFace')continue;
              const a=im.instanceMatrix.array;
              if(!a.every(Number.isFinite))anchor.invalid++;
              for(let i=0;i<im.count;i++){
                const t=16*i,x=a[t+12],y=a[t+13],z=a[t+14];
                if(key==='saddle')ends.push([x+a[t+4],y+a[t+5],z+a[t+6]]);
                else if(key==='shoe'||key==='foot76')feet.push([x,y,z]);
                else if(key==='plate')plates.push([x,y,z]);
                else if(key==='pole76'||key==='pole267')poles.push([x,y,z]);
                else if(slot==='castIron'){
                  const w=l.world,st=w.states.get(Math.floor(x/200)+','+Math.floor(z/200));
                  if(!st?.surfField)continue;
                  const d=y-Math.max(w.groundAt(x,z),w.postBase(x,z));
                  anchor.lights++;if(d>.336+.01)anchor.clearOfGround++;
                }
              }
            }
            const missing=(a,b)=>a.filter(([x,y,z])=>!b.some(([u,v,w])=>(u-x)**2+(v-y)**2+(w-z)**2<.006**2)).length;
            anchor.plates+=plates.length;anchor.unattached+=missing(plates,ends);
            anchor.poles+=poles.length;anchor.noBase+=missing(poles,feet);
          });
          Object.assign(marks,anchor);
        }
        const state=l.world.states.get(Math.floor(l.walker.position.x/200)+','+Math.floor(l.walker.position.z/200));
        const surface=!!state?.surface;
        return {photo,surface,ms:+d[7].toFixed(2),calls:window.prevStats?.calls,triangles:window.prevStats?.triangles,
          heap:Math.round(performance.memory.usedJSHeapSize/1048576),...l.renderer.info.memory,marks,
          camera:[...l.camera.position.toArray(),...l.camera.quaternion.toArray(),l.camera.fov,l.camera.zoom]};
      });
      await p.screenshot({path:out+'/'+s.id+'-'+id+'.png',timeout:35000});
      if(tag==='final'||tag==='dist'){
        const a=stats.photo;
        if(!a.scanned||a.missing.length||a.groups!==a.scanned||a.unready||a.flat||!a.ktx)
          throw Error('Surface '+s.id+' '+JSON.stringify(a));
        const m=stats.marks;
        if(!m.registered||m.missing||m.invalid||(m.plate||0)!==m.plates||(m.faces||0)!==m.plates||m.noBase||m.unattached)
          throw Error('Hardware '+s.id+' '+JSON.stringify(m));
      }
      console.log(s.id,id,stats.ms,stats.calls,stats.heap,JSON.stringify(stats.marks));views.push(stats);
    }
    if(errors.length)throw Error(JSON.stringify(errors).slice(0,510));
    fs.writeFileSync(out+'/'+s.id+'.json',JSON.stringify({poses,views,gate,errors,warnings,target}));
  }
}finally{
  clearTimeout(timer);fs.writeFileSync(out+'/last.json',JSON.stringify({errors,warnings}));
  await browser.close();
}
