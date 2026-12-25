/** The city survey and exact vector sheet share a version. No unlabelled
 * panel, category icon, neighbouring speed or example value is a substitute. */
import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
type Camera = [number,number,number,number,'local'|'enforce'|'section'];
type Row = { signs:Record<string,string>; audio:string[]; smart:Record<string,string>; security:Record<string,number>; cameras:Camera[]; posts?:[number,number,number,string][] };
type Cell = {page:number;u:number;v:number;W:number;H:number;width:number;height:number;outline:number[][]};
type Sheet = {size:number;pages:{name:string;sha:string}[];cells:Record<string,Cell>};
type Package = {v:number;base:string;tiles:Record<string,Row>;atlas:Sheet};
export interface Fitting {geo:THREE.BufferGeometry; mat:THREE.Material; slot:string}
const directory='/seoul-traffic/';
const tile=(x:number,z:number)=>Math.floor(x/1000)+'_'+Math.floor(z/1000);
const pieces=new Map<string,Fitting[]>();
let pending:Promise<Package>|undefined;
let atlas:Sheet|undefined;
let pages:THREE.Texture[]=[];
const faceMaterials:THREE.MeshStandardMaterial[]=[];
function load(){
  return pending??=fetch(directory+'field-v1.json').then(async r=>{
    if(!r.ok)throw Error('Missing Seoul traffic package');
    const data=await r.json() as Package;
    if(data.v!==1)throw Error('Seoul traffic schema');
    const loader=new THREE.TextureLoader();
    const maps=await Promise.allSettled(data.atlas.pages.map(p=>loader.loadAsync(directory+p.name+'?v='+p.sha.slice(0,12))));
    if(maps.some(m=>m.status==='rejected')){
      for(const m of maps)if(m.status==='fulfilled')m.value.dispose();
      throw Error('Incomplete traffic atlas');
    }
    pages=maps.map(m=>{
      if(m.status!=='fulfilled')throw Error('Unexpected atlas status');
      const map=m.value;map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
      return map;
    });
    atlas=data.atlas;
    return data;
  }).catch(e=>{pending=undefined;throw e});
}
export async function trafficArea(base:string|undefined,x:number,z:number){
  // The sign and its supporting pole need not have the same chunk/tile owner.
  try{
    const data=await load();
    if(data.base!==base)throw Error('Stale traffic evidence');
    return {
      sign(s:{x:number;z:number;id:string}){
        const id=data.tiles[tile(s.x,s.z)]?.signs[s.id];
        return id && data.atlas.cells[id] ? id : undefined;
      },
      sound(px:number,pz:number,id:string){return data.tiles[tile(px,pz)]?.audio.includes(id)},
      security(px:number,pz:number){return data.tiles[tile(px,pz)]?.security?.[Math.round(px*100)+','+Math.round(pz*100)]},
      smart(px:number,pz:number){return data.tiles[tile(px,pz)]?.smart[Math.round(px*100)+','+Math.round(pz*100)]},
      cameras:data.tiles[tile(x,z)]?.cameras??[],
      posts:data.tiles[tile(x,z)]?.posts??[]
    };
  }catch(e){console.warn('Seoul traffic survey unavailable',e);return null}
}
export async function readyPlates(){
  try{await load()}catch(e){console.warn('Traffic plates unavailable',e)}
}
export function knownPlate(code:string){return !!atlas?.cells[code]}
export function signHeight(code:string){return atlas!.cells[code].height}
export function signWidth(code:string){return atlas!.cells[code].width}
/** Both the backing plate and UVs follow the vector silhouette. Fixed +Z face
 * in the world convention, independent of imported Blender front-face winding. */
export function plateFittings(code:string,M:Record<string,THREE.Material>):Fitting[]{
  const prior=pieces.get(code);if(prior)return prior;
  const c=atlas?.cells[code];if(!c||!atlas)return [];
  const {width:w,height:h,page}=c;
  let mat=faceMaterials[page];
  if(!mat){
    mat=new THREE.MeshStandardMaterial();
    mat.map=pages[page];mat.color.setHex(0xf0f0f0);mat.metalness=.035;mat.roughness=.42;
    mat.alphaTest=.45;mat.polygonOffset=true;mat.polygonOffsetFactor=-1;mat.polygonOffsetUnits=-1;mat.userData.shared=true;
    faceMaterials[page]=mat;
  }
  const front=new THREE.PlaneGeometry(w,h).translate(0,0,.005);
  const uv=front.getAttribute('uv');
  for(let i=0;i<uv.count;i++)uv.setXY(i,(c.u+uv.getX(i)*c.W)/atlas.size,1-(c.v+(1-uv.getY(i))*c.H)/atlas.size);
  const path=new THREE.Shape(c.outline.map(([a,b])=>new THREE.Vector2((a*.001-.5)*w,(.5-b*.001)*h)));
  const back=new THREE.ExtrudeGeometry(path,{depth:.008,bevelEnabled:false}).translate(0,0,-.004);
  // Keep the backing's front face behind the artwork even at distance.
  back.clearGroups();
  const parts=[{geo:front,mat,slot:'signFace'},{geo:back,mat:M.signBack,slot:'signBack'}];
  for(const p of parts){
    p.geo.userData.shared=true;
    trafficPart(p.geo,p.mat,p.slot);
  }
  pieces.set(code,parts);
  return parts;
}
