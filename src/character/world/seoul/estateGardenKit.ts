/** Small assemblies for observed residential edges, in local map metres. */
import * as THREE from 'three';
import { pbrMaterial } from '../../render/realism';
import { soilColours } from './groveGrowth';
export type V=[number,number,number];
export type H=(x:number,z:number)=>number;
export class Patch {
  private pos:number[]=[];
  private uv:number[]=[];
  private color:number[]=[];
  tint:V=[1,1,1];
  rockAngle?:number;
  tri(a:V,b:V,c:V){
    // Use a separate projection per cut plane. A single tilted wall projection
    // stretches the stone grain across the returning faces of the boulders.
    let axis=0,co=1,si=0;
    if(this.rockAngle!==undefined){
      const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2];
      const vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
      const nx=Math.abs(uy*vz-uz*vy),ny=Math.abs(uz*vx-ux*vz),nz=Math.abs(ux*vy-uy*vx);
      axis=nx>=ny&&nx>=nz?0:ny>=nz?1:2;
      co=Math.cos(this.rockAngle)*.82;
      si=Math.sin(this.rockAngle)*.82;
    }
    for(const point of [a,b,c]){
      this.pos.push(...point);
      const u=point[axis===0?2:0],v=point[axis===1?2:1];
      this.uv.push(u*co-v*si,u*si+v*co);
      this.color.push(...this.tint);
    }
  }
  quad(a:V,b:V,c:V,d:V){this.tri(a,b,c);this.tri(a,c,d);}
  vertexBegin(){return this.pos.length;}
  shadeFrom(first:number,shade:(x:number,z:number)=>number){
    for(let i=first;i<this.pos.length;i+=3){
      const f=shade(this.pos[i],this.pos[i+2]);
      this.color[i]*=f;this.color[i+1]*=f;this.color[i+2]*=f;
    }
  }
  put(g:THREE.Group,name:string,mat:THREE.Material,shadow=false){
    if(!this.pos.length)return;
    if(mat.userData.gardenCover)soilColours(this.pos,this.color,mat.userData.gardenCover==='grass');
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.color,3));
    geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name=name;
    mesh.receiveShadow=true;
    mesh.castShadow=shadow;
    g.add(mesh);
    return mesh;
  }
}

let rod:THREE.BufferGeometry|undefined;
const axis=new THREE.Vector3(0,1,0);
export class Rods {
  private transforms:THREE.Matrix4[]=[];
  add(a:V,b:V,r:number){
    const pos=new THREE.Vector3(...a),d=new THREE.Vector3(...b).sub(pos);
    const span=d.length();
    if(span<.0001)return;
    pos.addScaledVector(d,.5);
    this.transforms.push(new THREE.Matrix4().compose(pos,
      new THREE.Quaternion().setFromUnitVectors(axis,d.normalize()),new THREE.Vector3(r,span,r)));
  }
  put(g:THREE.Group,name:string,mat:THREE.Material){
    if(!this.transforms.length)return;
    if(!rod){rod=new THREE.CylinderGeometry(1,1,1,7);rod.userData.shared=true;}
    const im=new THREE.InstancedMesh(rod,mat,this.transforms.length);
    this.transforms.forEach((m,k)=>im.setMatrixAt(k,m));
    im.receiveShadow=true;
    im.name=name;
    g.add(im);
    return im;
  }
}
function palette(){
  function p(name:Parameters<typeof pbrMaterial>[0],span:number,tint:number,gray=0,flat=0){
    const mat=pbrMaterial(name,span,{normalScale:.53,tint,gray,flat});
    mat.side=THREE.DoubleSide;
    if(name==='soil'||name==='grass'){
      mat.userData.gardenCover=name;
      mat.vertexColors=true;
    }
    return mat;
  }
  return {
    grass:p('grass',2.5,0x9ab37e),
    soil:p('soil',2.2,0x998875),
    kerb:p('granite',1.8,0xfaf5e7,.6,.47),
    block:p('squarePavers',2.4,0xe0d4bd,.7,.21),
    grey:p('squarePavers',2.4,0xbab9b3,.86,.15),
    turn:p('paver',2.62,0xded2c3,.71,.2),
    cut:p('greyPlaster',2.7,0xe8dcc1,.44,.56),
    steel:new THREE.MeshStandardMaterial({color:0xb9bbb4,metalness:.52,roughness:.45}),
    glass:new THREE.MeshStandardMaterial({color:0xc8ddd4,metalness:.35,roughness:.27,side:THREE.DoubleSide}),
    support:pbrMaterial('wood',1,{mapFromUv:true,tint:0xb5a27c,roughness:.84}),
    tie:new THREE.MeshStandardMaterial({color:0x544837,roughness:.86}),
  };
}
let common:ReturnType<typeof palette>|undefined;
export function gardenMaterials(){return common??=palette();}

/** Three stakes on inferred new specimens. Keep every foot within the reserved crown footprint. */
export function tripod(posts:Rods,ties:Rods,ground:H,x:number,z:number,h:number,d:number,ry:number){
  const cy=ground(x,z)+Math.min(h*.27,1.72);
  const radius=Math.min(.94,.41*d);
  for(let k=0;k<3;k++){
    const a=ry+k*Math.PI*2/3;
    const u=x+Math.cos(a)*radius,w=z+Math.sin(a)*radius;
    posts.add([u,ground(u,w)-.05,w],[x+.059*Math.cos(a),cy+.1,z+.059*Math.sin(a)],.032);
  }
  ties.add([x,cy-.095,z],[x,cy+.037,z],Math.min(.143,.076+.009*h));
}
