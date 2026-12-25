// Dev reference / rev / local production. One Edge instance under the default render lock.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, guardBrowser, waitProgramGate } from '../../render/lab-load.mjs';
const [tag,...only]=process.argv.slice(2),root='refs/district-detail',out=root+'/'+tag;
if(!/^(before|dist|final|test|proof)$/.test(tag))throw Error('stage');
const previous=id=>JSON.parse(fs.readFileSync('refs/traffic-photo/dist/guide-'+id+'.json'));
const views=[
 ['south','응암로 · 제보 시점',previous(501).poses[1]],
 ['lane','응암로 · 오른쪽 차로',[-17017.1,2.54,-10883.74,-17014.85,3.78,-10859]],
 ['west','서쪽 보도 · 표지 지주',[-17023.6,1.72,-10880.1,-17018.5,4.56,-10865.9]],
 ['cross','북측 횡단보도',[-17011.9,1.7,-10864,-17010.6,3.12,-10820]],
 ['east','동측 보도 · 건너편 상가',[-16998.8,1.86,-10857,-17014.6,4.8,-10813]],
 ['reverse','응암로 · 북향',[-17006,1.65,-10834,-17013,4.5,-10870]],
 ['junction','교차로 전경',[-17024,38,-10896,-17011,1,-10841]],
 ['north','북쪽 진입로',[-17012,1.6,-10928,-17014,3.6,-10874]],
 ['ew','은평로 · 동향',[-17059,1.7,-10818,-17006,4,-10828]],
 ['we','은평로 · 서향',[-16952,1.7,-10843,-17009,3.5,-10832]],
 ['blocks','인접 블록과 수관',[-16905,122,-10998,-17020,0,-10800]],
];
// Extra approaches are archived against the last local build before rebuilding dist.
const west=['west-sign','은평로 · 서측에서 접근',[-17095.8,1.8,-10808.3,-17068,6.36,-10816.7]];
const feet=['close','서측 보도 · 전주 기초',[-17024.8,1.7,-10872.7,-17022.9,2.35,-10867.35]];
const extra=[
 {id:'streets',x:-17019,z:-10865,views:[
  ['visual','첨부 시야 근사 · 별도 투영',[-17015.04,2.64,-10880.13,-17013.41,4.58,-10850.13]],
  feet, ['pole','지주 · 기기함',[-17021.2,1.7,-10875.4,-17023.72,4.5,-10868.5]], west,
  ['east-sign','은평로 · 동측에서 접근',[-17045,1.8,-10828,-17070,6.36,-10823.1]],
  ['shop','교통섬과 4층 상가',[-17024.8,1.7,-10818,-16993,4.2,-10792]],
  ['hospital','은평로133 · 병원 저층부',[-17014,1.7,-10838,-16996.7,5.75,-10861.9]],
  ['clinic','은평로127 · 서쪽 모서리',[-17011.2,1.7,-10838.7,-17032.4,4.6,-10847.6]],
  ['102','응암동금호 102동 · 끝벽',[-17021.4,1.7,-10796.6,-17045.4,23,-10726]],
  ['lane','상가 뒤 응암로',[-17035,1.7,-10791,-17060.6,4,-10742.1]],
 ]},
 {id:'yeokchon',x:-16960,z:-11472,views:[
  ['n','서오릉로 · 역촌역 북향',[-16953.3,1.7,-11448.8,-16952,5.3,-11472.1]],
  ['s','서오릉로 · 역촌역 남향',[-16968.3,1.7,-11493.4,-16969.7,5.4,-11467.1]],
 ]},
 {id:'junction',x:-17169,z:-11771,views:[
  ['n','서오릉로 · 역촌사거리 북향',[-17147,1.7,-11752,-17163,5.5,-11772.8]],
  ['s','서오릉로 · 역촌사거리 남향',[-17191,1.7,-11791,-17176,5.3,-11770.7]],
 ]},
 {id:'tongil',x:-16073,z:-10890,views:[
  ['e','은평로 · 통일로 예고',[-16094,1.7,-10898.3,-16070,5.7,-10894.5]]
 ]},
 {id:'jinheung',x:-16152,z:-11801,views:[
  ['e','진흥로 · 동향',[-16152,1.7,-11795.6,-16129.5,5.5,-11803.1]],
  ['w','진흥로 · 서향',[-16155,1.7,-11806.1,-16177,5.5,-11796.6]],
 ]},
];
// Local comparison only. No pixels from the panorama enter the scene or dist.
const rv=JSON.parse(fs.readFileSync('refs/roadview/residence/CktL8N52vK7VJdzPH--9cg/meta.json'));
const x66=(rv.lon-127.115)*111320*Math.cos(37.5025*Math.PI/180),z66=(37.5025-rv.lat)*110574;
const adjacent={id:'seooreung',x:x66,z:z66,views:rv.shots.filter(t=>!t.tilt).map(({pan,file})=>{
  const a=pan*Math.PI/180;
  return [file.slice(0,-4),'서오릉로 · '+(pan<0?360+pan:pan).toFixed(1)+'°',[x66,2.55,z66,x66+24*Math.sin(a),2.55,z66-24*Math.cos(a)]];
})};
// Added after the first combined build. Keep its own four baselines distinct.
const reviewed=Object.values(JSON.parse(fs.readFileSync(root+'/approaches.json')));
const approaches=[2,7,10,16].map(n=>{
  const r=reviewed[n-1],x=r.px+r.fz*(r.end+r.toe)/2,z=r.pz-r.fx*(r.end+r.toe)/2;
  return {id:'approach-'+(n===2?'02':n),x,z,views:[['survey',r.approach,[x-18*r.fx,2.05,z-18*r.fz,x,4.8,z]]]};
});
const sites=[{id:'hospital',x:-17019,z:-10865,views},
 ...[69,429,64,213].map(id=>{const t=previous(id);return {id:'guide-'+id,x:t.poses[1][0],z:t.poses[1][2],views:[['road',t.target.k,t.poses[1]]]}})
 ,...extra,adjacent,...approaches
].filter(s=>!only.length||only.includes(s.id)||only.includes('around')&&extra.includes(s)||only.includes('approaches')&&approaches.includes(s));
const [{x,z}]=sites;
fs.mkdirSync(out,{recursive:true});
if(tag==='before'&&sites.some(s=>fs.existsSync(out+'/'+s.id+'.json')))throw Error('Baseline protected');
await acquireRenderLock('Seoul district '+tag);
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
const close=guardBrowser(browser);
let timer;
const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>close(1,'district stream stalled'),240000)};
const errors=[],warnings=[];
try{
  alive();
  const p=await browser.newPage({viewport:{width:1280,height:760},deviceScaleFactor:1});
  // Use the maplab QA convention for the browser's implicit /favicon.ico request.
  await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    const icon=document.createElement('link');icon.rel='icon';icon.href='data:,';document.head.append(icon);
  }));
  p.on('pageerror',e=>{errors.push(String(e));console.error('page',String(e).slice(0,216))});
  p.on('console',m=>{
    if(m.type()==='error')errors.push([m.location().url,m.text().slice(0,1000)]);
    if(m.type()==='warning'&&/traffic|road|shader|webgl|fallback|ktx/i.test(m.text()))warnings.push(m.text().slice(0,380));
  });
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])});
  p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))errors.push([r.url(),r.failure()?.errorText])});
  const at=(37.5025-z/110574)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180)));
  await openLab(browser,p,'http://localhost:'+(tag==='dist'||tag==='before'&&(only.includes('around')||only.includes('seooreung')||only.includes('approaches')||only.some(id=>id.startsWith('approach-')))?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&renderer=webgl&at='+at,{tag,timeout:118000});
  await p.waitForFunction(()=>window.__lab?.photoreal.instance?.gov,null,{timeout:70000});
  await p.evaluate(()=>{
    const l=window.__lab,g=l.photoreal.instance.gov;
    g.state='run';g.cost=()=>{};g.set(0);
    document.getElementById('cam').value='orbit';window.__labHold=true;l.walker.visible=false;
    l.world.onRelocate=undefined;l.controls.maxPolarAngle=Math.PI;l.controls.enableDamping=false;window.qaFov=l.camera.fov;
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
    if(s.id==='seooreung')await p.setViewportSize({width:1400,height:860});
    else if(p.viewportSize().width!==1280)await p.setViewportSize({width:1280,height:760});
    await p.evaluate(({x,z})=>{
      const l=window.__lab,w=l.world;
      window.__setSignalTime?.(9);l.walker.position.set(x,w.groundAt(x,z),z);
      l.camera.position.set(x,15,z);l.controls.target.set(x+25,18,z+10);l.controls.update();
    },s);
    await p.waitForTimeout(440);await settle();await p.waitForTimeout(640);await settle();
    const gate=await waitProgramGate(p);
    if(gate.pending)throw Error('Program gate');
    const target=await p.evaluate(()=>{
      const w=window.__lab.world,guides=[],near=[],raw=[];
      w.group.updateMatrixWorld(true);
      w.group.traverse(o=>{
        if(o.userData.guidePanel){
          let a=o.parent,b=a.userData.guide;
          if(!b)return;
          const v=a.matrixWorld.elements,e=o.matrixWorld.elements;
          guides.push({id:b.id,k:b.layout,road:b.road,position:[v[12],v[13],v[14]],legend:b.legend,forward:[-v[8],-v[10]],
            panel:[e[12],e[13],e[14]],w:b.pw,h:b.ph,offset:o.position.x,span:b.span});
        }
        if(o.userData.district||/bonseobu|district-(utility|green|corner)/i.test(o.name))near.push([o.name,o.userData.corner??o.userData.ngii??o.userData.utility??o.userData.districtGreen??o.userData.fieldTrees?.length??o.userData.district]);
      });
      for(const [key,state] of w.states){
        if(!state.raw)continue;
        if(Math.abs(state.i+86)<=1&&Math.abs(state.j+55)<=1||Math.abs(state.i+85)<=1&&Math.abs(state.j+57)<=1)
          raw.push([key,state.raw.r,state.trees.filter(t=>t.x>=-17118&&t.x<=-16910&&t.z>=-10893&&t.z<=-10790||
            t.x>=-16945&&t.x<=-16812&&t.z>=-11412&&t.z<=-11280)]);
      }
      return {guides,near,raw};
    });
    const labels=s.views.map(v=>v.slice(0,2));
    const poses=tag==='before'?await p.evaluate(views=>views.map(([id,,p])=>{
      if(id==='south'||id==='road')return p;
      const [x,y,z,u,h,v]=p,w=window.__lab.world;
      return [x,w.groundAt(x,z)+y,z,u,(id.startsWith('pan-')?w.groundAt(x,z):w.groundAt(u,v))+h,v]
    }),s.views):JSON.parse(fs.readFileSync(root+'/before/'+s.id+'.json')).poses;
    if(s.id==='hospital')console.log('WR',JSON.stringify(target.guides.filter(g=>g.id.includes('응암로'))));
    const views=[];
    for(const [id,pose] of poses.entries()){
      alive();
      await p.evaluate(([[x,y,z,a,b,c],visual])=>{
        const l=window.__lab;
        l.camera.fov=visual===2?80:visual?2*Math.atan(Math.tan(81*Math.PI/360)/l.camera.aspect)*180/Math.PI:window.qaFov;
        l.camera.updateProjectionMatrix();l.camera.position.set(x,y,z);l.controls.target.set(a,b,c);l.controls.update();window.__setSignalTime?.(9);
      },[pose,s.id==='seooreung'?2:labels[id][0]==='visual']);
      await p.waitForTimeout(490);await settle();
      const stats=await p.evaluate(async()=>{
        const l=window.__lab,g=l.photoreal.instance.gov,ts=[];
        for(let i=0,n=g.draws;i<220&&ts.length<16;i++){
          const t=await new Promise(requestAnimationFrame);
          if(n!==g.draws){n=g.draws;ts.push(t)}
        }
        if(ts.length!==16)throw Error('stalled');
        const d=ts.slice(1).map((v,i)=>v-ts[i]).sort((a,b)=>a-b);
        const marks={},district={}, seen=new Set();
        let groups=0,unready=0;
        l.world.group.traverse(o=>{
          if(o.userData.district||/bonseobu|district-(utility|green|corner)/i.test(o.name))district[o.name]=(district[o.name]||0)+1;
          if(!o.isMesh)return;
          for(const m of Array.isArray(o.material)?o.material:[o.material]){
            if(!m.userData.trafficPhoto)continue;
            groups++;seen.add(m);
            if(!(m.map?.image?.width>1&&(m.normalMap||m.clearcoatNormalMap)?.image?.width>1&&m.roughnessMap.image?.width>1))unready++;
          }
        });
        const photo={groups,unready,materials:seen.size};
        const detail={district,eye:[...l.camera.position.toArray()]};
        l.world.group.traverse(o=>{if(o.userData.guidePanel)marks.guides=(marks.guides||0)+1});
        l.world.group.traverse(o=>{
          if(o.userData.utility||o.userData.corner)for(const [x,y,z] of (o.userData.corner??o.userData.utility.feet)){
            const error=Math.abs(y-l.world.postBase(x,z));
            marks.footError=Math.max(error,marks.footError||0);
          }
        });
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
              if(!['saddle','shoe','foot76','plate','eungamSequence','pole76','pole267','lamp','smartPole','secLamp','smartC','trafficPole','cctv','securityDome'].includes(key))continue;
              if((key==='eungamSequence'||key==='plate')&&slot!=='signFace')continue;
              const a=im.instanceMatrix.array;
              if(!a.every(Number.isFinite))anchor.invalid++;
              for(let i=0;i<im.count;i++){
                const t=16*i,x=a[t+12],y=a[t+13],z=a[t+14];
                if(key==='saddle')ends.push([x+a[t+4],y+a[t+5],z+a[t+6]]);
                else if(key==='shoe'||key==='foot76')feet.push([x,y,z]);
                else if(key==='plate'||key==='eungamSequence')plates.push([x,y,z]);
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
        return {detail,photo,surface,ms:+d[7].toFixed(2),calls:window.prevStats?.calls,triangles:window.prevStats?.triangles,
          heap:Math.round(performance.memory.usedJSHeapSize/1048576),...l.renderer.info.memory,marks,
          camera:[...l.camera.position.toArray(),...l.camera.quaternion.toArray(),l.camera.fov,l.camera.zoom]};
      });
      await p.screenshot({path:out+'/'+s.id+'-'+id+'.png',timeout:35000});
      if(stats.photo.unready||stats.marks.noBase||stats.marks.unattached||stats.marks.invalid)throw Error('Unready or detached '+s.id);
      console.log(s.id,id,stats.ms,stats.calls,stats.heap,stats.photo.groups);views.push(stats);
    }
    if(errors.length)throw Error(JSON.stringify(errors).slice(0,510));
    fs.writeFileSync(out+'/'+s.id+'.json',JSON.stringify({labels,poses,views,gate,errors,warnings,target}));
  }
}finally{
  clearTimeout(timer);fs.writeFileSync(out+(only.includes('approaches')?'/last-approaches.json':'/last.json'),JSON.stringify({errors,warnings}));
  await browser.close();
}
