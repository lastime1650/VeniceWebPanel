// Additive, measured facade studies. The host still owns the walls & their
// parallax glass, terrain, collision footprint and LOD lifetime.
import * as THREE from 'three';
import { pbrMaterial, realSurface } from '../../../../src/character/render/realism';
import type { BuildingFace, Footprint } from '../../../../src/character/world/seoul/buildingFaces';
import type { FacadeChoice } from '../../../../src/character/world/seoul/facade';

export type Candidate = {
  pts: number[]; kind: string; h: number; minH: number; levels: number|null;
  base: number; top: number; fc: FacadeChoice|null; foot: Footprint|null; slot: number;
  rp?: { year:number; roof:number; dong?:number; title?:unknown; manualWall?:boolean; courtyard?:boolean };
};
export type Site = Candidate & {foot:Footprint; fc:FacadeChoice; levels:number};
export type Face = Pick<BuildingFace,'x'|'z'|'ux'|'uz'|'nx'|'nz'|'length'>;
export type Point = [number,number,number];
export type Ground = (x:number,z:number)=>number;
export const plaster=0, frame=1, pane=2;
export const xyz=(f:Face,u:number,y:number,d:number):Point=>[f.x+u*f.ux+d*f.nx,y,f.z+u*f.uz+d*f.nz];

// Keep one small shared palette. pbrMaterial registers every factory result
// for KTX2 substitution, so never construct one per wall (or per reload).
let palette: THREE.MeshStandardMaterial[] | undefined;
let owners=0;
function materials() {
  if (palette) return palette;
  // Prevent a second, brown tint from the raw plaster (158/140/120) and
  // metal (61/50/28) multiplying the facade's measured finish. Keep CC0
  // relief and roughness. This is confined to these factory instances.
  const paint=pbrMaterial('plaster',2.4,{normalScale:.34,gray:.94,flat:.84});
  const metal=pbrMaterial('metalPanel',2,{normalScale:.24,roughness:.81,gray:.9,flat:.67});
  metal.metalness=.22;
  const glass=realSurface(0xffffff,'glass');
  glass.roughness=.19;
  palette=[paint,metal,glass];
  for (const m of palette) m.vertexColors=true;
  return palette;
}

class Layer {
  pos:number[]=[];
  rgb:number[]=[];
  uv:number[]=[];
  color=new THREE.Color();
  tri(a:Point,b:Point,c:Point,swatch:number) {
    const {r,g,b:blue}=this.color.setHex(swatch);
    for(const [x,y,z] of [a,b,c]){
      this.pos.push(x+17000,y,z+10800);
      this.rgb.push(r,g,blue);
      this.uv.push(x+17000,y);
    }
  }
  quad(a:Point,b:Point,c:Point,d:Point,color:number) {
    this.tri(a,b,c,color);
    this.tri(a,c,d,color);
  }
  geometry() {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    return geo;
  }
}
export class SurveyMesh {
  layers=[new Layer(),new Layer(),new Layer()];
  // u goes from the viewer's right to left. d is outwards from the original
  // edge. Pass intervals (not centres) to keep joints and reveals distinct.
  box(f:Face,mat:number,color:number,u0:number,u1:number,y0:number,y1:number,d0:number,d1:number) {
    if (u1-u0<.002||y1-y0<.002||d1-d0<.002) return;
    const a=xyz(f,u0,y0,d1), b=xyz(f,u1,y0,d1), c=xyz(f,u1,y1,d1), d=xyz(f,u0,y1,d1);
    const e=xyz(f,u0,y0,d0), h=xyz(f,u1,y0,d0), i=xyz(f,u1,y1,d0), j=xyz(f,u0,y1,d0);
    const m=this.layers[mat];
    m.quad(a,d,c,b,color);
    m.quad(e,h,i,j,color);
    m.quad(j,i,c,d,color);
    m.quad(e,a,b,h,color);
    m.quad(e,j,d,a,color);
    m.quad(h,b,c,i,color);
  }
  append(g:THREE.Group,ids:number[],review:boolean) {
    const mats=materials(), group=new THREE.Group();
    group.position.set(-17000,0,-10800);
    group.name='bonseobu-survey';
    group.userData={ngii:ids,review,source:'local-observation',verifiedModel:false};
    this.layers.forEach((layer,i)=>{
      if (!layer.pos.length) return;
      const mesh=new THREE.Mesh(layer.geometry(),mats[i]);
      mesh.name='bonseobu-'+['finish','profiles','glass'][i];
      mesh.receiveShadow=true;
      mesh.castShadow=i!==pane;
      group.add(mesh);
    });
    g.add(group);
    // SeoulWorld.dropGroup disposes the geometries. Keep the common materials
    // live until the last neighbouring chunk detaches, then free GPU programs.
    owners++;
    function release() {
      g.removeEventListener('removed',release);
      if(--owners===0) for(const m of mats) m.dispose();
    }
    g.addEventListener('removed',release);
  }
}
