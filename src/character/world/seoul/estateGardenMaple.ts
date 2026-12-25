/**
 * 메이플자이. 단지 순환로 w1580978071, 지하주차장 n14389672254·w1580978072.
 * 2026-07-01 거리뷰 Y0Vc4hhjSLQSDqDri9IQuQ의 흰 연석과 블록 포장,
 * 낮은 쪽에서 보인 경사 유리 지붕·하부 기단과 겹식재를 대조했다.
 */
import * as THREE from 'three';
import { mapleScreen, mapleConifers, row } from './estateGardenScreen';
import { gardenMaterials, Patch, Rods, tripod, type H, type V } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';
import { formAsset, treeAoHook, type FieldTree } from './treeModels';
const cos=.78023,sin=.62549;
function xy(u:number,v:number):[number,number]{return [-9048.65+u*cos-v*sin,-947.05+u*sin+v*cos];}
const loop=[
  [31.42,9.33],[15.43,-4.55],[11.4,-7.61],[7.14,-7.61],[-2.33,2.97],[-1.62,5.57],[20.17,22.5]
].map(([x,z])=>new THREE.Vector3(x-9053,0,z-946.3));
// Pull the kerb ends back from the two unmodified continuations toward the entrance.
loop[0].lerp(loop[1],.095);
loop[6].lerp(loop[5],.074);
let stripe:THREE.MeshStandardMaterial|undefined;
const saplingMaterials=new WeakMap<THREE.MeshStandardMaterial,THREE.MeshStandardMaterial>();
/** The five newly supported specimens in the observed bend have sparse,
 * translucent outer leaves. Do not retint shared tree or impostor materials. */
