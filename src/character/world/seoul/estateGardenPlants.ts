/**
 * 단지 저층 식재. 같은 자리에 가지와 겉잎을 겹치고 근접 시에만 세부 잎을 그린다.
 * 밑동은 지형 삼각망에 묻고, 모든 단지에서 형상과 재질만 공유한다.
 */
import * as THREE from 'three';
import { lowShoots,shootsReady,type ShootLayer } from './estateGardenShoots';
import { crownFamily,growing,leafTint,type Growth } from './groveGrowth';
import { groveTwigs } from './groveTwigs';
import { groveFringe,type Fringe } from './groveFringe';
export type Understory={x:number;y:number;z:number;d:number;h:number;ry:number;form:number;source?:number;
  support?:(x:number,z:number,pad?:number)=>number};
type Layer={mesh?:THREE.InstancedMesh;radius:number;shape:number;lod:number;items:Understory[]};
type Bed={items:Understory[];center:THREE.Vector3;reach:number;last:THREE.Vector3;layers:Layer[];
  H?: (x:number,z:number)=>number;shoots:ShootLayer[];fringe:Fringe;ready:boolean;close:THREE.Vector3};
const beds=new WeakMap<THREE.Group,Bed>();
const growth=new WeakMap<Understory,Growth>();
const assets:{geo:THREE.BufferGeometry;mat:THREE.Material}[]=[];
const materials:THREE.MeshStandardMaterial[]=[];
function palette(lod:number){
  if(materials[lod])return materials[lod];
  const near=lod===1;
  const tex=new THREE.TextureLoader();
  const path='/plant-models/shrub_04/textures/shrub_04_';
  const map=tex.load(near?path+'diff_1k.png':'/textures/plants/leaf-atlas-broad.webp');
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=4;
  const mat=new THREE.MeshStandardMaterial({map,normalMap:near?tex.load(path+'nor_gl_1k.jpg'):null,
    side:THREE.DoubleSide,alphaTest:near?.399:.327,alphaToCoverage:true,roughness:.84,vertexColors:true});
  if(near){
    // Continuous camera-space transition. The per-instance distance is
    // recomputed every frame, including the 1.2 m CPU culling interval.
    mat.customProgramCacheKey=()=> 'estate-shrub-midrib';
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec3 groveSpine;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
          float groveD = length((modelViewMatrix * instanceMatrix[3]).xyz);
          transformed = mix(transformed, groveSpine, smoothstep(17.3, 22.72, groveD));
        #endif`);
    };
  }
  return materials[lod]=mat;
}
function asset(lod:number,shape:number){
  const slot=2*shape+lod;
  if(assets[slot])return assets[slot];
  const mat=palette(lod),geo=groveTwigs(shape,lod===1);
  return assets[slot]={geo,mat};
}
function layer(g:THREE.Group,lod:number,n:number,shape:number){
  const a=asset(lod,shape);
  const mesh=new THREE.InstancedMesh(a.geo,a.mat,n);
  mesh.name=lod===1?'estate-shrub-leaves':'estate-shrub-branches';
  mesh.receiveShadow=true;
  mesh.count=0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(mesh);
  return mesh;
}
export function shrubShape(t:Understory){
  return crownFamily(t);
}
export function addUnderstory(g:THREE.Group,items:Understory[],H?:(x:number,z:number)=>number){
  const box=new THREE.Box3(),p=new THREE.Vector3();
  const byShape:Understory[][]=[[],[],[]],layers:Layer[]=[];
  for(const t of items){
    box.expandByPoint(p.set(t.x,t.y,t.z));
    const kind=shrubShape(t);
    growth.set(t,growing(t,kind));
    byShape[kind].push(t);
  }
  for(const [shape,group]of byShape.entries())if(group.length){
    for(const lod of [0,1])layers.push({shape,lod,radius:lod===0?126:24,items:group});
  }
  const center=box.getCenter(new THREE.Vector3());
  const reach=box.getSize(p).length()*.5+1;
  beds.set(g,{items,center,reach,last:new THREE.Vector3(Infinity,0,0),layers,H,
    shoots:[{},{}],fringe:{},ready:false,close:new THREE.Vector3(Infinity,0,0)});
}
const matrix=new THREE.Matrix4(),scale=new THREE.Vector3(),tint=new THREE.Color();
export function updateEstateGarden(g:THREE.Group|null|undefined,camera:THREE.Vector3){
  if(!g)return;
  const b=beds.get(g);
  if(!b)return;
  const moved=b.last.distanceToSquared(camera)>=1.44;
  if(!moved&&b.ready===shootsReady()&&b.close.distanceToSquared(camera)<.1225)return;
  b.ready=shootsReady();
  b.close.copy(camera);
  const nearest=b.center.distanceTo(camera)-b.reach;
  lowShoots(g,b.shoots,b.items,b.H,camera,nearest<7.6);
  groveFringe(g,b.fringe,b.items,b.H,camera,nearest);
  if(!moved)return;
  b.last.copy(camera);
  for(const entry of b.layers){
    const {radius:r,lod:l,shape}=entry;
    if(nearest>r){
      if(entry.mesh)entry.mesh.visible=false;
      continue;
    }
    let count=0;
    for(const t of entry.items){
      const d2=(camera.x-t.x)**2+(camera.z-t.z)**2+(camera.y-t.y)**2;
      if(d2>=r*r)continue;
      const im=entry.mesh??=layer(g,l,entry.items.length,shape);
      const fade=l?1:Math.min(1,(r-Math.sqrt(d2))*.084);
      const q=growth.get(t)!;
      matrix.makeRotationY(q.angle);
      const h=t.h*fade;
      matrix.scale(scale.set(t.d*q.wide,h*q.high,t.d*q.depth));
      matrix.elements[1]=h*q.tiltX;
      matrix.elements[9]=h*q.tiltZ;
      matrix.setPosition(t.x,t.y-.018,t.z);
      im.setMatrixAt(count,matrix);
      leafTint(tint,q,l===1);
      im.setColorAt(count++,tint);
    }
    const im=entry.mesh;
    if(!im)continue;
    im.visible=count>0;
    im.count=count;
    if(count){
      im.instanceMatrix.needsUpdate=true;
      if(im.instanceColor)im.instanceColor.needsUpdate=true;
      im.computeBoundingSphere();
    }
  }
}
