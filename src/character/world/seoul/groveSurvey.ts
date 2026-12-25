/**
 * Two winter-view corrections. Every input below has a matching, inferred
 * SCG1 centre on L3 turf and a measured road/parcel section. Dropping the
 * source centre disables the correction. No green mask outside those plots.
 * See scripts/seoul/residence/grove-survey.py and grove-survey.mjs.
 */
import type { Group } from 'three';
import { Patch,gardenMaterials,type V,type H } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';

type Site={
  id:number;origin:[number,number];u:[number,number];
  root:[number,number,number];aim?:[number,number];height:number;width:number;
  turf:[number,number,number,number];
};
type Plant={x:number;z:number;form:number;h:number;d:number;source:number};
const sites:Record<string,Site>={
  // Cheonggu 101, inside the western brick wall B002 #20095.
  '-22200,0':{id:51,origin:[-22108.6198,99.008],u:[-.31502740858,.94908257378],
    root:[-22118.5,102.5,5],height:9.55,width:4.10,turf:[3.74,12.51,6.24,9.12]},
  // West lawn beside the inner car park. Never span the entrance or
  // the unconfirmed parking islands in front of the apartment.
  '-5000,-16800':{id:53,origin:[-4989.2153,-16644.2951],u:[.962941033,-.26971200745],
    // Same range as the old L3 guess, bearing 197.75 degrees measured
    // at the common trunk in the 149, 194 and 239 degree panoramas.
    root:[-4999.5,-16617.5,2],aim:[-4997.965,-16616.960],
    height:6.41,width:3.60,turf:[-17.21,-12.52,22.73,27.96]}
};
export function groveSurvey(g:Group,x0:number,z0:number,plants:Plant[],H:H,beds:Understory[],
    blocked:(x:number,z:number,pad:number)=>boolean,edge:(x:number,z:number,pad:number)=>boolean){
  const s=sites[x0+','+z0];
  if(!s)return;
  const [X,Z,form]=s.root;
  const row=plants.find(t=>t.x===X&&t.z===Z&&t.form===form&&t.source===3);
  const [x,z]=s.aim??[X,Z];
  if(!row||blocked(x,z,s.width*.5)||edge(x,z,s.width*.5))return;
  const [a,b,c,d]=s.turf;
  const [u,v]=s.u;
  const n=Math.ceil((b-a)/.64),m=Math.ceil((d-c)/.64);
  const base=(x:number,z:number)=>H(x,z)+.043;
  const point=(i:number,j:number):V=>{
    const x=s.origin[0]+u*i-v*j,z=s.origin[1]+v*i+u*j;
    return [x,base(x,z),z];
  };
  const pt=(i:number,j:number)=>point(a+(b-a)*i/n,c+(d-c)*j/m);
  // If any newly registered access or facility reaches this small plot,
  // keep the original point and no extra planting. No offset search.
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
    const [x,,z]=pt(i+.5,j+.5);
    if(edge(x,z,.461))return;
  }
  const sod=new Patch();
  sod.rockAngle=0;
  const skirt=(p:V,q:V)=>{
    sod.tint=[.41,.437,.327];
    sod.quad(p,q,[q[0],q[1]-.193,q[2]],[p[0],p[1]-.193,p[2]]);
  };
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
    const A=pt(i,j),B=pt(i+1,j),C=pt(i+1,j+1),D=pt(i,j+1);
    sod.tint=[.749,.874,.703];sod.quad(A,B,C,D);
    if(!j)skirt(A,B);if(!i)skirt(D,A);
    if(i===n-1)skirt(B,C);if(j===m-1)skirt(C,D);
  }
  sod.put(g,'estate-observed-turf-'+s.id,gardenMaterials().grass);
  if(s.id===51){
    // A low clipped band seen through the slats at 239°. Its samples are
    // interpolation along a single visible span, not individual survey fixes.
    for(let i=0;i<7;i++){
      const [x,y,z]=point(4.64+i*.428,6.77);
      const h=[.34,.403,.427,.46,.438,.397,.313][i];
      beds.push({x,y,z,d:.692,h,form:5,ry:i*2.39996,support:base});
    }
  }
  g.userData.groveSurvey=s.id;
  return {row,replacement:{...row,x,z,form:1,d:s.width,h:s.height}};
}
