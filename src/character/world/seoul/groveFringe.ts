/** Young blades on the skirt of an existing shrub. No independent site,
 * global density field or new root reservation. This layer only borrows an
 * accepted shrub's envelope and is culled outside the first few metres. */
import * as THREE from 'three';
import type { Understory } from './estateGardenPlants';
import type { V } from './estateGardenKit';
type Support=(x:number,z:number,pad?:number)=>number;
type Row=[V,V];
export type Fringe={mesh?:THREE.InstancedMesh};
const limit=176;
const reach=13.5;
let geometry:THREE.BufferGeometry|undefined,material:THREE.MeshStandardMaterial|undefined;
function sedge(){
  if(geometry)return geometry;
  const p:number[]=[],colors:number[]=[],faces:number[]=[];
  for(let i=0;i<9;i++){
    const phase=i*2.39996+.344*Math.cos(7*i);
    const c=Math.cos(phase),s=Math.sin(phase);
    const lith=.75+.25*Math.sin(3.71*i);
    const h=.981-.056*i+.014*Math.cos(2*i);
    const span=.212+.088*i+.038*Math.sin(i*1.239);
    const width=.047+.022*lith;
    // Narrow base, arched blade and tapered point. The same root is
    // below the local supporting triangle for every leaf in a clump.
    const n=p.length/3;
    for(const [u,v,a,shade]of [[.015,-.167,-width*.39,.19],[.015,-.167,width*.39,.19],
      [.34*span,.71*h,-width,.71],[.34*span,.71*h,width,.96],[span,h,.041,1.22]]){
      p.push(c*u-s*a,v,s*u+c*a);
      colors.push((.066+.097*lith)*shade,(.15+.103*lith)*shade,(.027+.019*lith)*shade);
    }
    faces.push(n,n+2,n+1,n+2,n+3,n+1,n+2,n+4,n+3);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(faces);geo.computeVertexNormals();
  geo.userData.shared=true;
  return geometry=geo;
}
function layer(g:THREE.Group){
  material??=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.85});
  const mesh=new THREE.InstancedMesh(sedge(),material,limit);
  mesh.name='estate-shrub-grass';
  mesh.receiveShadow=true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(mesh);
  return mesh;
}
const matrix=new THREE.Matrix4(),scale=new THREE.Vector3(),tint=new THREE.Color();
export function groveFringe(g:THREE.Group,part:Fringe,items:Understory[],H:Support|undefined,
    camera:THREE.Vector3,distance:number){
  let mesh=part.mesh;
  if(!H||distance>reach){if(mesh)mesh.visible=false;return;}
  const group:{t:Understory;d:number}[]=[];
  for(const t of items){
    if(!t.support&&(!t.source||t.form!==5))continue;
    const d=(camera.x-t.x)**2+(camera.y-t.y)**2+(camera.z-t.z)**2;
    if(d<reach*reach)group.push({t,d});
  }
  if(group.length>limit/3)group.sort((a,b)=>a.d-b.d||a.t.x-b.t.x||a.t.z-b.t.z);
  let count=0;
  for(const {t,d} of group){
    if(count===limit)break;
    const base=t.support??H;
    const fade=Math.min(1,(reach-Math.sqrt(d))*.43);
    if(fade<.04)continue;
    const phase=1.784*t.ry+.874*Math.sin(.89*t.x-1.057*t.z);
    for(let i=0,n=1+Number(t.d>.719)+Number(t.d>1.17);i<n&&count<limit;i++){
      const angle=phase+i*2.39996+.28*Math.cos(i+phase);
      const width=Math.min(t.d*(.092+.028*Math.cos(2.394*angle)),.158);
      const reach=t.d*(.446+.034*Math.sin(phase+1.83*i))-width;
      const x=t.x+reach*Math.cos(angle),z=t.z+reach*Math.sin(angle);
      const y=base(x,z,width);
      if(!Number.isFinite(y)||Math.abs(y-t.y)>.223)continue;
      const h=Math.min(t.y+t.h-y,t.h*.54,.173+.079*Math.sin(angle*2.67)+.048*t.d);
      if(h<.083)continue;
      mesh??=part.mesh=layer(g);
      matrix.makeRotationY(1.28*angle).scale(scale.set(width,h*fade,width));
      matrix.setPosition(x,y-.012,z);
      mesh.setMatrixAt(count,matrix);
      const light=Math.sin(1.73*angle+.46*x+.65*z);
      tint.setRGB(.87+.196*light,.951+.126*light,.935-.108*light);
      mesh.setColorAt(count++,tint);
    }
  }
  if(!mesh)return;
  mesh.visible=count>0;mesh.count=count;
  if(count){
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.computeBoundingSphere();
  }
}

/** Contact with the rendered cross sections, including the steep side of
 * a retaining bank. Return NaN in paving, adjacent strips and off the bank.
 * A sample with a positive radius must fit the four perimeter segments. */
export function stripSupport(rows:Row[]):Support{
  const [a,b]=rows[0],[d,c]=rows[rows.length-1];
  const ends=[a,b,c,d];
  function sample(x:number,z:number,p:V,q:V,r:V){
    const ax=q[0]-p[0],az=q[2]-p[2],bx=r[0]-p[0],bz=r[2]-p[2];
    const det=ax*bz-az*bx;
    if(Math.abs(det)<1e-9)return;
    const u=((x-p[0])*bz-(z-p[2])*bx)/det;
    const v=((z-p[2])*ax-(x-p[0])*az)/det;
    if(u<-.0001||v<-.0001||u+v>1.0001)return;
    return p[1]+(q[1]-p[1])*u+(r[1]-p[1])*v;
  }
  return (x,z,pad=0)=>{
    if(pad>0)for(let i=0;i<4;i++){
      const p=ends[i],q=ends[(i+1)%4],u=q[0]-p[0],v=q[2]-p[2];
      const u0=x-p[0],v0=z-p[2];
      const f=Math.max(0,Math.min(1,(u0*u+v0*v)/(u*u+v*v||1)));
      if((u0-u*f)**2+(v0-v*f)**2<pad*pad)return NaN;
    }
    for(let j=1;j<rows.length;j++){
      const [A,B]=rows[j-1],[D,C]=rows[j];
      const y=sample(x,z,A,B,C)??sample(x,z,A,C,D);
      if(y!==undefined)return y;
    }
    return NaN;
  };
}
