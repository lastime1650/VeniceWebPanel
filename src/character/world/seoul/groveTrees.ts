/**
 * Local garden tree variants. Retain the measured trunk, number of leaf
 * planes, texture coordinates and LOD budgets. The shared source is also
 * used by public street trees, so only the garden uses these buffers.
 */
import * as THREE from 'three';
import { treeAoHook,treeMeta,crownOf } from './treeModels';

const geometry=new WeakMap<THREE.BufferGeometry,THREE.BufferGeometry>();
const foliage=new WeakMap<THREE.MeshStandardMaterial,THREE.MeshStandardMaterial>();
const density:Record<string,number>={ginkgo:1.267,chestnut:1.248,zelkova:1.072,zelkovaM:1.048,
  metasequoia:1.147,plane:1.119,pine:1.468};
function material(base:THREE.MeshStandardMaterial,kind:string){
  const existing=foliage.get(base);
  if(existing)return existing;
  const local=base.clone();
  local.userData={...base.userData};
  local.vertexColors=true;
  local.alphaTest=Math.min(base.alphaTest,kind==='ginkgo'?.339:kind==='chestnut'?.37:.421);
  local.alphaToCoverage=true;
  local.color.multiplyScalar(kind==='pine'?1.244:1.483);
  local.customProgramCacheKey=()=> 'residential-foliage';
  treeAoHook(local,'attr');
  foliage.set(base,local);
  return local;
}

export function residentialTreeGeometry(src:THREE.BufferGeometry,kind:string,radius:number,isLeaf:boolean){
  const cached=geometry.get(src);
  if(cached)return cached;
  const attr=src.getAttribute('position'),count=attr.count;
  const points=new Float32Array(count*3);
  const yMin=src.boundingBox!.min.y,yMax=src.boundingBox!.max.y;
  const colors=isLeaf?new Uint8Array(count*3):null;
  const limit=.998*radius,shoulder=.877*radius;
  const gain=density[kind]??1;
  // The source crown size is the mean of its X and Z widths. A rotated
  // extreme tip can escape that cylinder. Pull only those extremities in,
  // with a continuous derivative, without affecting the painted trunk.
  let clipped=0;
  for(let j=0;j<count;j++){
    const x=attr.getX(j),z=attr.getZ(j),d=Math.sqrt(x*x+z*z);
    let s=1;
    if(d>shoulder){
      const r=d-shoulder;
      s=(shoulder+(limit-shoulder)*r/(limit-shoulder+r))/d;
      if(d>radius)clipped++;
    }
    points[3*j]=x*s;points[3*j+1]=attr.getY(j);points[3*j+2]=z*s;
  }
  // These ez-tree assets have four vertices per leaf plane, two on each
  // side of the stem. Spread across a shoot, keeping its attachment fixed
  // and clipping the gain at the original height and the GIS crown edge.
  if(colors){
    const uv=src.getAttribute('uv');
    const cards=count%4===0&&uv&&uv.getX(0)===uv.getX(1)&&uv.getX(2)===uv.getX(3)&&uv.getX(0)!==uv.getX(3);
    const boost=kind==='pine'?.091:.018;
    for(let j=0;j<count;j+=4){
      const k=3*j;
      const h=(points[k+1]-yMin)/(yMax-yMin);
      const a=points[k],b=points[k+2];
      const patch=.57*Math.sin(.91*a+.39*b-h)+.43*Math.cos(.78*b-.47*a+2*h);
      const tint=.732+boost+.117*h+.064*patch+.032*Math.sin(3.182*j);
      if(cards){
        let amount=(gain-1)*(.916+.163*patch);
        for(let i=0;i<2;i++){
          const q=k+3*i,r=k+3*(3-i);
          const dx=points[r]-points[q],dz=points[r+2]-points[q+2];
          const span=Math.sqrt(dx*dx+dz*dz)*.5;
          if(!span)continue;
          for(const t of [q,r]){
            const margin=limit-Math.sqrt(points[t]**2+points[t+2]**2);
            amount=Math.min(amount,Math.max(0,margin)/span);
          }
        }
        for(let i=0;i<2;i++){
          const q=k+3*i,r=k+3*(3-i);
          for(const axis of [0,2]){
            const shift=(points[r+axis]-points[q+axis])*.5*amount;
            points[q+axis]-=shift;points[r+axis]+=shift;
          }
        }
        if(kind==='pine'){
          // The trunk and branch attachment points stay fixed. Extend
          // the root-facing edge of each needle fan back along its limb,
          // bringing neighbouring fans together towards the crown centre.
          // The offset decreases on young shoots at the top. A terminal
          // fan still has air between it and the next whorl.
          const x=(points[k]+points[k+3]+points[k+6]+points[k+9])*.25;
          const z=(points[k+2]+points[k+5]+points[k+8]+points[k+11])*.25;
          const along=(q:number)=>(points[q]-x)*x+(points[q+2]-z)*z;
          const side0=along(k)+along(k+3),side1=along(k+3)+along(k+6);
          const edge=Math.abs(side0)>Math.abs(side1)?(side0<0?0:2):(side1<0?1:3);
          const fill=(.215-.058*h)*(.87+.119*patch+.174*Math.cos(1.17*j));
          for(let i=0;i<2;i++){
            const q=k+3*((edge+i)%4);
            const a=points[q]-x*fill,b=points[q+2]-z*fill;
            const scale=Math.min(1,limit/(Math.hypot(a,b)||1));
            points[q]=a*scale;points[q+2]=b*scale;
          }
        }
      }
      for(let i=j;i<Math.min(j+4,count);i++){
        const facing=tint*(i===j||i===j+3?1:.909);
        colors[3*i]=Math.min(255,Math.round(255*facing*(1+.116*patch)));
        colors[3*i+1]=Math.min(255,Math.round(255*facing*(1.032+.044*patch)));
        colors[3*i+2]=Math.min(255,Math.round(255*facing*(.962-.103*patch)));
      }
    }
  }
  if(!isLeaf&&!clipped){
    geometry.set(src,src);
    return src;
  }
  const g=new THREE.BufferGeometry();
  for(const [k,a]of Object.entries(src.attributes))if(k!=='position')g.setAttribute(k,a);
  g.setIndex(src.getIndex());
  g.setAttribute('position',new THREE.BufferAttribute(points,3));
  if(colors)g.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
  g.userData={...src.userData,shared:true,outsideSource:clipped};
  g.computeBoundingBox();g.computeBoundingSphere();
  geometry.set(src,g);
  return g;
}
export function gardenTreeDetail(group:THREE.Group,asset:string){
  const kind=asset.replace(/_v\d+$/,'');
  if(!density[kind])return;
  // treeField first resolves this same metadata and then loads its meshes.
  // Wait for the metadata before installing the listener. A failed asset
  // is handled in treeField, so it must not create an unhandled rejection.
  treeMeta(asset).then(meta=>{
    const radius=crownOf(meta)*.5;
    const bind=(part:THREE.Object3D)=>{
      if(!(part instanceof THREE.InstancedMesh)||!/^tree\d+:/.test(part.name))return;
      const shared=part.material;
      if(!(shared instanceof THREE.MeshStandardMaterial))return;
      const leaves=!!shared.userData.leaf;
      part.geometry=residentialTreeGeometry(part.geometry,kind,radius,leaves);
      if(leaves)part.material=material(shared,kind);
    };
    for(const o of group.children)bind(o);
    group.addEventListener('childadded',event=>bind(event.child));
  }).catch(()=>{/* treeField reports the asset name and cause. */});
}
