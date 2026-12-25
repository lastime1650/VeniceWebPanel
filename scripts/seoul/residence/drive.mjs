// Same six walks and one road pass in development and production. Do not
// derive the path anew from the image after either camera list is frozen.
import fs from 'node:fs';
import assert from 'node:assert/strict';
export const routes={
  p013:['bailey-east',-10113.6116,-376.79196,-20.62,-57.82,-21,25,-5.72,1.62],
  p014:['bailey-south',-10178.1685,-238.70715,87.05,-32.7,-34,33,-11.65,1.62],
  p023:['ricenz',-2198.68,-1193.127,-10.27,11.62,2.31,32.66,-.71,1.62],
  p024:['foreon',2242.10275,-2263.41661,.95319462,.30235743,-37.71,-26.57,15.12,1.62],
  p097:['sangdo',-15439.42,-304.91,89.81,-3.12,2,78,1.23,1.62],
  p113:['metrobl',-6723.04,-8249.20,.35,-7.50,-4.95,7.16,10.46,1.62],
  p152:['sindonga',-15227.004044,-476.341735,.65907085,-.75208085,-27,10,.16,1.30],
};
export async function drive(p,out,name){
  const r=routes[name];if(!r)return;
  const [id,x,z,dx,dz,start,end,offset,eye]=r;
  const travel=out+'/travel';fs.mkdirSync(travel,{recursive:true});
  const a=dx/Math.hypot(dx,dz),b=dz/Math.hypot(dx,dz);
  const samples=[],N=Math.ceil((end-start)/.8);
  const prev=await p.evaluate(()=>{
    const l=window.__lab;
    const saved=[l.camera.fov,l.camera.aspect,l.walker.position.toArray()];
    l.camera.fov=67;l.camera.updateProjectionMatrix();return saved;
  });
  try{
    for(let i=0;i<=N;i++){
      const u=start+(end-start)*i/N;
      const point=await p.evaluate(async({x,z,a,b,eye,i})=>{
        const lab=window.__lab,w=lab.world,y=w.groundAt(x,z),gov=lab.photoreal.instance.gov;
        const key=Math.floor(x/200)+','+Math.floor(z/200);
        lab.walker.position.set(x,y,z);
        lab.camera.position.set(x,y+eye,z);
        lab.controls.target.set(x+15*a,y+eye+.15,z+15*b);lab.controls.update();
        const last=gov.draws;
        for(let n=0;n<60&&gov.draws===last;n++)await new Promise(requestAnimationFrame);
        const state=w.states.get(key);
        let duplicate=0;
        for(const set of w.skyline.resident.values())for(const cell of set)
          if(cell.mesh.visible&&w.states.get(cell.key)?.group)duplicate++;
        return {i,x,y,z,eye,key,ready:!!state?.group,surface:!!state?.surface,
          duplicate,frame:gov.draws!==last,building:!!w.buildingAt(x,z),object:w.solidAt(x,z)?.name??null};
      },{x:x+u*a-offset*b,z:z+u*b+offset*a,a,b,eye,i});
      samples.push(point);
      if(!i||i===Math.floor(N/2)||i===N){
        point.file=id+'-'+i+'.jpg';
        await p.screenshot({path:travel+'/'+point.file,quality:93,timeout:60000});
      }
    }
    fs.writeFileSync(travel+'/'+id+'.json',JSON.stringify(samples));
    assert(samples.every(v=>Number.isFinite(v.y)),id);
  }finally{
    await p.evaluate(([fov,aspect,walker])=>{
      const l=window.__lab;l.camera.fov=fov;l.camera.aspect=aspect;l.camera.updateProjectionMatrix();
      l.walker.position.fromArray(walker);
    },prev);
  }
}
