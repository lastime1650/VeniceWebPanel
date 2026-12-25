import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import {pbrMaterial} from '../../render/realism';
import {pavementHeight} from './landscapeDetails';
import {railCells} from './railCells';

type H = (x:number,z:number)=>number;
type XYZ = [number,number,number];
type Section = {x:number;z:number;y:number;nx:number;nz:number;left:number;right:number;wl:number;wr:number};
type Buffer = {pos:number[];idx:number[];rgb:number[]};
const empty = ():Buffer=>({pos:[],idx:[],rgb:[]});
const colors = new Map<number,THREE.Color>();

// The surface owner disposes the per-chunk geometries and instance attributes.
// The unit geometry and materials are reused across all 200 m cells.
function createMaterials(){
  const ballast=pbrMaterial('pebbles',1.24,{gray:.82,flat:.08,normalScale:.68});
  const concrete=pbrMaterial('wallConcrete',2.6,{gray:.72,flat:.31,normalScale:.42});
  const ties=pbrMaterial('concrete',1.87,{gray:.62,flat:.28,normalScale:.38,tint:'#bdb8ad'});
  const steel=new THREE.MeshStandardMaterial({metalness:.67,roughness:.51});
  for(const mat of [ballast,concrete,steel]){
    mat.vertexColors=true;
    mat.side=THREE.DoubleSide;
    mat.userData.shared=true;
  }
  ties.userData.shared=true;
  const cube=new THREE.BoxGeometry(1,1,1);
  cube.userData.shared=true;
  return {ballast,concrete,ties,steel,cube};
}
let shared:ReturnType<typeof createMaterials>|undefined;

function mesh(g:THREE.Group,buf:Buffer,material:THREE.Material,name:string){
  if(!buf.idx.length)return;
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(buf.pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(buf.rgb,3));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  if(material===shared?.steel)trafficPart(geo,material,'steel');
  const obj=new THREE.Mesh(geo,material);
  obj.name='rail-'+name;
  obj.receiveShadow=true;
  obj.castShadow=name!=='ballast';
  g.add(obj);
}

function point(p:Section,u:number,h:number):XYZ{
  return [p.x+u*p.nx,p.y+h,p.z+u*p.nz];
}

function quad(buf:Buffer,c:number,a:XYZ,b:XYZ,d:XYZ,e:XYZ){
  const k=buf.pos.length/3;
  let rgb=colors.get(c);
  if(!rgb){rgb=new THREE.Color(c);colors.set(c,rgb);}
  buf.pos.push(...a,...b,...d,...e);
  for(let i=0;i<4;i++)buf.rgb.push(rgb.r,rgb.g,rgb.b);
  buf.idx.push(k,k+1,k+2,k,k+2,k+3);
}

/** OSM railways in the original pack are assigned to a single centroid chunk,
 * even for lines several kilometres long. This index clips at the actual cell
 * edges and carries source tangents, elevation limits and sleeper phase across.
 * Rows: gauge mm (0 = monorail), bridge, spacing and phase (10 µm), followed
 * by repeated x,z (local cm), min grade cm, tangent (1/10000 rad),
 * left and right formation width in cm packed as left*1000+right. */
