// Blender geometry is stored relative to the surveyed origin. Terrain and
// collision stay in the same world as the rest of the streamed chunk.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { courtMaterial, type Layer } from './estateCourtKit';
type CourtName='jangseung'|'ricenz';
const origin={jangseung:[-15413,-313],ricenz:[-2199,-1184]} as const;
const pending=new Map<CourtName,Promise<void>>();
const loaded=new Map<CourtName,THREE.Group>();
export function bindCourtModel(scene:THREE.Group){
  scene.traverse(obj=>{
    if(!(obj instanceof THREE.Mesh))return;
    const layer=obj.userData.finish as Layer;
    const m=obj.geometry as THREE.BufferGeometry;
    if(!layer||!m.attributes.color||!m.attributes.uv)throw Error('Incomplete survey mesh '+obj.name);
    if(!m.userData.shared){
      const src=m.attributes.color,col=new Float32Array(src.count*3);
      for(let i=0;i<src.count;i++){
        col[i*3]=src.getX(i)*8;col[i*3+1]=src.getY(i)*8;col[i*3+2]=src.getZ(i)*8;
      }
      m.setAttribute('color',new THREE.BufferAttribute(col,3));
      m.userData.shared=true;
    }
    obj.material=courtMaterial(layer);
    obj.castShadow=layer!=='sign'&&layer!=='clear';
    obj.receiveShadow=true;
    obj.userData.surveyModel=true;
  });
  return scene;
}
export function courtModelReady(i:number,j:number){
  const name=i===-11&&j===-6?'ricenz':i===-78&&j===-2?'jangseung':undefined;
  if(!name)return;
  if(!pending.has(name)){
    const request=new GLTFLoader().loadAsync('/replica/bld/residence/'+name+'.glb?v=1')
      .then(g=>{loaded.set(name,bindCourtModel(g.scene));})
      .catch(error=>{
        pending.delete(name);
        console.warn('Using local survey geometry for '+name,error);
      });
    pending.set(name,request);
  }
  return pending.get(name);
}
export function placeCourt(g:THREE.Group,name:CourtName,y:number){
  const model=loaded.get(name);
  if(!model)return false;
  const clone=model.clone();
  clone.name=name+'-model';
  clone.position.set(origin[name][0],y,origin[name][1]);g.add(clone);
  return true;
}
