// Seooreung-ro residence 66, pan-149 / 194 / 239. Local coordinates follow
// the surveyed 16.63 m recessed north frontage. The south doorway stays clear.
import * as THREE from 'three';
import { gardenMaterials, Patch, type H, type V } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';
import type { XY } from './districtGreenSurvey';

export const atHospital=(s:number,d:number):XY=>[
  -16886.8+.59228*s+.80574*d, -11329.15+.80574*s-.59228*d
];
export const hospitalRise=.696;
export const hospitalRim:XY[]=[
  [-2.1,-4.1],[-2.1,1.57],[-2.01,2.12],[-1.76,2.55],[-1.27,2.87],
  [-.72,2.96],[13.74,2.96],[15.36,2.69],[15.36,.39],[-.39,.39],[-.39,-4.1]
].map(([s,d])=>atHospital(s,d));

// Small specimens in the stone bed. The canopy profiles in the photographs
// support these shapes, not botanical identification.
export const hospitalTrees=[
  [-1.52,-1.82,6,7.18,2.44],[-.77,1.88,8,4.29,3.12],
  [4.36,1.84,8,4.78,3.04],[8.97,1.86,8,5.53,3.25],[12.83,1.74,6,5.36,2.91],
].map(([s,d,k,h,cw])=>{
  const [x,z]=atHospital(s,d);
  return {x,z,k,h,cw};
});
export const hospitalSeats=[[2.43,5.33,1.48],[5.79,5.12,2.42],[9.16,5.15,2.12]];

export function hospitalFront(g:THREE.Group, H:H, plants:Understory[], support:H) {
  const stone=new Patch(), wood=new Patch(), materials=gardenMaterials();
  stone.rockAngle=wood.rockAngle=.21;
  // Low timber-faced seats with stone caps in front of the side planter.
  // Step their bases into the apron so a grade change cannot expose a gap.
  const pt=(s:number,d:number,y:number):V=>{
    const [x,z]=atHospital(s,d);
    return [x,H(x,z)+y,z];
  };
  const block=(m:Patch,s:number,d:number,w:number,b:number,y0:number,y1:number)=>{
    const a=pt(s,d,y1), c=pt(s+w,d+b,y1), e=pt(s+w,d,y1), f=pt(s,d+b,y1);
    m.quad(a,e,c,f);
    const front=pt(s,d+b,y0), back=pt(s+w,d,y0);
    m.quad(a,pt(s,d,y0),back,e);
    m.quad(e,back,pt(s+w,d+b,y0),c);
    m.quad(c,pt(s+w,d+b,y0),front,f);
    m.quad(f,front,pt(s,d,y0),a);
  };
  for (const [s,d,w] of hospitalSeats) {
    const n=Math.ceil(w/.118);
    block(wood,s-w/2,d-.375,w,.75,-.18,.66);
    for (let i=0;i<n;i++) block(wood,s-w/2+i*w/n,d+.372,w/n-.009,.026,.134,.663);
    block(stone,s-w/2-.026,d-.427,w+.052,.854,.662,.737);
  }
  // The short return and the front row use the same planting surface.
  for(const [s0,d0,s1,d1,height] of [
    [-1.27,-3.35,-1.27,.96,.65],[-.94,1.83,14.51,1.76,.84],
    [-.62,2.31,14.39,2.25,.57],[.4,1.08,14.18,1.12,.69]
  ]) {
    const n=Math.ceil(Math.hypot(s1-s0,d1-d0)/.53);
    for(let i=0;i<=n;i++){
      const [x,z]=atHospital(s0+(s1-s0)*i/n,d0+(d1-d0)*i/n);
      if(hospitalTrees.some(t=>Math.hypot(x-t.x,z-t.z)<.41))continue;
      const y=support(x,z);
      if(Number.isFinite(y))plants.push({x,z,y,support,d:.96,h:height+.089*Math.sin(i*1.218),
        ry:i*2.399+height,form:5});
    }
  }
  stone.put(g,'district-green/seat-caps',materials.kerb,true);
  wood.put(g,'district-green/seat-timber',materials.support,true);
}
