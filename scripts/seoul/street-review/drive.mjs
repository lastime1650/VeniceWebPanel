import fs from 'node:fs';
import assert from 'node:assert/strict';
// A short moving camera pass within the resident area, independent of the panorama lens.
export async function drive(p,out,id){
  const routes=id==='eco'?[['eco',-8109.96315,4384.45813,45.88,69,166,-.85,1.3]]:
    [['school',-9022.847216,-855.533153,39.659827,-26,40,-.87,1.3],
     ['walk',-9022.847216,-855.533153,39.659827,-4,31,2.12,1.86]];
  const travel=out+'/travel';fs.mkdirSync(travel,{recursive:true});
  for(const [label,x,z,angle,start,end,u,eye] of routes){
    const samples=[];
    for(let s=start;s<=end;s++){
      const f=await p.evaluate(async({x,z,angle,s,u,eye})=>{
        const l=window.__lab,w=l.world,a=angle*Math.PI/180,c=Math.cos(a),d=Math.sin(a);
        const X=x+s*d+u*c,Z=z-s*c+u*d,y=w.terrain.at(X,Z),key=Math.floor(X/200)+','+Math.floor(Z/200);
        l.camera.position.set(X,y+eye,Z);l.controls.target.set(X+18*d,y+eye,Z-18*c);l.controls.update();
        const gov=l.photoreal.instance.gov,prev=gov.draws;
        for(let j=0;j<24&&gov.draws===prev;j++)await new Promise(r=>requestAnimationFrame(r));
        const state=w.states.get(key);
        return {s,x:X,z:Z,y,eye,ready:!!state?.group&&!!state?.surface,key,frame:gov.draws!==prev};
      },{x,z,angle,s,u,eye});
      assert(f.ready&&f.frame&&Number.isFinite(f.y),label+' at '+s);
      samples.push(f);
      if(s===start||s===end||s===Math.floor(.5*(end+start)))await p.screenshot({path:travel+'/'+label+'-'+s+'.jpg',quality:92});
    }
    fs.writeFileSync(travel+'/'+label+'.json',JSON.stringify(samples));
  }
}
