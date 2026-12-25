/** Two complete shrub specimens from the existing CC0 shrub_04 LOD1 scan.
 * The scan contains four separate specimens in one row. Split only in empty
 * space, at x=-.410 and -.265 m. Preserve original positions, UVs, normals
 * and every triangle in the two small specimens. Never change the source.
 */
import * as THREE from 'three';
import { loadTree } from './treeModels';
import type { Understory } from './estateGardenPlants';
type Cut={geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial,radius:number,height:number};
export type ShootLayer={mesh?:THREE.InstancedMesh};
type Ground=(x:number,z:number,pad?:number)=>number;
const ranges=[[-.56,-.41],[-.41,-.265]];
let requested=false,parts:Cut[]|undefined;
function load(){
  if(requested)return;
  requested=true;
  loadTree('shrub_04',1).then(asset=>{
    const {geo,mat}=asset.parts[0];
    const indices=geo.getIndex()!;
    const p=geo.getAttribute('position'),normal=geo.getAttribute('normal'),tex=geo.getAttribute('uv');
    const result:Cut[]=[];
    for(const [left,right]of ranges){
      const within=(j:number)=>p.getX(j)>=left&&p.getX(j)<right;
      let lo=Infinity,hi=-Infinity;
      for(let j=0;j<p.count;j++)if(within(j)){
        lo=Math.min(lo,p.getY(j));hi=Math.max(hi,p.getY(j));
      }
      let n=0,x=0,z=0;
      for(let j=0;j<p.count;j++)if(within(j)&&p.getY(j)<lo+.006){
        x+=p.getX(j);z+=p.getZ(j);n++;
      }
      if(!n||hi<=lo)throw Error('shrub_04: root');
      x/=n;z/=n;
      const loc:number[]=[],uv:number[]=[],norm:number[]=[],colors:number[]=[],faces:number[]=[];
      const index=new Map<number,number>();
      let radius=0;
      for(let j=0;j<indices.count;j+=3){
        const a=indices.getX(j),b=indices.getX(j+1),c=indices.getX(j+2);
        if(within(a)!==within(b)||within(b)!==within(c))throw Error('shrub_04: joined stems');
        if(!within(a))continue;
        for(const k of [a,b,c]){
          let id=index.get(k);
          if(id===undefined){
            id=loc.length/3;index.set(k,id);
            const dx=p.getX(k)-x,dz=p.getZ(k)-z,dy=p.getY(k)-lo;
            radius=Math.max(radius,Math.hypot(dx,dz));
            loc.push(dx,dy,dz);
            norm.push(normal.getX(k),normal.getY(k),normal.getZ(k));
            uv.push(tex.getX(k),tex.getY(k));
            const ao=.53+.47*Math.sqrt(dy/(hi-lo));
            colors.push(ao*.78,ao,ao*.67);
          }
          faces.push(id);
        }
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(loc,3));
      geometry.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      geometry.setIndex(faces);
      geometry.userData.shared=true;
      geometry.computeBoundingSphere();
      const material=new THREE.MeshStandardMaterial({map:mat.map,normalMap:mat.normalMap,
        side:THREE.DoubleSide,alphaTest:.43,alphaToCoverage:true,roughness:.87,vertexColors:true});
      result.push({geometry,material,radius,height:hi-lo});
    }
    parts=result;
  }).catch(e=>console.warn('Estate shrub: near detail unavailable',e));
}
export const shootsReady=()=>!!parts;
const matrix=new THREE.Matrix4(),tint=new THREE.Color(),scale=new THREE.Vector3();
const limit=[36,17];
// Raised planters have their own foreground blades and complete leaf mesh.
// Reserve the two scans for the closest stems there. They are supplementary,
// so exhausting either allowance never removes part of the base crown.
const borderLimit=[8,4];
type Candidate={t:Understory,d:number};
export function lowShoots(g:THREE.Group,state:ShootLayer[],all:Understory[],H:Ground|undefined,
    camera:THREE.Vector3,near:boolean){
  if(!H)return;
  const nearby:Candidate[]=[];
  if(near)for(const t of all){
    // A raised bed must supply its own ground sample. Inferred SCG1 beds
    // use the underlying landscape triangles. Other supports stay clear.
    if((!t.support&&(!t.source||t.form!==5))||t.d<.687)continue;
    const d=(camera.x-t.x)**2+(camera.y-t.y)**2+(camera.z-t.z)**2;
    if(d<57.76)nearby.push({t,d});
  }
  if(!nearby.length){for(const item of state)if(item.mesh)item.mesh.visible=false;return;}
  if(!parts){load();return;}
  nearby.sort((a,b)=>a.d-b.d||a.t.x-b.t.x||a.t.z-b.t.z);
  const border=nearby.filter(n=>!!n.t.support);
  for(let k=0;k<2;k++){
    const part=parts[k];
    let mesh=state[k].mesh,count=0,onBorder=0;
    const next=border[borderLimit[k]];
    const edge=next?Math.min(7.6,Math.sqrt(next.d)):7.6;
    for(const {t,d}of nearby){
      if(count>=limit[k])break;
      if(t.support&&onBorder>=borderLimit[k])continue;
      const tall=t.h/t.d>.42;
      const amount=t.support?1:k===0?(tall?2:3):(tall?2:1);
      const ratio=t.support?THREE.MathUtils.smoothstep(edge-Math.sqrt(d),0,1.04):
        Math.min(1,Math.max(.18,(7.6-Math.sqrt(d))*.79));
      if(ratio<.05)continue;
      for(let j=0;j<amount&&count<limit[k];j++){
        const a=t.ry*1.64+j*2.31+k*1.24;
        const size=Math.min(t.d*.165/part.radius,t.h*.69/part.height,1.24+.38*Math.sin(a*2.7));
        const r=t.d*(.291+.032*Math.sin(4.21*a));
        const x=t.x+r*Math.cos(a),z=t.z+r*Math.sin(a);
        const base=(t.support??H)(x,z,part.radius*size);
        if(!Number.isFinite(base)||Math.abs(base-t.y)>.28||base+size*part.height>t.y+t.h)continue;
        if(!mesh){
          mesh=state[k].mesh=new THREE.InstancedMesh(part.geometry,part.material,limit[k]);
          mesh.name='estate-shrub-shoots-'+k;
          mesh.receiveShadow=true;
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          g.add(mesh);
        }
        // Every lateral offset plus the exact specimen radius is <= .488D.
        // Hide the root below the triangle even on the steepest short bank.
        matrix.makeRotationY(a*2.91).scale(scale.setScalar(size*ratio));
        matrix.setPosition(x,base-.028,z);
        mesh.setMatrixAt(count,matrix);
        tint.setRGB(.78+.13*Math.cos(a*2),.99+.12*Math.sin(a),.87+.1*Math.cos(a));
        mesh.setColorAt(count++,tint);
        if(t.support)onBorder++;
      }
    }
    if(!mesh)continue;
    mesh.count=count;mesh.visible=count>0;
    if(count){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      mesh.computeBoundingSphere();
    }
  }
}
