// Secondary grade-corrected views never replace an immutable before/after pose.
// Door evidence comes from the visible wall attributes and instanced door pulls,
// not from the candidate table or a counter over the surrounding 25 chunks.
import fs from 'node:fs';
import {references} from './views.mjs';
import {CAM_SURF_JS} from '../rv-pose.mjs';
const doorPath='refs/residence/doors-targets.json';
const targets=fs.existsSync(doorPath)?JSON.parse(fs.readFileSync(doorPath,'utf8')):{};
const surveys=new Map();
export async function detail(page,pose,stat,out,name,tag) {
  const ref=references[pose[0]];
  if(ref){
    if(!surveys.has(name)){
      await page.evaluate(CAM_SURF_JS);
      surveys.set(name,await page.evaluate(([x,z,eye])=>{
        const w=window.__lab.world,g=w.groundAt(x,z);
        return {ground:g,height:window.__rvCamY({x,z},g,0,eye),surface:window.__rvSurf,
          inside:!!w.buildingAt(x,z)};
      },[pose[1],pose[3],ref.eye]));
    }
    const field=stat.field={...surveys.get(name)};
    const delta=field.delta=field.height-pose[2];
    if(tag!=='baseline'&&Math.abs(delta)>.18){
      field.file='field-'+pose[0]+'.jpg';
      await page.evaluate(async delta=>{
        const l=window.__lab;
        l.camera.position.y+=delta;l.controls.target.y+=delta;l.controls.update();
        const gov=l.photoreal.instance.gov,draw=gov.draws;
        for(let i=0;i<100&&gov.draws<draw+4;i++)await new Promise(requestAnimationFrame);
      },delta);
      await page.screenshot({path:out+'/'+field.file,quality:94,timeout:60000});
      await page.evaluate(delta=>{
        const l=window.__lab;
        l.camera.position.y-=delta;l.controls.target.y-=delta;l.controls.update();
      },delta);
    }
  }
  if(targets[name])stat.door=await page.evaluate(c=>{
    const lab=window.__lab,w=lab.world,[x,z]=c.target,[nx,nz]=c.normal;
    const [ux,uz]=[-nz,nx];
    const wall=[],hardware=[];
    const inside=!!w.buildingAt(lab.camera.position.x,lab.camera.position.z);
    for(const s of w.states.values())if(s.group)s.group.traverseVisible(o=>{
      const geo=o.geometry;
      if(!geo||!o.isMesh)return;
      if(o.isInstancedMesh && o.name==='seoul-building-details'){
        const a=o.instanceMatrix.array;
        for(let i=0;i<o.count;i++){
          const j=i*16,dx=a[j+12]-x,dz=a[j+14]-z;
          if(Math.abs(dx)>.35||Math.abs(dz)>.35)continue;
          const offset=nx*dx+nz*dz,side=ux*dx+uz*dz;
          if(Math.abs(offset-.135)<.004&&Math.abs(Math.abs(side)-.14)<.004&&Math.abs(a[j+5]-.588)<.002)
            hardware.push(a[j+13]);
        }
      }
      const h=geo.getAttribute('aHome');
      if(!h)return;
      const pos=geo.getAttribute('position'),uv=geo.getAttribute('uv'),seg=geo.getAttribute('aSeg');
      for(let j=0;j<h.count;j+=6){
        if(h.getZ(j)!==c.cm||!h.getX(j))continue;
        const start=uv.getX(j+1)-seg.getX(j+1),d=h.getZ(j)/100-start;
        const xx=pos.getX(j+1)+ux*d,zz=pos.getZ(j+1)+uz*d;
        const gap=Math.hypot(xx-x,zz-z);
        if(gap>.03)continue;
        // facade.ts uses y = uv.y + aSeg.w. On a slope the bottom of the
        // extended wall is lower than the base used by the door and hardware.
        const floor=pos.getY(j+1)-seg.getW(j+1)+(h.getW(j)-200)*.01;
        const role=Math.floor(h.getY(j)/8);
        wall.push({gap,floor,role,era:h.getX(j)%8,finish:Math.floor(h.getX(j)/8),
          cover:c.cm*.01>=start-.002&&c.cm*.01<=uv.getX(j)-seg.getX(j)+.002,
          grade:floor-w.terrain.at(x+nx*.33,z+nz*.33)});
      }
    });
    return {inside,source:c.code,wall,pulls:hardware.length,adjust:wall.length?hardware.map(h=>h-1.143-wall[0].floor):[]};
  },targets[name]);
  stat.residence=await page.evaluate(()=>{
    const T=window.__lab.THREE,l=window.__lab,w=l.world;
    const names={},programs={},sky={maps:0,active:0,missing:[],unlit:[],maxUnits:l.renderer.capabilities.maxTextures,
      materials:0,minUpdates:Infinity,maxUpdates:0};
    const levels={seen:0,issues:0,max:0,examples:[]};
    const plantings=[],cladding={},imports={};
    const local=new Set();
    const loaded=[...w.states.values()].filter(s=>s.group);
    for(const s of loaded){
      const beds=s.group.userData.courtBeds;
      if(beds)plantings.push({key:s.key,...beds});
      const a=s.group.userData.own?.sky;
      if(!a){
        sky.missing.push(s.key);
        // A chunk with no buildings does not need a facade environment.
        // Count actual meshes even if the planner omitted its text diagnostics.
        let facades=0;
        s.group.traverseVisible(o=>{if(o.isMesh&&o.geometry?.getAttribute('aHome'))facades++});
        if(facades||s.group.userData.textStats?.buildings)sky.unlit.push({key:s.key,facades});
        continue;
      }
      const v=a.texture.version;
      sky.minUpdates=Math.min(sky.minUpdates,v);
      sky.maxUpdates=Math.max(sky.maxUpdates,v);
      sky.maps++;
      if(a.texture.image.width===352&&a.seen.has(s.key))sky.active++;
    }
    if(!sky.maps)sky.minUpdates=0;
    for(const s of loaded)s.group.traverse(o=>{
      if(o.isMesh&&o.userData.surveyModel){
        const k=o.parent?.name??'unknown';
        imports[k]=(imports[k]||0)+1;
      }
    });
    const pv=new T.Matrix4().multiplyMatrices(l.camera.projectionMatrix,l.camera.matrixWorldInverse);
    const f=new T.Frustum().setFromProjectionMatrix(pv);
    let facades=0,portions=0,home=0,maplePanes=0;
    for(const s of w.states.values())if(s.group)s.group.traverseVisible(o=>{
      if(!o.isMesh)return;
      if(o.isInstancedMesh&&o.userData.tier1?.mapleService){
        const a=o.instanceMatrix.array;
        for(let j=0;j<16*o.count;j+=16){
          const x=a[j+12]+9054.15,z=a[j+14]+934.95;
          if(Math.abs(Math.hypot(a[j+8],a[j+10])-.014)>.0001)continue;
          if(Math.abs(x*.6312714-z*.775562-.068)>.002)continue;
          const u=x*.775562+z*.6312714;
          if(Math.min(Math.abs(u-9.78),Math.abs(u-12.948))<.002)maplePanes++;
        }
      }
      const g=o.geometry;
      if(g?.getAttribute('aHome')){
        facades++;
        const materials=Array.isArray(o.material)?o.material:[o.material];
        for(const m of materials){
          const key=m.customProgramCacheKey().slice(0,55);
          sky.materials++;
          programs[key]=(programs[key]??0)+1;
        }
        if(f.intersectsObject(o)){
          portions++;
          const h=g.getAttribute('aHome');
          // Check the actual wall slice in front of the current camera, even
          // for buildings that have no manually selected detail view.
          const pos=g.getAttribute('position'),uv=g.getAttribute('uv'),seg=g.getAttribute('aSeg');
          for(let i=0;i<h.count;i+=6){
            if(!h.getX(i))continue;
            home++;
            const style=(h.getX(i)>>3)&31;
            if(style)cladding[style]=(cladding[style]??0)+1;
            if(!h.getZ(i))continue;
            const x=pos.getX(i+1),z=pos.getZ(i+1);
            const len=uv.getX(i)-uv.getX(i+1);
            if(len<.02)continue;
            const ux=(pos.getX(i)-x)/len,uz=(pos.getZ(i)-z)/len;
            const d=h.getZ(i)*.01-(uv.getX(i+1)-seg.getX(i+1));
            const a=x+ux*d+uz*.33,b=z+uz*d-ux*.33;
            const dist=Math.hypot(l.camera.position.x-a,l.camera.position.z-b);
            if(dist>252)continue;
            const key=Math.round(a*20)+'/'+Math.round(b*20);
            if(local.has(key))continue;
            local.add(key);
            const y=pos.getY(i+1)-seg.getW(i+1)+(h.getW(i)-200)*.01;
            const bed=w.surfaceBase(a,b),ground=w.terrain.at(a,b);
            const delta=y-bed;
            levels.seen++;
            levels.max=Math.max(levels.max,Math.abs(delta));
            if(Math.abs(delta)>.04){
              levels.issues++;
              if(levels.examples.length<6)levels.examples.push({chunk:s.key,a,b,y,bed,ground,delta,dist});
            }
          }
        }
      }
      if(/estate|residen|perla|foreon|lagrande|onbit|metrobl|court-bed|ricenz|jangseung|miseong|magok17|asterium|maple|geonyeong|parking-court/i.test(o.name)){
        const k=o.name.split(':')[0].slice(0,50);
        names[k]=(names[k]||0)+1;
      }
    });
    const gocheok=loaded.find(s=>s.group.userData.gocheokBoundary)?.group.userData.gocheokBoundary;
    return {facades,portions,home,programs,names,sky,levels,plantings,cladding,imports,maplePanes,gocheok};
  });
}
