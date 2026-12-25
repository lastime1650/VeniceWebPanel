/** Shared mechanical parts, in metres. +Y up, lamps along +Z, faces toward +Z.
 * No light sources, no per-frame geometry. Parts are merged per existing material. */
import * as THREE from 'three';
import { streetPart } from './trafficSurfaces';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Fitting } from './trafficPlates';
const pi=Math.PI;
type V=[number,number,number];
export class Hardware {
  private pieces=new Map<string,THREE.BufferGeometry[]>();
  put(slot:string,g:THREE.BufferGeometry,x:number,y:number,z:number){
    let a=this.pieces.get(slot);if(!a)this.pieces.set(slot,a=[]);
    if(g.index){const plain=g.toNonIndexed();g.dispose();g=plain}
    g.clearGroups();a.push(g.translate(x,y,z));
  }
  box(s:string,w:number,h:number,d:number,x:number,y:number,z:number,r=0){
    this.put(s,r?new RoundedBoxGeometry(w,h,d,1,r):new THREE.BoxGeometry(w,h,d),x,y,z);
  }
  tube(s:string,r:number,h:number,x:number,y:number,z:number,n=12,r2=r){
    this.put(s,new THREE.CylinderGeometry(r2,r,h,n),x,y,z);
  }
  barrel(s:string,r:number,d:number,x:number,y:number,z:number,n=20,r2=r){
    this.put(s,new THREE.CylinderGeometry(r2,r,d,n).rotateX(pi/2),x,y,z);
  }
  beam(s:string,r:number,a:V,b:V,n=10){
    const p=new THREE.Vector3(...a),q=new THREE.Vector3(...b),u=q.clone().sub(p);
    const g=new THREE.CylinderGeometry(r,r,u.length(),n);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),u.normalize()));
    p.lerp(q,.5);this.put(s,g,p.x,p.y,p.z);
  }
  finish(m:Record<string,THREE.Material>){
    const out:Fitting[]=[];
    for(const [slot,items]of this.pieces){
      const geo=mergeGeometries(items)!;
      geo.userData.shared=true;
      for(const i of items)i.dispose();
      out.push({slot,mat:m[slot],geo});
    }
    return out;
  }
}
// Fresnel lens, a shallow curved cover with orthographic UVs and a compression seal.
function optic(b:Hardware,x:number,y:number,slot:string){
  const verts:number[]=[],uv:number[]=[],faces:number[]=[];
  const n=32;
  for(let k=0;k<=4;k++)for(let i=0;i<n;i++){
    const u=k/4*Math.cos(i*2*pi/n),v=k/4*Math.sin(i*2*pi/n);
    verts.push(.15*u,.15*v,.101+.015*(1-k*k/16));
    uv.push(.5+u*.5,.5+v*.5);
    if(k===4)continue;
    const j=k*n+i,l=k*n+(i+1)%n;
    faces.push(j,j+n,l+n);
    if(k)faces.push(j,l+n,l);
  }
  const g=new THREE.BufferGeometry();
  g.setIndex(faces);
  g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();b.put(slot,g,x,y,0);
  b.barrel('castIron',.174,.046,x,y,.074,32,.164);
  b.barrel('darkPaint',.157,.009,x,y,.098,32);
  // The visor goes over the lens. The old GLB's one-sided lower arc disappeared from above.
  const hood=new THREE.Shape(),end=pi+.17;
  hood.absarc(0,0,.171,-.17,end,false);
  hood.absarc(0,0,.165,end,-.17,true);
  hood.closePath();
  const cover=new THREE.ExtrudeGeometry(hood,{depth:.213,bevelEnabled:false,curveSegments:12});
  const p=cover.getAttribute('position');
  for(let i=0;i<p.count;i++)if(p.getZ(i)>.1)p.setZ(i,.11+.103*(p.getY(i)/.171));
  cover.computeVertexNormals();b.put('darkPaint',cover,x,y,.083);
}
function signal(b:Hardware,name:string){
  const ped=name==='head_ped',v=name.startsWith('head_v')||name.startsWith('head_aux');
  const n=ped?2:Number(name.at(-1))||3;
  const codes=n===4?['lensR','lensY','lensGa','lensG']:n===3?['lensR','lensY','lensG']:['lensR','lensG'];
  const width=v||ped?.397:.38*n+.027,height=v||ped?.38*n+.027:.397;
  const centre=ped?-.4:0;
  b.box('darkPaint',width,height,.212,0,centre,-.046,.029);
  b.box('castIron',width+.054,height+.056,.036,0,centre,.018,.017);
  b.box('darkPaint',width+.039,height+.041,.021,0,centre,.038,.009);
  b.box('castIron',.115,.174,.067,0,centre,-.165,.011);
  for(let i=0;i<n;i++){
    const d=.38*(i-(n-1)/2),x=v||ped?0:d,y=centre-(v||ped?d:0);
    b.box('darkPaint',.373,.373,.043,x,y,.059,.02);
    b.box('castIron',.292,.281,.04,x,y,-.154,.019);
    if(ped){
      b.box('castIron',.324,.324,.016,x,y,.087,.007);
      b.put(i?'pedG':'pedR',new THREE.PlaneGeometry(.30,.30),x,y,.097);
      b.box('darkPaint',.348,.014,.169,x,y+.172,.157);
      for(const side of [-1,1])b.box('darkPaint',.012,.336,.115,x+side*.168,y,.135);
    }else optic(b,x,y,codes[i]);
    for(const side of [-1,1]){
      b.box('castIron',.018,.081,.037,x-.181,y+side*.108,.07);
      b.box('castIron',.019,.049,.039,x+.18,y+side*.117,.07);
      b.barrel('greyPaint',.0065,.012,x+.18,y+side*.117,.09,6);
      b.barrel('greyPaint',.005,.012,x-.16,y+side*.157,.08,6);
    }
  }
}
function base(b:Hardware,r:number){
  const radius=r*1.8;
  b.tube('castIron',radius*.92,.34,0,-.166,0,12);
  b.tube('galv',radius,.024,0,.014,0,16);
  b.tube('greyPaint',r*1.16,.115,0,.079,0,16,r*1.03);
  for(let i=0;i<4;i++){
    const x=r*1.45*Math.sin(i*pi/2+.785),z=r*1.45*Math.cos(i*pi/2+.785);
    b.tube('castIron',r*.155,.021,x,.037,z,6);
    b.tube('galv',r*.083,.009,x,.05,z,8);
  }
}
function mast(b:Hardware,height:number,r:number){
  b.tube('greyPaint',r,height,0,height/2,0,18,r*.65);
  b.tube('galv',r*.69,.038,0,height-.012,0,16,r*.65);
  b.box('castIron',1.13*r,.386,.024,0,.69,r*.91,.011);
  b.box('greyPaint',r,.364,.022,0,.69,r*.94+.009,.01);
  for(const y of [.54,.84])b.barrel('galv',.008,.011,0,y,r+.021,6);
  base(b,r);
}
function lantern(b:Hardware,y:number,z:number,scale=1){
  const w=.339*scale,l=.711*scale,light=z+l*.12;
  b.box('greyPaint',w,.119,l,0,y+.064,z,.046);
  b.box('castIron',w-.018,.016,l-.024,0,y+.013,z,.006);
  b.box('galv',w-.03,.019,l-.038,0,y+.001,z,.008);
  b.box('castIron',w*.81,.013,l*.615,0,y-.012,light,.006);
  // Finned heat sink and separate optical modules, no glowing case.
  for(let i=-3;i<=3;i++)b.box('greyPaint',w*.76,.035,.013,0,y+.125,z+l*.081+i*l*.075);
  for(const side of [-1,1]){
    b.box('steelDoor',w*.366,.012,l*.566,side*w*.19,y-.02,light);
    for(let j=0;j<4;j++)b.tube('darkPaint',.0055,.008,side*w*.437,y-.01,z+(j-1.5)*l*.254,6);
    for(let j=0;j<6;j++)for(const col of [.114,.262]){
      const x=side*col*w,zz=light+(j-2.5)*l*.09;
      b.tube('castIron',.023*scale,.009,x,y-.029,zz,12,.025*scale);
      b.tube('white',.019*scale,.008,x,y-.034,zz,12,.021*scale);
      b.tube('led',.009*scale,.009,x,y-.042,zz,12,.016*scale);
    }
  }
  b.box('greyPaint',w*.59,.013,l*.19,0,y-.009,z-l*.304,.006);
  b.barrel('galv',.052,.135,0,y+.062,z-l*.493,14,.058);
}
function luminaire(b:Hardware,kind:string){
  const small=kind==='secLamp',smart=kind.startsWith('smart'),cameraOnly=kind==='smartC';
  const h=cameraOnly?6.25:small?5.8:smart?9.57:9;
  const end=small?.9:smart?1.6:1.95;
  mast(b,h+.12,small?.07:smart?.13:.109);
  if(smart){
    for(const y of [2.6,4.4]){
      b.box('greyPaint',.283,.589,.284,0,y,0,.024);
      b.box('castIron',.199,.359,.022,0,y,.141,.008);
      b.box('steelDoor',.177,.342,.017,0,y,.153,.007);
    }
  }
  if(cameraOnly)return;
  const rise=small?.09:smart?0:.42;
  const r=small?.033:.043;
  const path=Array.from({length:13},(_,i)=>new THREE.Vector3(0,h+rise*Math.sin(pi*i/12)**2,(end-(small?.22:.30))*i/12));
  b.put('greyPaint',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),24,r,14,false),0,0,0);
  b.tube('galv',small?.064:.105,.175,0,h-.01,0,16);
  lantern(b,h-.062,end,small?.64:1);
}
function dome(b:Hardware,y:number,z:number){
  b.tube('galv',.041,.185,0,y+.158,z);
  b.tube('white',.122,.094,0,y+.055,z,20,.076);
  b.tube('darkPaint',.117,.023,0,y-.002,z,24);
  b.put('castIron',new THREE.SphereGeometry(.109,20,8,0,2*pi,pi/2,pi/2),0,y-.008,z);
  b.barrel('darkPaint',.046,.034,0,y-.047,z+.087);
  b.barrel('steelDoor',.036,.013,0,y-.047,z+.107);
  b.barrel('darkPaint',.029,.016,0,y-.047,z+.114);
  b.put('lensCover',new THREE.SphereGeometry(.025,16,8).scale(1,1,.31),0,y-.047,z+.123);
  b.tube('castIron',.056,.019,0,y+.17,z,16);
  for(let i=0;i<6;i++){
    const a=pi*i/3;
    b.tube('galv',.005,.011,.112*Math.sin(a),y+.003,z+.112*Math.cos(a),6);
  }
}
function housing(b:Hardware,y:number,z:number,compact=false){
  const d=compact?.306:.471;
  b.box('white',.196,.171,d,0,y,z,.026);
  b.box('castIron',.167,.143,.036,0,y,z+d*.49,.016);
  b.box('white',.222,.022,d+.092,0,y+.09,z+.032,.01);
  for(const side of [-1,1]){
    b.box('white',.012,.069,d+.07,side*.103,y+.054,z+.032);
    for(const h of [-.05,.05])b.barrel('greyPaint',.006,.018,side*.071,y+h,z+d*.5+.014,6);
    b.box('greyPaint',.005,.005,d*.94,side*.097,y+.008,z);
    for(let i=0;i<4;i++)b.box('galv',.007,.004,d*.29,side*.097,y-.021-.009*i,z-.098);
    for(const end of [-1,1])b.beam('galv',.008,[side*.101,y+.062,z+end*d*.39],[side*.114,y+.062,z+end*d*.39],6);
  }
  for(const [s,r,t] of [['darkPaint',.058,.021],['galv',.049,.028],['castIron',.044,.034],
    ['darkPaint',.032,.04]] as const)b.barrel(s,r,.014,0,y,z+d*.49+t);
  b.put('lensCover',new THREE.SphereGeometry(.028,20,8).scale(1,1,.42),0,y,z+d*.49+.046);
  b.barrel('castIron',.021,.032,0,y,z-d*.51);
  const cord=[[0,y,z-d*.51],[0,y,z-d*.63],[0,y+.086,z-d*.68],[0,y+.187,z-d*.52],[0,y+.198,z]];
  b.put('darkPaint',new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord.map(([x,h,w])=>new THREE.Vector3(x,h,w))),15,.009,7,false),0,0,0);
  b.tube('galv',.052,.17,0,y+.168,z,12);
  b.box('castIron',.115,.042,.141,0,y+.123,z);
}
function camera(b:Hardware,name:string){
  const multi=name==='trafficSection',fixed=name==='trafficFixed'||multi;
  if(name==='trafficPole'){
    mast(b,6.035,.103);
    b.tube('galv',.102,.19,0,5.8,0);
    return;
  }
  if(name==='trafficBeam'){
    b.barrel('greyPaint',.054,1,0,0,.5,16);
    return;
  }
  if(fixed){
    // Offset is the end of a transverse bracket. Housing points along the road.
    housing(b,-.245,0);
    b.box('galv',multi?.56:.123,.05,multi?.179:.359,multi?.186:0,.012,0,.009);
    b.tube('castIron',.061,.025,0,-.058,0,18);
    if(multi){
      // Keep the auxiliary unit beside the housing, clear of the front optic.
      b.box('white',.207,.163,.153,.346,-.194,0,.018);
      b.box('castIron',.178,.134,.026,.346,-.194,.079,.009);
      b.tube('galv',.029,.123,.346,-.064,0);
      for(let i=-2;i<=2;i++)for(let j=-1;j<=1;j++)
        b.barrel('greyPaint',.009,.009,.346+i*.029,-.194+j*.032,.093,10);
    }
    return;
  }
  if(name==='trafficDome'){dome(b,-.236,0);return}
  const aux=name==='smartCamera';
  if(!aux)mast(b,6,.079);
  const y=aux?5.25:5.8;
  b.tube('galv',aux?.134:.087,.166,0,y,0);
  b.barrel('greyPaint',.036,1.075,0,y,.523,14);
  b.beam('galv',.018,[0,y-.29,0],[0,y,.534]);
  if(aux||name==='securityDome')dome(b,y-.23,.98);
  else{
    housing(b,y-.242,.976);
    b.box('galv',.06,.067,.083,0,y-.05,.977);
    b.box('greyPaint',.231,.372,.158,0,3.12,-.142,.02);
    b.box('galv',.21,.343,.024,0,3.12,-.226);
  }
}
/** A portable kit exists for documented placements only. It is never scattered by road class. */
function mobile(b:Hardware){
  for(let i=0;i<3;i++){
    const a=2*pi*i/3,x=.49*Math.sin(a),z=.49*Math.cos(a);
    b.beam('galv',.019,[x,0,z],[0,1.14,0]);
    b.tube('castIron',.027,.034,x,.017,z,8);
  }
  b.tube('castIron',.067,.085,0,1.135,0);
  b.box('greyPaint',.247,.203,.346,0,1.276,0,.026);
  b.barrel('darkPaint',.066,.091,0,1.279,.189);
  b.barrel('lensCover',.042,.016,0,1.279,.236);
}
export function hardware(name:string,mats:Record<string,THREE.Material>):Fitting[]|undefined{
  const b=new Hardware();
  if(name.startsWith('head_'))signal(b,name);
  else if(['secLamp','lamp','smartPole','smartC'].includes(name))luminaire(b,name);
  else if(name==='trafficMobile')mobile(b);
  else if(name==='lampHead')lantern(b,0,0);
  else if(name==='securityDome'||name==='smartCamera'||name==='cctv'||name.startsWith('traffic'))camera(b,name);
  else if(name==='saddle'){
    b.box('galv',.073,1,.038,0,.5,0);
  }else if(name==='shoe'){
    b.tube('castIron',.103,.38,0,-.19,0);
  }else if(name==='foot76')base(b,.044);
  else return undefined;
  const parts=b.finish(mats);
  if(name.startsWith('head_aux'))for(const p of parts)p.geo.scale(2/3,2/3,.8);
  for(const p of parts)p.mat=streetPart(p.geo,p.mat,p.slot,name);
  return parts;
}
