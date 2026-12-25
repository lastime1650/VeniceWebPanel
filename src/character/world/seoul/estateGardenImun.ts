/** The west end of Imun-ro 35-gil. The park and its paths are surveyed,
 * the individual plantings and the athletic ground margin are inferred. */
import * as THREE from 'three';
import { imunEarth,imunWalk,imunStones,imunPlants } from './estateGardenImunData';
import { gardenMaterials, Patch, Rods, tripod,type H,type V } from './estateGardenKit';
import { gardenStone } from './estateGardenWall';
import { formAsset,type FieldTree } from './treeModels';
import type { Understory } from './estateGardenPlants';

type Guard=(x:number,z:number,pad:number)=>boolean;
type Face=[V,V,V];
type Ring=[V,V];
let bloomMat:THREE.MeshStandardMaterial|undefined;
function bloom(p:Patch,x:number,y:number,z:number,r:number,seed:number){
  const color:V[]=[[.92,.29,.27],[.91,.51,.20],[.88,.18,.37],[1,.74,.27],[.94,.78,.76]];
  for(let k=0;k<9;k++){
    const a=seed+k*2.4,d=r*Math.sqrt((k+1)*.08);
    const X=x+Math.sin(a)*d,Z=z+Math.cos(a)*d,Y=y-.6*d+.045*Math.sin(5*a);
    const V0:V=[X,Y-.028,Z];
    const tip=(theta:number):V=>[X+Math.sin(theta)*.045,Y+.009*Math.cos(theta*4),Z+Math.cos(theta)*.045];
    p.tint=color[Math.abs(Math.floor(seed*.14+k*.19))%color.length];
    for(let i=0;i<5;i++)p.tri(V0,tip(a+i*1.256637),tip(a+(i+1)*1.256637));
  }
}
function rim(p:Patch,row:number[],H:H){
  const [a,b,c,d,courses]=row,x=-5000+a/1000,z=-10800+b/1000;
  const dx=(c-a)/1000,dz=(d-b)/1000,K=(courses===1?1:-1)/Math.hypot(dx,dz);
  const ground=H(x,z),end=H(x+dx,z+dz);
  const at=(s:number,v:number,h:number):V=>[x+s*dx+v*dz*K,ground+s*(end-ground)+h,z+s*dz-v*dx*K];
  let seed=(Math.imul(a,15731)^b)|0;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)|0)>>>0)/4294967296;
  for(let i=0;i<courses;i++){
    const base=i===0?-.16:.33,top=courses===1?.54+.11*rand():.4*(i+1)+.1*rand();
    const corner=[[-.03,.21],[.14,0],[.82,0],[1.02,.18],[1.02,.81],[.81,1],[.23,1],[-.03,.77]];
    const front:V[]=[],edge:V[]=[],back:V[]=[];
    p.rockAngle=Math.PI*(rand()-.5);
    const tone=.57+.46*rand();
    for(const [s,t] of corner){
      const h=base+(top-base)*t;
      const v=.02+.075*rand()+.095*i;
      front.push(at(.14+.72*s,v-.24,(top+base)*.15+.7*h));
      edge.push(at(s,v-.075,h));
      back.push(at(s,v+.43,.94*h));
    }
    const centre=at(.5,-.244+i*.095,.45*(base+top));
    for(let j=0;j<front.length;j++){
      const k=(j+1)%front.length;
      p.tint=[tone,tone*.98,tone*.89];
      p.tri(front[j],front[k],centre);
      p.tint=[tone*.83,tone*.85,tone*.81];
      p.quad(front[j],edge[j],edge[k],front[k]);
      p.tint=[tone*.74,tone*.73,tone*.69];
      p.quad(edge[j],back[j],back[k],edge[k]);
      if(j>0&&k!==0)p.tri(back[j],back[k],back[0]);
    }
  }
}
function mound(x:number,z:number){
  let lift=.061;
  for(const [a,b,c,d,n]of imunStones){
    const u=a/1000-5000,v=b/1000-10800;
    if(Math.abs(u-x)>4||Math.abs(v-z)>4)continue;
    const dx=(c-a)*.001,dz=(d-b)*.001;
    const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz)));
    const dist=Math.hypot(x-u-t*dx,z-v-t*dz);
    const h=(n===1?.39:.63)*Math.min(1,(2.65-dist)*.52);
    lift=Math.max(lift,h);
  }
  return lift;
}
export function imunIn(x0:number,z0:number){
  return x0===-5200&&(z0===-11000||z0===-10800);
}
export function imunPark(g:THREE.Group,x0:number,z0:number,H:H,beds:Understory[],
  trees:Record<string,FieldTree[]>,posts:Rods,ties:Rods,blocked?:Guard){
  if(!imunIn(x0,z0))return 0;
  const ground=new Patch(),walk=new Patch(),side=new Patch(),rocks=new Patch(),flowers=new Patch();
  ground.rockAngle=walk.rockAngle=side.rockAngle=0;
  const owns=(z:number)=>z>=z0&&z<z0+200;
  const faces:Face[]=[];
  function surface(p:Patch,rows:number[],lawn:boolean){
    const edges=new Map<string,Ring>();
    const vertices=new Map<string,V>();
    const vertex=(i:number)=>{
      const id=rows[i]+','+rows[i+1];
      let v=vertices.get(id);
      if(v)return v;
      const x=-5000+rows[i]/1000,z=-10800+rows[i+1]/1000;
      v=[x,H(x,z)+(lawn?mound(x,z):.26),z];
      vertices.set(id,v);
      return v;
    };
    for(let i=0;i<rows.length;i+=6){
      const tri:Face=[vertex(i),vertex(i+2),vertex(i+4)];
      if(lawn)faces.push(tri);
      if(owns((tri[0][2]+tri[1][2]+tri[2][2])/3))p.tri(...tri);
      for(let j=0;j<3;j++){
        const k=i+2*j,m=i+2*((j+1)%3);
        const key=[rows[k]+','+rows[k+1],rows[m]+','+rows[m+1]].sort().join('/');
        if(!edges.delete(key))edges.set(key,[tri[j],tri[(j+1)%3]]);
      }
    }
    for(const [a,b] of edges.values()){
      if(!owns((a[2]+b[2])*.5))continue;
      // Recess the soil side at the brick edge to keep coincident faces apart.
      const low=(v:V):V=>[v[0],lawn?H(v[0],v[2])-.1:H(v[0],v[2])+.059,v[2]];
      if(lawn&&a[1]-H(a[0],a[2])<.066&&b[1]-H(b[0],b[2])<.066)continue;
      side.quad(a,b,low(b),low(a));
    }
  }
  surface(ground,imunEarth,true);
  surface(walk,imunWalk,false);
  const contact=(x:number,z:number)=>{
    for(const [A,B,C]of faces){
      if(Math.abs(A[0]-x)>5.01||Math.abs(A[2]-z)>5.01)continue;
      const a=B[0]-A[0],b=B[2]-A[2],c=C[0]-A[0],d=C[2]-A[2],det=a*d-b*c;
      if(Math.abs(det)<1e-9)continue;
      const u=((x-A[0])*d-(z-A[2])*c)/det,v=((z-A[2])*a-(x-A[0])*b)/det;
      if(u>-.000001&&v>-.000001&&u+v<1.000001)return A[1]+u*(B[1]-A[1])+v*(C[1]-A[1]);
    }
    return H(x,z)+.058;
  };
  let count=0,nrock=0;
  const start=beds.length;
  for(const row of imunStones){
    const x=-5000+(row[0]+row[2])/2000,z=-10800+(row[1]+row[3])/2000;
    if(!owns(z)||blocked?.(x,z,.45))continue;
    rim(rocks,row,H);
    nrock++;
  }
  for(const [x,z,h,d,kind]of imunPlants){
    if(!owns(z)||blocked?.(x,z,kind<5?.72:d*.5))continue;
    const y=contact(x,z),ry=x*7.89+z*2.25;
    if(kind>=5){
      beds.push({x,z,y,h,d,ry,form:kind});
      if(kind===7)bloom(flowers,x,y+h*.93,z,d*.47,ry);
      continue;
    }
    const key=formAsset(['zelkova','ginkgo','chestnut','pine'][kind],x,z);
    (trees[key]??=[]).push({x,y:y-.13,z,h,cw:d,ry});
    tripod(posts,ties,contact,x,z,h,d,ry);
    count++;
  }
  const m=gardenMaterials();
  ground.put(g,'estate-imun-turf',m.grass);
  walk.put(g,'estate-imun-walk',m.block);
  side.put(g,'estate-imun-step',m.kerb);
  rocks.put(g,'estate-imun-boulders',gardenStone(),true);
  bloomMat??=new THREE.MeshStandardMaterial({side:THREE.DoubleSide,vertexColors:true,roughness:.85});
  flowers.put(g,'estate-imun-bloom',bloomMat);
  g.userData.estateImun={trees:count,shrubs:beds.length-start,ledges:nrock};
  return count;
}
