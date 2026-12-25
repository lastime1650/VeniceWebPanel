// node scripts/seoul/tier1-qa.mjs baseline|final|dist [site ...]
// To retake an old view without modifying src, set TIER1_ORIGINAL to a backup seoul/ directory.
// Captures use the same poses for each run. Keep the attribution in every frame.
import fs from 'node:fs';
import path from 'node:path';
import {transformSync} from 'esbuild';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../render/render-lock.mjs';
import { openLab, guardBrowser } from '../render/lab-load.mjs';
const args=process.argv.slice(2);
const residence=args[0]==='--residence',street=residence||args[0]==='--street',review=street||args[0]==='--review',tier4=review||args[0]==='--tier4',tier3=tier4||args[0]==='--tier3',tier2=tier3||args[0]==='--tier2';
if(tier2)args.shift();
const [tag='after', ...only]=args;
const correction=residence && process.env.RESIDENCE_CORRECTIONS==='1';
const sites=correction?JSON.parse(fs.readFileSync('refs/residence/city/scenes.json','utf8')).map(r=>[r.name,r.x,r.z,r.poses]):residence?(await import('./residence/views.mjs')).views:street?(await import('./street-review/views.mjs')).views:review?(await import('./city-review/views.mjs')).views:tier4?(await import('./tier4-views.mjs')).views:tier3?(await import('./tier3-views.mjs')).views:tier2?(await import('./tier2-views.mjs')).views:[
  ['junghwa',-3090,-10770,95,8,['shop','villa','roof']],
  ['hannam',-9462.7,-3417.1,280,10,['shop','roof']],
  ['gangnam',-7750,620,75,16,['office','roof']],
  ['cityhall',-12200,-7080,48,10,[]],
  ['lotte',-1135,-950,344,34,[]],
  ['yeouido',-16900,-2550,305,16,[]],
  ['gwanghwamun',-12203.6,-8060,0,7,[]],
  ['yangjae',-5400,1200,250,7,[]],
  ['b18',-7109.2,2023.5,356,10,['b18']],
  ['apt',-2190,-1190,290,14,['apt','roof']],
  ['return',-3090,-10770,95,8,[]],
];
const pilot=residence&&process.env.RESIDENCE_PILOT==='1';
const root=pilot?'refs/residence/city/pilot':correction?'refs/residence/city':residence?'refs/residence':street?'refs/street-review':review?'refs/city-review':tier4?'refs/tier4':tier3?'refs/tier3':tier2?'refs/tier2':'refs/tier1',out=root+'/'+tag;
fs.mkdirSync(out,{recursive:true});
const errors=[],consoleErrors=[],missing=[],shots=[];
await acquireRenderLock((residence?'seoul-residence-':review?'seoul-city-review-':tier4?'seoul-tier4-':tier3?'seoul-tier3-':tier2?'seoul-tier2-':'seoul-tier1-')+tag);
// Filtered city-review runs replace only the chosen locations and retain
// other completed poses. Repeated runs with no filter start a fresh set.
if(review&&only.length&&fs.existsSync(out+'/qa.json')){
  const replace=new Set(sites.filter(([key])=>only.includes(key)).flatMap(s=>s[3].map(p=>p[0])));
  const previous=JSON.parse(fs.readFileSync(out+'/qa.json','utf8'));
  if(previous.errors.length||previous.consoleErrors.length||previous.missing.length)
    throw Error('Inspect the previous run and archive its errors before a partial re-run');
  shots.push(...previous.shots.filter(r=>!replace.has(r.pose[0])));
}
const save=()=>fs.writeFileSync(out+'/qa.json',JSON.stringify({tag,errors,consoleErrors,missing,shots},null,2));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
guardBrowser(browser);
try {
  const p=await browser.newPage({viewport:{width:1280,height:760}});
  const original=correction?'':process.env.TIER1_ORIGINAL || (residence&&tag==='baseline'?'backup/residence-20261213-2054/seoul':'');
  if(original){
    if(tag==='dist')throw Error('Backup replay is dev only');
    // Reuse Vite's resolved URLs (including its module timestamps) for all imports.
    const base='/src/character/world/seoul/';
    for(const name of residence?['seoulWorld','facade','rapidBuildings','rapidExtrusion','buildingFaces','buildingKit','citySkyline','hdRoads','hdFacilities','replicaBuildings','ground','apartmentSurvey']:['seoulWorld','facade','interiors','rapidBuildings']){
      const file=name+'.ts', url=base+file;
      const current=await (await fetch('http://localhost:5173'+url)).text();
      const paths=[...current.matchAll(/from "([^"]+)"/g)].map(m=>m[1]);
      const js=transformSync(fs.readFileSync(path.join(original,file),'utf8'),{loader:'ts',format:'esm'}).code;
      const body=js.replace(/from "([^"]+)"/g,(_,rel)=>{
        const key=rel.startsWith('.')?path.posix.resolve(base,rel)+'.ts':
          '/node_modules/.vite/deps/'+rel.replaceAll('/','_').replace('.js','__js')+'.js';
        const resolved=paths.find(p=>p.split('?')[0]===key);
        if(!resolved)throw Error('Unresolved original import '+key);
        return 'from "'+resolved+'"';
      });
      await p.route(u=>u.pathname===url,r=>r.fulfill({contentType:'text/javascript',body}));
    }
  }
  await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    const icon=document.createElement('link');icon.rel='icon';icon.href='data:,';document.head.append(icon);
  }));
  const loading=new Set();
  if(review){
    p.on('request',r=>loading.add(r));
    p.on('requestfinished',r=>loading.delete(r));
    p.on('requestfailed',r=>{loading.delete(r);if(!r.failure()?.errorText.includes('ABORTED'))console.log('failed',r.url(),r.failure()?.errorText)});
  }
  if(review)await p.addInitScript(()=>{
    const proto=WebGL2RenderingContext.prototype;
    const orig=proto.getShaderInfoLog;
    window.seoulShaderErrors=[];
    proto.getShaderInfoLog=function(shader){
      const result=orig.call(this,shader);
      if(result&&result.includes('ERROR:')&&window.seoulShaderErrors.length<3)
        window.seoulShaderErrors.push(this.getShaderSource(shader));
      return result;
    };
  });
  p.on('pageerror',e=>{errors.push(String(e));console.error(e.message.slice(0,200))});
  p.on('console',m=>{if(m.type()==='error'){consoleErrors.push(m.text().slice(0,2400));console.error(m.text().slice(0,review?1150:240))}});
  p.on('response',r=>{if(r.status()>=400)missing.push([r.url(),r.status()])});
  p.on('console',m=>{if(m.text().startsWith('stream'))console.log(m.text(),...(review&&loading.size<15?[...loading].map(r=>r.url().replace(/^https?:..localhost:\d+/,'')):[]))});
  const [_,sx,sz]=sites.find(([n])=>!only.length||only.includes(n));
  const at=(37.5025-sz/110574)+','+(127.115+sx/(111320*Math.cos(37.5025*Math.PI/180)));
  await openLab(browser,p,'http://localhost:'+(tag==='dist'||(review&&tag==='baseline'&&!original)?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at='+at,{tag,timeout:95000});
  await p.waitForFunction(()=>window.__lab?.photoreal.instance?.gov,null,{timeout:90000});
  console.log(await p.evaluate(()=>{
    const l=window.__lab,g=l.photoreal.instance.gov;
    g.state='run';g.cost=()=>{};g.set(0);
    document.getElementById('cam').value='orbit';window.__labHold=true;l.walker.visible=false;
    l.world.onRelocate=undefined;l.controls.maxPolarAngle=Math.PI;l.controls.enableDamping=false;
    document.querySelectorAll('body > *:not(canvas):not(#credit)').forEach(o=>o.style.display='none');
    const gl=l.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
    const info=l.renderer.info;info.autoReset=false;
    const upd=l.world.update.bind(l.world);
    const life=window.tierLife={created:0,disposed:0};
    const seen=new WeakSet(), add=l.THREE.Object3D.prototype.add;
    l.world.group.traverse(o=>{
      if(o.userData.tier1){seen.add(o);life.created++;o.addEventListener('dispose',()=>life.disposed++)}
    });
    l.THREE.Object3D.prototype.add=function(...os) {
      for(const o of os)if(o?.userData?.tier1&&!seen.has(o)){
        seen.add(o);life.created++;o.addEventListener('dispose',()=>life.disposed++);
      }
      return add.apply(this,os);
    };
    l.world.update=(...a)=>{if(info.render.calls) window.prevStats={...info.render};info.reset();upd(...a)};
    return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'webgl';
  }));
  for(const [name,x,z,yaw,pitch,details] of sites){
    if(only.length&&!only.includes(name))continue;
    console.log('loading',name);
    await p.evaluate(([x,z])=>{
      const l=window.__lab,w=l.world;
      window.__setSignalTime?.(9);l.walker.position.set(x,w.groundAt(x,z),z);
      l.camera.position.set(x,15,z);l.controls.target.set(x+25,18,z+10);l.controls.update();
    },[x,z]);
    const settle=async()=>{
      if(residence&&(errors.length||consoleErrors.length)){
        save();
        for(const [i,src] of (await p.evaluate(()=>window.seoulShaderErrors??[])).entries())fs.writeFileSync(out+'/shader'+i+'.glsl',src);
        throw Error('Residence rendering failed. See qa.json.');
      }
      await p.waitForFunction(()=>{
        const w=window.__lab.world;
        const pending=[w.info.chunks,[...w.states.values()].filter(s=>s.loading).length,w.buildQueue.length,w.detailQueue.length,w.hd?.busy,w.guidePending.length,w.buildingPending,w.skyline?.busy,w.blocks?.busy,[...w.states.values()].filter(s=>s.loading).map(s=>s.key)];
        if(!window.nextPrint||performance.now()>window.nextPrint){window.nextPrint=performance.now()+8000;console.log('stream',JSON.stringify(pending))}
        return w.info.chunks>=(2*w.radius+1)**2&&!pending[1]&&!w.buildQueue.length&&!w.detailQueue.length&&w.hd&&!w.hd.busy&&!w.guidePending.length&&![...w.replicas.values()].includes('loading')&&!w.buildingPending&&!w.icons?.busy&&!w.landscape?.busy&&!w.skyline?.busy&&!w.blocks?.busy;
      },null,{timeout:tag==='diagnose'?49000:residence?780000:street?330000:180000,polling:170});
    };
    if(tier4||review)await p.waitForFunction(()=>!window.__lab.world.infrastructure?.busy);
    await settle();await p.waitForTimeout(1000);await settle();
    const freeze=residence&&['baseline','dist','final','journey'].includes(tag);
    const posePath=(freeze?root+'/baseline/poses':root)+'/'+name+'.json';
    if(freeze&&tag==='baseline')fs.mkdirSync(root+'/baseline/poses',{recursive:true});
    if(freeze&&tag!=='baseline'&&!fs.existsSync(posePath))throw Error('Missing baseline camera '+name);
    const cal=review&&yaw[0][0].startsWith('rv-')&&(tag==='baseline'||!fs.existsSync(posePath)||
      residence&&!['final','dist'].includes(tag));
    const saved=!cal&&(!residence||['final','dist','journey'].includes(tag))&&fs.existsSync(posePath)&&!(tier2&&tag.startsWith('original'))?JSON.parse(fs.readFileSync(posePath)):null;
    if(freeze&&saved&&saved.map(r=>r[0]).join('/')!==yaw.map(r=>r[0]).join('/'))throw Error('Changed survey shots at '+name);
    const poses=saved&&(!residence||saved.map(r=>r[0]).join('/')===yaw.map(r=>r[0]).join('/'))?JSON.parse(fs.readFileSync(posePath)):tier2?await p.evaluate(list=>{
      const w=window.__lab.world;
      return list.map(([id,a,h,b,u,y,v])=>[id,a,typeof h==='string'?w.terrain.at(a,b)+Number(h.slice(1)):h??(w.groundAt(a,b)+1.62),b,u,typeof y==='string'?w.terrain.at(u,v)+Number(y.slice(1)):y??(w.terrain.at(a,b)+2.6),v]);
    },yaw):await p.evaluate(([name,x,z,yaw,pitch,details])=>{
      const w=window.__lab.world, toRad=Math.PI/180, y=w.groundAt(x,z)+1.62;
      const poses=[[name,x,y,z,x+35*Math.sin(toRad*yaw),y+35*Math.tan(toRad*pitch),z-35*Math.cos(toRad*yaw)]];
      for(const kind of details){
        if(kind==='roof'){
          // 199 m / 85 m towers enclose the default 67 m camera at these two sites.
          const roof=name==='gangnam'?[-7810,239,692,-7779,184,649]:name==='apt'?[-2235,111,-1123,-2214,71,-1154]:[x-22,y+67,z+33,x+7,y+9,z-12];
          poses.push([name+'-roof',...roof]);continue
        }
        if(kind==='b18'){poses.push(['b18-close',-7133,w.groundAt(-7133,1941)+1.62,1941,-7117.3,y+9,1906.1]);continue}
        const candidates=[];
        for(const st of w.states.values())for(const [f,h,min,k,title] of st.raw?.b??[]){
          if(min>0||!({shop:k==='retail'&&h>8&&h<23,villa:k==='villa'&&h>8,office:['commercial','office'].includes(k)&&h>=44,apt:k==='apartments'&&h>28})[kind])continue;
          let s=0;for(let i=0,j=f.length-2;i<f.length;j=i,i+=2)s+=f[j]*f[i+1]-f[j+1]*f[i];
          for(let i=0,j=f.length-2;i<f.length;j=i,i+=2){
            const dx=f[i]-f[j],dz=f[i+1]-f[j+1],L=Math.hypot(dx,dz),u=(f[i]+f[j])/2,v=(f[i+1]+f[j+1])/2;
            if(L<7||Math.hypot(x-u,z-v)>195)continue;
            const d={shop:8,villa:13,office:28,apt:34}[kind],nx=dz/L*Math.sign(s),nz=-dx/L*Math.sign(s);
            const a=u+d*(nx+nz*.36),b=v+d*(nz-nx*.36);
            let ok=true,rd=0;
            for(let r=1;r<=10;r++){const X=u+(a-u)*r/10,Z=v+(b-v)*r/10;if(w.buildingAt(X,Z)){ok=false;break}if(w.zoneAt(X,Z).kind==='road')rd++}
            if(!ok)continue;
            const Y=w.groundAt(a,b)+1.62;
            const score=Math.min(L,kind==='shop'?16:42)+Math.min(rd,4)-Math.hypot(x-u,z-v)*.055;
            candidates.push([score,[name+'-'+kind,a,Y,b,u,Y+({shop:1,villa:3,office:12,apt:13}[kind]),v]]);
          }
        }
        candidates.sort((a,b)=>b[0]-a[0]);for(const [i,c] of candidates.slice(0,2).entries()){if(i)c[1][0]+='2';poses.push(c[1])}
      }
      return poses;
    },[name,x,z,yaw,pitch,details]);
    if(cal){
      const {references}=await import(residence?'./residence/views.mjs':street?'./street-review/views.mjs':'./city-review/views.mjs');
      const {CAM_SURF_JS}=await import('./rv-pose.mjs');
      await p.evaluate(CAM_SURF_JS);
      const [k,x,,z]=poses[0], ref=references[k];
      const height=await p.evaluate(({x,z,ref})=>{
        const w=window.__lab.world;
        const ground=ref.under?w.underFloorAt(x,z):w.groundAt(x,z);
        if(ground==null)throw Error('Missing measured camera surface');
        return window.__rvCamY({x,z},ground,0,ref.eye);
      },{x,z,ref});
      for(const pose of poses){
        pose[2]=height;
        const pitch=street?references[pose[0]].tilt:0;
        pose[5]=height+30*Math.tan(pitch*Math.PI/180);
      }
    }
    // The restored house across the 1 km tile boundary contains the old camera.
    // Move toward the villa, into the alley, and save the new ground-relative height once.
    const villa=poses.find(p=>p[0]==='junghwa-villa');
    if(villa && Math.abs(villa[1]+2999.804732)<.001){
      const [,a,,b,u,,v]=villa, x=a+(u-a)/3, z=b+(v-b)/3;
      const y=await p.evaluate(([x,z])=>{
        const w=window.__lab.world;
        if(w.buildingAt(x,z))throw Error('Villa camera is indoors');
        return w.groundAt(x,z)+1.62;
      },[x,z]);
      villa[1]=x;villa[2]=y;villa[3]=z;villa[5]=y+2;
    }
    if(!freeze||tag==='baseline')fs.writeFileSync(posePath,JSON.stringify(poses,null,1));
    if(street)await p.waitForFunction(()=>window.__lab.photoreal.instance.lutLoaded,null,{timeout:90000});
    if(review){
      const pano=poses[0][0].startsWith('rv-');
      await p.setViewportSize(pano?{width:1400,height:860}:{width:1280,height:760});
      await p.evaluate(yes=>{
        const c=window.__lab.camera;
        window.originalFov??=c.fov;
        c.fov=yes?80:window.originalFov;c.updateProjectionMatrix();
      },pano);
    }
    for(const pose of poses){
      await p.evaluate(([[,a,h,b,u,y,v],focus])=>{
        const l=window.__lab,w=l.world;
        if(focus)l.controls.maxDistance=1600;
        else l.walker.position.set(a,w.groundAt(a,b),b);
        l.camera.position.set(a,h,b);l.controls.target.set(u,y,v);l.controls.update();window.__setSignalTime?.(9);
      },[pose,tier2]);
      await p.waitForTimeout(350);await settle();await p.waitForTimeout(450);
      // Optional picking pass to distinguish ground ribbons from elevated deck geometry.
      if (process.env.LAB_PICK && pose[0]===process.env.LAB_PICK) {
        const hits=await p.evaluate(list=>{
          const l=window.__lab, T=l.THREE, w=l.world, ray=new T.Raycaster();
          let root=w.group;
          while(root.parent)root=root.parent;
          return list.map(([x,y])=>{
            ray.setFromCamera({x:x/640-1,y:1-y/380},l.camera);
            return ray.intersectObject(root,true).slice(0,10).map(h=>{
              let o=h.object;const names=[];
              for(let n=o;n;n=n.parent)if(n.name)names.push(n.name);
              const mat=o.material;
              return [x,y, ...h.point.toArray().map(v=>v.toFixed(1)),names.join('/'),o.id,mat?.type,mat?.color?.getHexString(),Object.keys(w.smats).find(k=>w.smats[k]===mat),mat?.customProgramCacheKey?.().slice(0,38)];
            });
          });
        },JSON.parse(process.env.LAB_PIXELS));
        fs.writeFileSync(out+'/pick.json',JSON.stringify(hits,null,2));
      }
      const stat=await p.evaluate(async()=>{
        const l=window.__lab,w=l.world,r=l.renderer,ts=[];
        let drawn=l.photoreal.instance.gov.draws;
        for(let i=0;i<260 && ts.length<22;i++) {
          const now=await new Promise(requestAnimationFrame), cur=l.photoreal.instance.gov.draws;
          if(cur!==drawn){ts.push(now);drawn=cur}
        }
        if(ts.length!==22)throw Error('render stalled');
        const ds=ts.slice(1).map((f,i)=>f-ts[i]).sort((a,b)=>a-b);
        const counts={};let batches=0,visible=0;
        w.group.traverse(o=>{if(o.userData.tier1){batches++;if(o.visible)visible++;for(const [k,v] of Object.entries(o.userData.tier1))counts[k]=(counts[k]||0)+v}});
        const life={...window.tierLife};
        if(life.created-life.disposed!==batches)throw Error('building batch disposal mismatch');
        if(r.getContext().isContextLost())throw Error('WebGL context lost');
        return {chunks:w.info.chunks,fps:+(21000/(ts.at(-1)-ts[0])).toFixed(2),median:ds[10],p95:ds[19],...window.prevStats,...r.info.memory,counts,batches,visible,life,camera:l.camera.position.toArray(),signal:typeof window.__setSignalTime,zone:w.zoneAt(l.walker.position.x,l.walker.position.z).name};
      });
      if(tier2)Object.assign(stat,await p.evaluate(()=>{
        const w=window.__lab.world,icons=w.icons;
        if(!icons)return {models:[]};
        const models=icons.status(),life=icons.lifecycle;
        if(life.created-life.disposed!==models.length)throw Error('Landmark resource mismatch');
        const bound=[];
        for(const st of w.states.values())if(st.group)for(const [f] of st.raw?.b??[]){
          const item=icons.replacement(f);if(item)bound.push(item.key);
        }
        return {models,iconLife:life,bound,gateClear:w.buildingAt(-12202.4,-8131.5)==null};
      }));
      if(tier4)stat.infra=await p.evaluate(()=>{
        const w=window.__lab.world,counts={};
        const details={};
        w.group.traverse(o=>{
          if(o.name.startsWith('infra-'))counts[o.name]=(counts[o.name]??0)+1;
          if(['hd-tactile-guidance','hd-drains','hd-manholes','hd-tactile'].includes(o.name)){
            const p=o.geometry.attributes.position;
            counts[o.name]=(counts[o.name]??0)+p.count/6;
            const d=details[o.name]??=[];
            for(let j=0;j<p.count&&d.length<48;j+=6)d.push([p.getX(j),p.getZ(j),p.getX(j+1),p.getZ(j+1),p.getX(j+2),p.getZ(j+2)]);
          }
        });
        return {counts,details,status:w.infrastructure?.status()};
      });
      if(review)stat.rebuild=await p.evaluate(()=>{
        const w=window.__lab.world,geometries={},materials={};let draws=0,towers=0;
        w.group.traverse(o=>{if(!o.isMesh||!o.visible)return;
          if(/^(hd-(naruteo|taebong)|seocho-entry|taebong)/.test(o.name)||o.name.startsWith('city-')||o.name.startsWith('estate-')||o.name.startsWith('canopy')||o.name.includes('rail'))geometries[o.name]=(geometries[o.name]??0)+1;
          const mat=o.material;if(mat?.name)materials[mat.name]=(materials[mat.name]??0)+1;
        });
        for(const s of w.states.values())if(s.group){draws+=s.raw.b.length;towers+=s.raw.b.filter(r=>r[3]==='apartments').length}
        return {geometries,draws,towers,projection:[window.__lab.camera.fov,window.__lab.camera.aspect,window.__lab.camera.near,window.__lab.camera.far],horizon:w.skyline?.status?.(),ground:w.blocks?.status?.(),crowns:w.urbanTrees?.(),survey:[...w.states.values()].filter(s=>s.group&&s.surface).length,canopy:[...w.states.values()].filter(s=>s.group).map(s=>s.group.userData.canopy).filter(Boolean)};
      });
      if(tier3)stat.land=await p.evaluate(()=>{
        const w=window.__lab.world,layers={},trees=[],zones=[],conflicts=[];
        w.group.traverse(o=>{
          if(o.name.startsWith('land-'))layers[o.name]=(layers[o.name]??0)+(o.count??1);
        });
        for(const s of w.states.values())if(s.group){
          for(const t of s.trees){
            if(t.k!=null)trees.push([t.x,t.z,t.k,t.name]);
            for(const plate of s.sight??[]){
              if(!plate.plate)continue;
              const a=t.x-plate.x,b=t.z-plate.z,u=a*plate.fx+b*plate.fz;
              if(Math.hypot(a,b)<1.5 || (u>0 && u<plate.reach && Math.abs(a*plate.fz-b*plate.fx)<.73+.035*u))
                conflicts.push([plate.x,plate.z,t.x,t.z]);
            }
          }
          if(s.landStats)zones.push(s.landStats);
        }
        const p=window.__lab.camera.position;
        return {layers,zones,conflicts,trees:trees.length,nearest:trees.sort((a,b)=>Math.hypot(a[0]-p.x,a[1]-p.z)-Math.hypot(b[0]-p.x,b[1]-p.z)).slice(0,5),status:w.landscape?.status()};
      });
      if(tier4&&process.env.LAB_TRACE)stat.ray=await p.evaluate(()=>{
        const {world:w,THREE:T,camera}=window.__lab;
        const r=new T.Raycaster();r.far=126;r.setFromCamera(new T.Vector2(0,0),camera);
        const hits=r.intersectObject(w.group,true).slice(0,55);
        return hits.map(({object:o,distance:d,point:q})=>[o.name||o.parent.name||o.type,+d.toFixed(1),...q.toArray().map(n=>+n.toFixed(2)),!!o.material?.userData?.cut,o.material?.map?.image?.src?.slice(-33),o.visible,o.parent.visible]);
      });
      if(residence && consoleErrors.length){
        for(const [i,src] of (await p.evaluate(()=>window.seoulShaderErrors??[])).entries())fs.writeFileSync(out+'/shader'+i+'.glsl',src);
        throw Error('Residence shader failed, omitting invalid frames');
      }
      if(review&&consoleErrors.length)for(const [i,src] of (await p.evaluate(()=>window.seoulShaderErrors??[])).entries())fs.writeFileSync(out+'/shader'+i+'.glsl',src);
      await p.screenshot({path:out+'/'+pose[0]+'.jpg',quality:94,timeout:60000});
      if(residence){
        const {detail}=await import('./residence/detail.mjs');
        await detail(p,pose,stat,out,name,tag);
        if(stat.infra)delete stat.infra.details;
        if(stat.land?.zones)stat.gardens=stat.land.zones.reduce((n,r)=>n+(r.estatePlanted||0),0);
        if(stat.rebuild?.crowns?.estates?.errors)throw Error('Estate garden failed to decode');
      }
      shots.push({pose,...stat});save();console.log(pose[0],stat.fps,stat.calls,stat.triangles,stat.visible,stat.zone);
    }
    if(residence && ['final','dist','journey'].includes(tag)){
      const {drive}=await import('./residence/drive.mjs');
      await drive(p,out,name);
    }
    if(street&&['eco','naruteo-land'].includes(name)){
      const {drive}=await import('./street-review/drive.mjs');
      await drive(p,out,name);
    }
    if(review&&tag!=='baseline'&&name==='bam'){
      // Follow the photographed centreline south, offset into the adjacent lane.
      // Observe complete handoffs, including the period while new cells are loading.
      const travel=out+'/travel';
      fs.mkdirSync(travel,{recursive:true});
      const frames=[];
      for(let f=0;f<=112;f++){
        const point=await p.evaluate(async f=>{
          const l=window.__lab,w=l.world;
          const z=2796+f*.65;
          const x=(z<=2850.61?-806.7+(z-2793.11)*11.01/57.5:-795.69+(z-2850.61)*13.38/61.01)-2.25;
          const y=w.groundAt(x,z);
          l.walker.position.set(x,y,z);
          l.camera.position.set(x,y+1.62,z);l.controls.target.set(x+4.1,y+1.62,z+21);l.controls.update();
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const key=Math.floor(x/200)+','+Math.floor(z/200);
          const current=w.states.get(key);
          let duplicate=0;
          for(const cells of w.skyline.resident.values())for(const c of cells)
            if(c.mesh.visible&&w.states.get(c.key)?.group)duplicate++;
          return {f,x,y,z,key,duplicate,ready:!!current?.group,survey:!!current?.surface,
            distant:w.skyline.status().shown,loading:w.skyline.busy};
        },f);
        frames.push(point);
        if([0,7,51,88,112].includes(f))await p.screenshot({path:travel+'/'+f+'.jpg',quality:92});
      }
      await settle();
      fs.writeFileSync(travel+'/frames.json',JSON.stringify(frames));
    }
  }
} finally {save();await browser.close()}
console.log({shots:shots.length,pageErrors:errors.length,consoleErrors:consoleErrors.length,missing:missing.length});
if(errors.length||consoleErrors.length||missing.length)process.exitCode=1;
