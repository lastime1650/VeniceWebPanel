/** Roadview 45 over the surveyed F004 #1436223 face, 48 inside B002 #0144440.
 * Positions along the measured faces and individual heights are inferred.
 * Keep the original DTM, the observed canopy points and the path polygons. */
import type * as THREE from 'three';
import { gardenMaterials,Patch,type H,type V } from './estateGardenKit';
import { estatePlayBlocked } from './estatePlay';
import type { Understory } from './estateGardenPlants';
import { formAsset,type FieldTree } from './treeModels';
type XY=[number,number];
type Guard=(x:number,z:number,r:number)=>boolean;
const daechi:XY[]=[[-4935.62,749.14],[-4930.46,745.43],[-4903.71,716.85],
  [-4899.42,710.02],[-4893.89,699.24],[-4877.44,690.39]];
const imkwang:XY[]=[[-22245.05,-4165.73],[-22243.91,-4184.22],[-22241.75,-4216.33]];
// Signed clear depth from the measured retaining line to C038 #21268.
// Compress the rear slope where the playground meets the inside of the wall.
const depthLimit=[[0,4.22],[3,4.22],[6.35,3.66],[9,2.93],[12,1.97],[16,.75],
  [17,.68],[19.9,.79],[21,1.23],[23,2.91],[25.8,4.22]];
function setback(s:number){
  for(let i=1;i<depthLimit.length;i++){
    const [a,A]=depthLimit[i-1],[b,B]=depthLimit[i];
    if(s<=b)return A+(B-A)*(s-a)/(b-a);
  }
  return 4.22;
}

export function marginIn(x0:number,z0:number){
  return x0===-5000&&z0===600||x0===-22400&&(z0===-4400||z0===-4200);
}
// Disable only SCG1 inferred trunk/hedge centres in the rebuilt strip.
export function marginOriginal(x:number,z:number){
  if(x< -4941||x> -4877||z<684||z>750)return false;
  for(let i=1;i<daechi.length;i++){
    const [a,b]=daechi[i-1],[c,d]=daechi[i];
    const l=Math.hypot(c-a,d-b);
    const u=((x-a)*(c-a)+(z-b)*(d-b))/l,v=((x-a)*(d-b)-(z-b)*(c-a))/l;
    if(v>=-.12&&v<=5&&u>=-1.35&&u<=l+1.35)return true;
  }
  return false;
}
export function marginPlanting(g:THREE.Group,x0:number,z0:number,H:H,
  beds:Understory[],trees:Record<string,FieldTree[]>,blocked:Guard){
  if(!marginIn(x0,z0))return 0;
  const tall=x0===-5000,line=tall?daechi:imkwang;
  const owned=(p:V)=>p[2]>=z0&&p[2]<z0+200;
  const free=(p:V,r:number)=>!blocked(p[0],p[2],r)&&!estatePlayBlocked(p[0],p[2],r);
  const turf=new Patch(),earth=new Patch();
  turf.rockAngle=earth.rockAngle=0;
  const normal=(i:number):XY=>{
    const [x,z]=line[i-1],[u,v]=line[i],l=Math.hypot(x-u,z-v)*(tall?1:-1);
    return [(v-z)/l,(x-u)/l];
  };
  const normals=line.map((_,i):XY=>{
    if(!i||i===line.length-1)return normal(i||1);
    const [a,b]=normal(i),[c,d]=normal(i+1),m=1+a*c+b*d;
    return [(a+c)/m,(b+d)/m];
  });
  const stations=tall?[2.39,6.85,11.77,16.29,21.41,26.79,31.94,37.27,42.38,
    47.03,52.17,57.61,62.08,67.65,72.86,79.67]:[2.61,7.86,13.53,18.03,43.36,48.21];
  let offset=0,count=0;
  const first=beds.length;
  for(let i=1;i<line.length;i++){
    const [x,z]=line[i-1],[u,v]=line[i];
    const [a,b]=normals[i-1],[c,d]=normals[i],l=Math.hypot(x-u,z-v);
    const at=(s:number,r:number):V=>{
      const t=(s-offset)/l;
      const X=x+(u-x)*t,Z=z+(v-z)*t;
      const reach=tall?.123+(r-.123)*(setback(s)-.123)/4.097:r;
      const U=X+reach*(a+(c-a)*t),V=Z+reach*(b+(d-b)*t);
      let y=H(U,V)+.048;
      if(tall){
        const top=H(X,Z)+2.91-.044*r;
        y=top+(y-top)*Math.max(0,Math.min(1,(r-2.73)/1.45));
      }
      return [U,y,V];
    };
    const n=Math.ceil(l/.65);
    for(let j=0;j<n;j++){
      const start=offset+l*j/n,end=offset+l*(j+1)/n,s=(start+end)/2;
      const base=at(s,.84);
      if(!owned(base)||!free(base,tall?.18:.54))continue;
      // Surveyed hydrant at the playground return.
      if(!tall&&Math.hypot(base[0]+22242.42,base[2]+4190.57)<1.36)continue;
      const rings=tall?[.123,1.57,2.73,4.22]:[.22,1.45];
      for(let k=1;k<rings.length;k++){
        const a=rings[k-1],b=rings[k];
        const A=at(start,a),B=at(end,a),C=at(end,b),D=at(start,b);
        turf.quad(A,D,C,B);
        if(tall&&(i===1&&j===0||i===line.length-1&&j===n-1)){
          const p=j===0?A:B,q=j===0?D:C;
          earth.quad(p,q,[q[0],H(q[0],q[2])-.12,q[2]],[p[0],H(p[0],p[2])-.12,p[2]]);
        }
      }
      const p=at(s,(tall?.78:.76)+.073*Math.sin(s*3.29));
      if(tall&&setback(s)<2.31)continue;
      const h=tall?.70+.27*Math.cos(s*1.51):.62+.19*Math.sin(3.34*s);
      if(!tall&&stations.some(q=>Math.abs(s-q)<.52))continue;
      const diameter=tall?1.02:.86;
      beds.push({x:p[0],z:p[2],y:p[1]-.04,h,d:diameter,form:6,ry:s*4.6});
    }
    for(const s of stations){
      if(s<offset||s>=offset+l)continue;
      const depth=tall?1.96+.44*Math.sin(1.87*s):1.12;
      const p=at(s,depth);
      if(!owned(p)||!free(p,.4))continue;
      if(tall&&setback(s)<1.04)continue;
      const h=tall?8.56+1.91*Math.sin(s*.58):6.53+.61*Math.cos(.83*s);
      const cw=tall?7.05+1.22*Math.sin(1.33*s):2.12;
      const species=tall?(s%3>2?'chestnut':s%3>1?'zelkova':'zelkovaM'):'pine';
      const key=formAsset(species,p[0],p[2]);
      (trees[key]??=[]).push({x:p[0],z:p[2],y:p[1]-.21,h,cw,ry:s*1.84});
      count++;
    }
    offset+=l;
  }
  const m=gardenMaterials();
  turf.put(g,'estate-margin-turf',m.grass);
  earth.put(g,'estate-margin-end',m.soil);
  g.userData.estateMargin={shrubs:beds.length-first,trees:count};
  return count;
}