export function addRailCorridor(g:THREE.Group,i:number,j:number,H:H){
  const source=railCells[i+','+j];
  if(!source)return;
  const lines=JSON.parse(source) as number[][];
  const mats=shared??=createMaterials();
  const stone=empty(),deck=empty(),steel=empty(),sleepers:number[]=[];
  const up=new THREE.Vector3(0,1,0),xAxis=new THREE.Vector3(),zAxis=new THREE.Vector3();
  const matrix=new THREE.Matrix4(),scale=new THREE.Vector3();
  for(const line of lines){
    const [gauge,bridge]=line;
    const gap=line[2]/1e5, half=gauge/2000+.034;
    let next=gap*.5-line[3]/1e5;
    if(next<0)next+=gap;
    let prev:Section|undefined;
    for(let k=4;k<line.length-5;k+=5){
      const x0=i*200+line[k]/100,z0=j*200+line[k+1]/100;
      const dx=(line[k+5]-line[k])/100,dz=(line[k+6]-line[k+1])/100;
      const L=Math.hypot(dx,dz);
      if(L<.001)continue;
      const n=Math.max(1,Math.ceil(L/1.8)),ds=L/n;
      const angle=Math.atan2(dz,dx),start=line[k+3]/1e4,end=line[k+8]/1e4;
      const limit=Math.min(.18,3.4/L);
      const slope=(v:number)=>Math.min(limit,Math.max(-limit,Math.tan(v-angle)));
      const s0=slope(start),s1=slope(end);
      const minW=bridge?2.08:1.78;
      const reach=(p:number,left:boolean)=>Math.max(minW,(left?Math.floor(p/1000):p%1000)/100);
      const section=(s:number):Section=>{
        const t=s/n,bend=t*(1-t)*(s0*(1-t)-s1*t);
        const x=x0+t*dx-dz*bend,z=z0+t*dz+dx*bend;
        const grad=s0*(1-t)*(1-3*t)-s1*t*(2-3*t);
        const a=s===0?start:s===n?end:angle+Math.atan(grad);
        const nx=-Math.sin(a),nz=Math.cos(a);
        const level=(line[k+2]*(1-t)+line[k+7]*t)/100;
        const y=Math.max(pavementHeight(H,x,z)+.025,level);
        const wl=reach(line[k+4],true)*(1-t)+reach(line[k+9],true)*t;
        const wr=reach(line[k+4],false)*(1-t)+reach(line[k+9],false)*t;
        const left=pavementHeight(H,x-wl*nx,z-wl*nz)-y-.07;
        const right=pavementHeight(H,x+wr*nx,z+wr*nz)-y-.07;
        return {x,z,y,nx,nz,left,right,wl,wr};
      };
      prev??=section(0);
      for(let s=1;s<=n;s++){
        const a:Section=prev,b=section(s);
        const band=(data:Buffer,color:number,u:number,h:number,v:number,f:number)=>
          quad(data,color,point(a,u,h),point(a,v,f),point(b,v,f),point(b,u,h));
        if(!gauge){
          // Map the tagged monorail as a single guidebeam, not a pair of rails.
          band(deck,0xc7c4ba,-.39,.42,.39,.42);
          for(const sg of [-1,1])band(deck,0xb8b5ab,.39*sg,.42,.39*sg,-.24);
          band(deck,0x99958e,.39,-.24,-.39,-.24);
          prev=b;
          continue;
        }
        // Trapezoidal ballast shoulder and its contact with terrain or bridge.
        band(stone,0xc7c1bb,-1.32,.18,1.32,.18);
        for(const sg of [-1,1]){
          const w=sg<0?'wl':'wr',u0=a[w]*sg,u1=b[w]*sg;
          band(stone,0xbdb7ad,1.32*sg,.18,1.78*sg,.015);
          if(bridge){
            quad(deck,0xc7c4ba,point(a,sg*1.74,0),point(a,u0,0),point(b,u1,0),point(b,sg*1.74,0));
            quad(deck,0xbab8af,point(a,u0,0),point(a,u0,-.21),point(b,u1,-.21),point(b,u1,0));
            quad(deck,0x95948d,point(a,u0,-.21),point(a,sg*1.63,-.25),point(b,sg*1.63,-.25),point(b,u1,-.21));
            band(deck,0xb1aea6,sg*1.63,-.25,sg*1.63,-.62);
          }else{
            const side=sg<0?'left':'right';
            if(a[w]>1.78||b[w]>1.78)quad(stone,0xa59f94,
              point(a,sg*1.76,.015),point(a,u0,0),point(b,u1,0),point(b,sg*1.76,.015));
            quad(deck,0xaba89e,point(a,u0,0),point(a,u0,a[side]),
              point(b,u1,b[side]),point(b,u1,0));
          }
          // Gauge is the distance between inner head edges. The rolled foot,
          // oxidised web and polished running surface have distinct profiles.
          const u=sg*half;
          band(steel,0x68615a,u-.073,.281,u+.073,.281);
          band(steel,0x795d4b,u,.28,u,.405);
          band(steel,0xada9a1,u-.034,.435,u+.034,.435);
          for(const side of [-1,1])band(steel,0x888077,u+.034*side,.435,u+.034*side,.397);
        }
        if(bridge)band(deck,0xb4b1aa,1.63,-.62,-1.63,-.62);
        // One instanced sleeper per surveyed centre line, phase continuous
        // across the clip, pitched along the local grade rather than buried.
        while(next<ds){
          const t=next/ds;
          const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,z=a.z+(b.z-a.z)*t;
          zAxis.set(b.x-a.x,b.y-a.y,b.z-a.z).normalize();
          xAxis.set(zAxis.z,0,-zAxis.x).normalize();
          up.crossVectors(zAxis,xAxis);
          matrix.makeBasis(xAxis,up,zAxis).scale(scale.set(2*half+.96,.115,.235));
          matrix.setPosition(x,y+.218,z);
          sleepers.push(...matrix.elements);
          next+=gap;
        }
        next-=ds;
        prev=b;
      }
    }
  }
  mesh(g,stone,mats.ballast,'ballast');
  mesh(g,deck,mats.concrete,'deck');
  mesh(g,steel,mats.steel,'steel');
  if(sleepers.length){
    const ties=new THREE.InstancedMesh(mats.cube,mats.ties,sleepers.length/16);
    ties.instanceMatrix.array.set(sleepers);
    ties.instanceMatrix.needsUpdate=true;
    ties.name='rail-sleepers';
    ties.castShadow=ties.receiveShadow=true;
    g.add(ties);
  }
}
