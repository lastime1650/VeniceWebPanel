import fs from 'node:fs';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['src/character/world/seoul/pavementCushion.ts'],bundle:true,write:false,format:'esm',minify:true});
const {cushionMesh}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const root='public/seoul-hdroads/fac';
let total=0,max=0,triangles=0,errors=[];
for(const file of fs.readdirSync(root)){
  if(!file.endsWith('.json'))continue;
  for(const r of JSON.parse(fs.readFileSync(root+'/'+file)).items){
    if(r.t!=='C4'||!r.poly||r.poly.length<3)continue;
    total++;
    const base=(x,z)=>.028*x-.065*z;
    const mesh=cushionMesh(r.poly,r.hdg,2.5,base);
    if(!mesh){errors.push([r.id,'empty']);continue}
    const {pos,uvs}=mesh;
    let expected=0,area=0;
    for(let i=0;i<r.poly.length;i++){
      const [x,z]=r.poly[i],[a,b]=r.poly[(i+1)%r.poly.length];
      expected+=((x-r.x)*(b-r.z)-(z-r.z)*(a-r.x))/2;
    }
    assert(uvs.length*3===pos.length*2&&uvs.every(Number.isFinite));
    for(let i=0;i<pos.length;i+=9){
      const cross=(pos[i+3]-pos[i])*(pos[i+8]-pos[i+2])-(pos[i+5]-pos[i+2])*(pos[i+6]-pos[i]);
      assert(cross<0);
      area-=cross*.5;triangles++;
      const lift=pos[i+1]-base(pos[i],pos[i+2]);
      assert(lift>.00799 && lift<.09601);
    }
    const diff=Math.abs(area-Math.abs(expected));
    max=Math.max(max,diff);
    if(diff>1e-5)errors.push([r.id,diff]);
  }
}
const report={total,triangles,max,errors};
fs.writeFileSync('refs/pavement/cushions.json',JSON.stringify(report));
console.log(JSON.stringify(report).slice(0,230));
assert.equal(errors.length,0);