export function mapleFoliage(group:THREE.Group){
  group.addEventListener('childadded',event=>{
    const o=event.child;
    if(!(o instanceof THREE.InstancedMesh)||!o.name.endsWith(':leaves'))return;
    const m=o.material;
    if(!(m instanceof THREE.MeshStandardMaterial))return;
    let bright=saplingMaterials.get(m);
    if(!bright){
      bright=m.clone();
      bright.userData={...m.userData};
      bright.color.setRGB(1.09,1.31,.77);
      bright.alphaTest=.545;
      bright.alphaToCoverage=true;
      bright.customProgramCacheKey=()=> 'mapleCourtLeafAO';
      treeAoHook(bright,'attr');
      saplingMaterials.set(m,bright);
    }
    o.material=bright;
  });
}
// The first existing low shrub on the outside bend now sits on the raised
// mulch rather than directly on the earth triangles.
export function mapleBedLift(x:number,z:number){
  const dx=x+9048.65,dz=z+947.05;
  const u=dx*cos+dz*sin,v=dz*cos-dx*sin;
  return u>-7.73&&u< -6.37&&v> -4.91&&v<5.18?.182:0;
}
export function mapleCourt(g:THREE.Group,H:H,ground:H,beds:Understory[],posts:Rods,ties:Rods,
  field:Record<string,FieldTree[]>,blocked:(x:number,z:number,r:number)=>boolean){
  const curb=new Patch(),mark=new Patch();
  const road=new Patch(),earth=new Patch(),pale=new Patch(),grey=new Patch();
  for(const part of [curb,road,earth,pale,grey])part.rockAngle=0;
  const mat=gardenMaterials();
  // A narrow wearing course above the existing 0.10 m service road. Restrict the
  // detail to the turn seen from within the court, leaving both ramp approaches clear.
  const normals=loop.slice(1).map((p,j)=>{
    const v=p.clone().sub(loop[j]).normalize();
    return new THREE.Vector3(v.z,0,-v.x);
  });
  const joins=loop.map((_,i)=>{
    const a=normals[Math.max(0,i-1)],b=normals[Math.min(i,normals.length-1)];
    return a.clone().add(b).multiplyScalar(1/(1+a.dot(b)));
  });
  const steps:((offset:number,height:number)=>V)[]=[];
  const add=(p:THREE.Vector3,inside:THREE.Vector3,outside:THREE.Vector3)=>{
    steps.push((offset,height)=>{
      const dir=offset<0?outside:inside;
      const x=p.x+offset*dir.x,z=p.z+offset*dir.z;
      return [x,H(x,z)+height,z];
    });
  };
  // A spline through this short bend can fold its inner edge into the lane.
  // Mitre the inside and sample a constant-radius arc around the outside.
  normals.forEach((dir,i)=>{
    const p=loop[i],q=loop[i+1];
    const n=Math.ceil(p.distanceTo(q)/.81);
    if(i>0)for(let j=1;j<8;j++){
      add(p,joins[i],normals[i-1].clone().lerp(dir,j/8).normalize());
    }
    for(let j=0;j<=n;j++){
      add(p.clone().lerp(q,j/n),joins[i].clone().lerp(joins[i+1],j/n),dir);
    }
  });
  const n=steps.length-1;
  const edge=steps.map((step,k)=>{
    // Round only the inside curb of the observed planting island. An average
    // of points inside this convex turn keeps the clearance to the road.
    return (d:number,h:number):V=>{
      if(d<=0)return step(d,h);
      const radius=Math.min(k,n-k,15);
      let x=0,z=0,sum=0;
      for(let j=-radius;j<=radius;j++){
        const w=radius+1-Math.abs(j);
        const p=steps[k+j](d,h);
        x+=p[0]*w;z+=p[2]*w;sum+=w;
      }
      x/=sum;z/=sum;
      return [x,H(x,z)+h,z];
    };
  });
  const [mx,mz]=xy(10,0);
  const center:V=[mx,H(mx,mz)+.19,mz];
  for(let k=0;k<n;k++){
    const a=edge[k],b=edge[k+1];
    const band=(m:Patch,l:number,r:number,y:number)=>m.quad(a(l,y),b(l,y),b(r,y),a(r,y));
    band(road,-2.33,2.33,.139);
    for(const side of [-1,1]){
      band(mark,2.07*side,2.16*side,.148);
      band(curb,2.33*side,2.50*side,.26);
      for(const d of [2.33,2.50]){
        curb.quad(a(d*side,-.11),b(d*side,-.11),b(d*side,.26),a(d*side,.26));
      }
    }
    earth.tri(a(2.5,.19),b(2.5,.19),center);
    // Short paving border. The photos only show the two tones on the outer edge.
    band(grey,-2.83,-2.50,.26);
    band(pale,-3.55,-2.83,.26);
    pale.quad(a(-3.55,.26),b(-3.55,.26),b(-3.55,-.11),a(-3.55,-.11));
  }
  mapleScreen(g,H,xy);
  function hedge(u:number,v:number,d:number,h:number,form=8){
    const [x,z]=xy(u,v);
    if(!blocked(x,z,d*.5))beds.push({x,z,y:ground(x,z)+.17,h,d,form,ry:3.1*Math.cos(u*11.74+v)});
  }
  for(let k=0;k<25;k++){
    const v=-5.55+k*.427;
    hedge(Math.min(1.43,.84+.043*v*v),v,1.34+.13*Math.cos(k*4)-(k===0?.092:0),.82+.13*Math.cos(k*.64));
    if(Math.abs(v)<3.6)hedge(1.55,v+.13,1.06,.65+.19*Math.cos(k*.62));
  }
  for(let k=0;k<51;k++){
    const u=2.41+k*.47;
    if(k<44)hedge(u,-5.66+.12*Math.sin(u*3.66),1.3+.09*Math.cos(u*4),.63+.14*Math.sin(u*2.23));
    if(!row.some(([a])=>Math.abs(u-a)<.39))
      hedge(u,5.16+.031*Math.sin(u*3.66),.91+.087*Math.cos(u*4),.63+.14*Math.sin(u*2.23));
  }
  for(let k=0;k<28;k++){
    const u=6.01+k*.455;
    if(Math.abs(u-10.52)>.34)hedge(u,12.52,.566+.039*Math.cos(u*4),.83+.194*Math.sin(u*.73));
  }
  // The rounded hedge on the outer rim has a second, lower skirt. Derive
  // its exact plan from the same filleted curb instead of a second spline.
  for(let k=0;k<n;k++){
    const p=edge[k](2.5,.19),q=edge[k+1](2.5,.19);
    const span=Math.hypot(p[0]-q[0],p[2]-q[2]);
    if(span<.145)continue;
    const du=((p[0]+q[0])*.5+9048.65),dv=((p[2]+q[2])*.5+947.05);
    const u=du*cos+dv*sin;
    if(u>15.3||u<-.54)continue;
    const tx=(q[0]-p[0])/span,tz=(q[2]-p[2])/span;
    const r=.449+.049*Math.cos(3.71*k);
    const x=p[0]*.5+q[0]*.5+tz*r,z=p[2]*.5+q[2]*.5-tx*r;
    if(blocked(x,z,.36))continue;
    beds.push({x,z,y:ground(x,z)+.17,h:.34+.12*Math.cos(k*.61),d:.72+.054*Math.sin(k*1.73),form:9,ry:k*2.7});
  }
  // Twin young broadleaves in the bend and narrow conifers along the canopy.
  let count=0;
  for(const [u,v,h,cw,model] of [
      [.46,-2.77,4.68,3.33,'zelkova'],[.365,1.01,4.73,3.49,'zelkova'],
    ] as const){
    const [x,z]=xy(u,v);
    if(blocked(x,z,cw*.5))continue;
    const ry=u*2.13-v;
    const key='maple:'+formAsset(model,x,z);
    (field[key]??=[]).push({x,z,h:h+.14,cw,y:ground(x,z)-.14,ry});
    if(model==='zelkova')tripod(posts,ties,ground,x,z,h,cw,ry);
    count++;
  }
  count+=mapleConifers(g,H,xy,blocked);
  // 194°, 239°, 284°, 329°: a band of young trees separates the return
  // from a two-tone pedestrian path. No public centreline through this inner
  // garden. Limit the inferred stretch to the visible frontage and the gap
  // between the two existing crowns on the way to the opposite building.
  const promenade=new Patch(),bands=new Patch(),border=new Patch();
  promenade.rockAngle=bands.rockAngle=border.rockAngle=0;
  const level=(u:number,v:number,dy=.26)=>{
    const [x,z]=xy(u,v);
    return [x,H(x,z)+dy,z] as V;
  };
  function slab(m:Patch,u:number,v:number,r:number,s:number){
    m.quad(level(u,v),level(r,v),level(r,s),level(u,s));
  }
  for(const [lo,hi,l,r]of [[20.6,26.5,4.74,5.68],[5.63,18.68,12.19,12.83]]){
    for(let a=lo;a<hi;a+=.72){
      const b=Math.min(hi,a+.72);
      earth.quad(level(a,l,.156),level(b,l,.156),level(b,r,.156),level(a,r,.156));
    }
  }
  function kerbSide(u:number,v:number,r:number,s:number){
    border.quad(level(u,v),level(r,s),level(r,s,-.075),level(u,v,-.075));
  }
  const vStart=-8.12,vEnd=11.32,inner=-7.73,outer=-10.85;
  const lo=2.67,hi=4.45;
  const knots=[vStart,-6.42,-4.91,-3.4,-2,-.48,.95,lo,hi,5.18,6.69,8.13,9.71,vEnd];
  const sideU=(v:number)=>{
    // Outer edge of the already traced front segment, corrected for the
    // small difference between the canopy axis and the service-road bearing.
    const x1=loop[3].x-3.55*normals[3].x+9048.65,z1=loop[3].z-3.55*normals[3].z+947.05;
    const u1=x1*cos+z1*sin,v1=-x1*sin+z1*cos;
    const dx=loop[4].x-loop[3].x,dz=loop[4].z-loop[3].z;
    return u1+(v-v1)*(dx*cos+dz*sin)/(dz*cos-dx*sin);
  };
  for(let k=0;k<knots.length-1;k++){
    const v=knots[k],z=knots[k+1];
    slab(bands,outer,v,outer+.32,z);
    slab(bands,inner-.31,v,inner,z);
    const m=k===2||k===8?bands:promenade;
    slab(m,outer+.32,v,inner-.31,z);
    if(v!==lo)kerbSide(outer,v,outer,z);
    if(k===1||k===9){
      promenade.quad(level(inner,v),level(sideU(v),v),level(sideU(z),z),level(inner,z));
    }else{
      kerbSide(inner,v,inner,z);
      if(k>1&&k<9)earth.quad(level(inner,v,.182),level(sideU(v),v,.182),
        level(sideU(z),z,.182),level(inner,z,.182));
    }
  }
  kerbSide(outer,vStart,inner,vStart);
  kerbSide(outer,vEnd,inner,vEnd);
  for(let k=0;k<6;k++){
    const u=outer-k*1.48,end=u-1.48;
    slab(promenade,end,lo+.22,u,hi-.22);
    for(const v of [lo,hi-.22])slab(bands,end,v,u,v+.22);
    kerbSide(u,lo,end,lo);
    kerbSide(u,hi,end,hi);
  }
  kerbSide(outer-8.88,lo,outer-8.88,hi);
  // Keep the short mixed hedge inside the reserve bounded by the two paths.
  for(let k=0;k<21;k++){
    const v=-4.17+k*.445,u=(inner+sideU(v))*.5;
    if(Math.abs(v+4.03)<.59)continue;
    hedge(u,v,Math.min(.99+.15*Math.sin(2.2*k),2*(5.14-v)),.68+.17*Math.cos(.48*k));
  }
  // In front of the opposite lobby, low clipped drifts border both sides
  // of the visible path. Leave the two pre-existing inferred trees intact.
  for(const [v,left,right]of [[-6.72,-16.8,-12.55],[1.48,-14.16,-11.81],
    [5.63,-15.78,-12.1],[9.68,-16.3,-11.7]]){
    for(let t=left;t<=right;t+=.58){
      const [x,z]=xy(t,v+.16*Math.sin(1.07*t));
      const r=.51+.071*Math.sin(3.7*t);
      if(blocked(x,z,r))continue;
      beds.push({x,z,y:ground(x,z),h:.53+.145*Math.sin(1.79*t),d:r*2,form:8,ry:t*2.357});
    }
  }
  for(const [v,h,cw] of [[-2.78,3.58,2.3],[.32,3.13,2.15],[3.71,3.66,2.44]]){
    const [x,z]=xy((inner+sideU(v))*.5,v);
    if(blocked(x,z,cw*.5))continue;
    const ry=1.72*v;
    const key='maple:'+formAsset('zelkova',x,z);
    (field[key]??=[]).push({x,z,h,cw,y:ground(x,z)+.053,ry});
    tripod(posts,ties,ground,x,z,h,Math.min(cw,1.53),ry);
    count++;
  }
  promenade.put(g,'estate-20-promenade',mat.block);
  bands.put(g,'estate-20-promenade-seam',mat.grey);
  border.put(g,'estate-20-promenade-base',mat.kerb);
  road.put(g,'estate-20-turn',mat.turn);
  stripe??=new THREE.MeshStandardMaterial({color:0xf3eee1,roughness:.86,side:THREE.DoubleSide});
  mark.put(g,'estate-20-edge',stripe);
  curb.put(g,'estate-20-granite',mat.kerb);
  pale.put(g,'estate-20-paving',mat.block);
  grey.put(g,'estate-20-paving-band',mat.grey);
  earth.put(g,'estate-20-mulch',mat.soil);
  return count;
}
