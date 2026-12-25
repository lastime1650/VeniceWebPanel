/** On-site ornamental beds. The kerb changes with grade. A planting
 * centre is reserved even across a 200 m loading boundary so that the
 * background canopy and this layer never grow through one another. */
import * as THREE from 'three';
import { formAsset,type FieldTree } from './treeModels';
import { gardenMaterials,Patch,Rods,tripod,type H,type V } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';
import { courtSoilAt,courtSoilIn,soilNear } from './estateCourtSoil';
import { groveCourt,gardenShade } from './groveCourt';

type Check=(x:number,z:number,r:number)=>boolean;
function grade(H:H,x:number,z:number){
  const a=Math.floor(x*.2)*5,b=Math.floor(z*.2)*5,u=(x-a)*.2,v=(z-b)*.2;
  const A=H(a,b),B=H(a+5,b),C=H(a,b+5),D=H(a+5,b+5);
  return u+v<=1?A+(B-A)*u+(C-A)*v:D+(C-D)*(1-u)+(B-D)*(1-v);
}
let leaf:THREE.MeshStandardMaterial|undefined;
// Tufts by the cut stone, with curved, tapering leaf blades and no
// photos or alpha cards. Leaf colours follow the irrigated summer beds.
function grass(p:Patch,x:number,y:number,z:number,seed:number,h:number){
  const phase=seed*4.278;
  for(let j=0;j<10;j++){
    const a=phase+j*2.39996,v=Math.sin(a),u=Math.cos(a);
    const r=.021+.058*j*.1,t=.58+.223*Math.sin(j*13.4+phase)+.4*(1-j*.1);
    const w=.012+.006*Math.cos(a*1.572),k=h*t;
    const vert=(s:number,off:number):V=>{
      const d=r+k*(.037*s+.51*s*s);
      return [x+u*d-v*off,y+k*(s-.35*s*s),z+v*d+u*off];
    };
    p.tint=[.041+.023*t,.093+.083*t,.019];
    p.quad(vert(0,-w*.54),vert(0,w*.54),vert(.52,w),vert(.52,-w));
    p.tint=[.11+.065*t,.174+.087*t,.034+.016*t];
    p.tri(vert(.52,-w),vert(.52,w),vert(1,0));
  }
}
export function courtBeds(g:THREE.Group,x0:number,z0:number,H:H,beds:Understory[],
  trees:Record<string,FieldTree[]>,posts:Rods,ties:Rods,blocked:Check){
  const soils=courtSoilIn(x0,z0);
  if(!soils)return 0;
  const earth=new Patch(),rim=new Patch(),green=new Patch(),rush=new Patch();
  earth.rockAngle=rim.rockAngle=green.rockAngle=0;
  const start=beds.length;
  const owns=(x:number,z:number)=>x>=x0&&x<x0+200&&z>=z0&&z<z0+200;
  const stats={trees:0,shrubs:0,tufts:0,rejected:0,sites:[] as string[]};
  for(const s of soils){
    if(!soilNear(s,x0,z0))continue;
    const {sections,point,fill,roots,h}=s;
    const first=sections[0][0],last=sections[sections.length-1][0];
    const base=(x:number,z:number)=>grade(H,x,z)+h;
    const ground=(u:number,v:number,offset=0):V=>{
      const [x,z]=point(u,v);
      return [x,base(x,z)+offset,z];
    };
    const mound=(u:number,f:number,lift=0):V=>{
      const [a,b]=courtSoilAt(s,u);
      return ground(u,a+f*(b-a),lift);
    };
    const border=(a:V,b:V,c:V,d:V)=>{
      const at=(p:V,off:number):V=>[p[0],p[1]+off,p[2]];
      rim.quad(at(a,-h-.08),at(b,-h-.08),at(b,.055),at(a,.055));
      rim.quad(at(a,.055),at(b,.055),at(d,.055),at(c,.055));
      rim.quad(at(c,.055),at(d,.055),at(d,-.021),at(c,-.021));
    };
    let visible=false;
    // Breakpoints are shared across chunk boundaries and at profile changes.
    // The low walls follow the georeferenced edge even at rounded corners.
    const cuts=[first];
    for(let i=1;i<sections.length;i++){
      const u=sections[i-1][0],v=sections[i][0],n=Math.ceil((v-u)/.57);
      for(let j=1;j<=n;j++)cuts.push(u+(v-u)*j/n);
    }
    for(const f of [.025,.08,.18,.3,.46,.7])if(f<s.rounded){
      cuts.push(first+f,last-f);
    }
    cuts.sort((a,b)=>a-b);
    const plan=groveCourt(s,cuts);
    const body=fill==='lawn'||fill==='border'?green:earth;
    const from=body.vertexBegin();
    for(let j=1;j<cuts.length;j++){
      const u=cuts[j-1],v=cuts[j];
      if(v-u<.001)continue;
      const t=(u+v)*.5,[cx,,cz]=mound(t,.5);
      if(!owns(cx,cz))continue;
      visible=true;
      const w=Math.max(...[u,v].map(t=>{const [a,b]=courtSoilAt(s,t);return b-a;}));
      const n=Math.ceil(w/1.2);
      for(let k=0;k<n;k++){
        const l=k/n,r=(k+1)/n;
        body.quad(mound(u,l),mound(u,r),mound(v,r),mound(v,l));
        if(j===1)border(mound(u,l),mound(u,r),mound(u+.08,l),mound(u+.08,r));
        if(j===cuts.length-1)border(mound(v,r),mound(v,l),mound(v-.08,r),mound(v-.08,l));
      }
      for(const f of [0,1]){
        const edge=(t:number)=>{
          const [a,b]=courtSoilAt(s,t);
          return ground(t,f?b-.087:a+.087);
        };
        border(mound(u,f),mound(v,f),edge(u),edge(v));
      }
    }
    if(visible){
      body.shadeFrom(from,(x,z)=>gardenShade(plan,x,z));
      stats.sites.push(s.id);
    }
    for(const [u,v,kind,height,d,support=true] of roots){
      const [x,z]=point(u,v);
      if(!owns(x,z))continue;
      if(blocked(x,z,.48)){stats.rejected++;continue;}
      // A round, non-flowering crown for the low ornamental trees.
      const id=formAsset(kind==='cherry'?'chestnut':kind,x,z);
      const ry=2.47*u+7.73*v;
      (trees[id]??=[]).push({x,z,y:base(x,z)-.09,h:height+.09,cw:d,ry});
      if(support)tripod(posts,ties,base,x,z,height,d,ry);
      stats.trees++;
    }
    for(const {x,z,r,h,form,angle} of plan){
      if(!owns(x,z))continue;
      if(blocked(x,z,r)){stats.rejected++;continue;}
      if(form<0){
        grass(rush,x,base(x,z)-.018,z,angle,h);
        stats.tufts++;
      }else beds.push({x,z,y:base(x,z),d:r*2,h,form,ry:angle,support:base});
    }
  }
  if(stats.sites.length||stats.trees||stats.tufts||beds.length!==start){
    stats.shrubs=beds.length-start;
    g.userData.courtBeds=stats;
    const mat=gardenMaterials();
    earth.put(g,'court-bed-mulch',mat.soil);
    green.put(g,'court-bed-lawn',mat.grass);
    rim.put(g,'court-bed-stone',mat.kerb);
    leaf??=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.87,side:THREE.DoubleSide});
    rush.put(g,'court-bed-sedge',leaf);
  }
  return stats.trees;
}
