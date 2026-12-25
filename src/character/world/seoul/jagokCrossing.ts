import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {getSigMats} from './hdFacilities';

// 자곡로11길 · A0020000000DRS0V3, HD -1_2, 2026-02-04 거리뷰
// xLswQY6i9NDl_b5LKye4dw (000,060,104,149,194,239,284,329).
// Ground geometry is fixed to the surveyed curb returns. s increases to
// the south-east, u to the right. The moving panorama's GPS is the origin.
const ox=-707.80329791,oz=2637.26730180,a=33.62*Math.PI/180;
const dx=Math.sin(a),dz=Math.cos(a);
const xy=(s:number,u:number)=>[ox+dx*s-dz*u,oz+dz*s+dx*u];
const white=new THREE.Color(0xd9d8d1),yellow=new THREE.Color(0xe0ae2c);
const terracotta=new THREE.Color(0x904a48),paver=new THREE.Color(0xaca79d);
type Paint={quad(p:number[][],color:THREE.Color):void};
type H=(x:number,z:number)=>number;
let pole:THREE.MeshStandardMaterial|undefined,caseMat:THREE.MeshStandardMaterial|undefined;
let limitMat:THREE.MeshBasicMaterial|undefined;
function sign(){
  if(limitMat)return limitMat;
  const c=document.createElement('canvas');c.width=c.height=256;
  const g=c.getContext('2d')!;
  for(const [radius,color] of [[128,'#c52d35'],[109,'#f6f4ec']] as const){
    g.fillStyle=color;g.beginPath();g.arc(128,128,radius,0,Math.PI*2);g.fill();
  }
  g.font='bold 126px Arial';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#212426';
  g.fillText('50',128,138);
  const texture=new THREE.CanvasTexture(c);
  texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  return limitMat=new THREE.MeshBasicMaterial({map:texture});
}

// Four poles and their actual heads. Positions are curb-aligned image estimates.
export const jagokPoles=[
  [-15.6,-10.74],[-19.75,7.56],[15.55,-8.86],[8.82,8.28]
] as const;
export function jagokCrossing(b:Paint,g:THREE.Group,H:H){
  const p=(s:number,u:number,lift=.016)=>{
    const [x,z]=xy(s,u);return [x,H(x,z)+.1+lift,z];
  };
  const rect=(s:number,u:number,L:number,W:number,c=white,h=.016)=>{
    const l=u-W/2,r=u+W/2,t=s-L/2,v=s+L/2;
    b.quad([p(t,l,h),p(t,r,h),p(v,r,h),p(v,l,h)],c);
  };
  // Main zebras are paired across a narrow mid-gap. Side entrances have
  // muted block paving. Red bicycle crossings run inside all four zebras.
  for(const [s,left,right] of [[-18.15,-8.9,5.9],[11.22,-8.75,5.95]]){
    const n=Math.round((right-left)/.94),step=(right-left)/n;
    for(let i=0;i<n;i++){
      const u=left+step*(i+.5);
      for(const side of [-1,1])rect(s+1.32*side,u,2.27,.45);
    }
  }
  for(let i=0;i<17;i++){
    const s=-10.94+i*.98;
    rect(s,-10.48,.44,1.95,paver);
    rect(s,8.25,.44,1.31,paver);
  }
  for(const s of [-15.0,8.12]){
    rect(s,-1.15,1.7,16.62,terracotta,.012);
    for(let j=0;j<9;j++)rect(s,-8.85+j*1.94,.095,.91,white,.027);
  }
  for(const u of [-8.76,6.46]){
    rect(-3.44,u,21.38,1.7,terracotta,.012);
    for(let j=0;j<11;j++)rect(-13+j*1.94,u,.93,.095,white,.027);
  }
  for(const s of [-14.19,7.31])rect(s,-1.15,.092,15.28,white,.032);
  for(const u of [-7.96,5.66])rect(-3.44,u,21.47,.092,white,.032);
  rect(-21.85,1.99,.4,6.12);
  rect(15.6,-4.51,.4,6.08);
  const stripe=(s:number,t:number,u:number,v:number,w:number,c:THREE.Color)=>{
    const n=Math.ceil(t-s);
    for(let i=0;i<n;i++){
      const f=i/n,h=(i+1)/n,x=s+(t-s)*f,y=s+(t-s)*h;
      const l=u+(v-u)*f,r=u+(v-u)*h;
      b.quad([p(x,l-w/2),p(x,l+w/2),p(y,r+w/2),p(y,r-w/2)],c);
    }
  };
  for(const [start,end,from,to] of [[-36,-26.78,-2.82,-1.61],[-26.78,-20.92,-1.61,-1.26],[14.06,32.4,-1.5,-1.85],[32.4,34.2,-1.85,-1.85]]){
    stripe(start,end,from,to,.155,yellow);
    for(const side of [-1,1]){
      const offset=side*5.99;
      stripe(start,end,from+offset,to+offset,.12,yellow);
      for(let s=start+1;s<end-1;s+=6){
        const t=Math.min(end,s+2.8),center=(x:number)=>from+(to-from)*(x-start)/(end-start)+side*3.03;
        stripe(s,t,center(s),center(t),.145,white);
      }
    }
  }
  // Straight arrows visible beside the stopped traffic in 000 and 149.
  for(const [s,u,dir] of [[-25.4,3.08,1],[-25.4,.22,1],[19.65,-6,-1],[19.65,-3.14,-1]]){
    rect(s,u,2.72,.185);
    for(let j=0;j<8;j++)rect(s+dir*(1.4+j*.13),u,.14,.74-j*.087);
  }
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  const put=(mat:THREE.Material,geo:THREE.BufferGeometry)=>{
    if(!batches.has(mat))batches.set(mat,[]);
    batches.get(mat)!.push(geo);
  };
  const metal=pole??=new THREE.MeshStandardMaterial({color:0x504942,metalness:.41,roughness:.55});
  const dark=caseMat??=new THREE.MeshStandardMaterial({color:0x262929,metalness:.24,roughness:.63});
  const lights=getSigMats();
  const head=(x:number,z:number,y:number,fx:number,fz:number,axis:'A'|'B',ped=false)=>{
    const yaw=Math.atan2(fx,fz),sm=lights[axis];
    const face=(geo:THREE.BufferGeometry,offset:number,h:number,front:number)=>
      geo.rotateY(yaw).translate(x+fx*front+fz*offset,y+h,z+fz*front-fx*offset);
    put(dark,face(new THREE.BoxGeometry(ped?.35:1.5,ped?.77:.42,.27),0,0,0));
    if(ped){
      for(const [i,m] of [sm.pedR,sm.pedG].entries())
        put(m,face(new THREE.PlaneGeometry(.29,.29),0,.178-i*.35,.141));
    }else{
      for(const [i,m] of [sm.lensR,sm.lensY,sm.lensGa,sm.lensG].entries()){
        put(m,face(new THREE.CircleGeometry(.141,18),(i-1.5)*.36,0,.14));
        put(dark,face(new THREE.BoxGeometry(.316,.037,.22),(i-1.5)*.36,.158,.224));
      }
    }
  };
  for(const [index,[s,u]] of jagokPoles.entries()){
    const [x,z]=xy(s,u),h=H(x,z);
    const side=Math.sign(u),end=Math.sign(s);
    put(metal,new THREE.CylinderGeometry(.082,.112,6.83,14).translate(x,h+3.44,z));
    put(metal,new THREE.CylinderGeometry(.164,.164,.2,14).translate(x,h+.33,z));
    head(x+dz*side*.226,z-dx*side*.226,h+2.62,dz*side,-dx*side,'B',true);
    const arm=(ax:number,az:number,len:number,fx:number,fz:number,axis:'A'|'B')=>{
      const level=h+5.99;
      put(metal,new THREE.CylinderGeometry(.051,.067,len,10)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(ax,0,az)))
        .translate(x+ax*len/2,level,z+az*len/2));
      head(x+ax*(len-.9),z+az*(len-.9),level-.25,fx,fz,axis);
    };
    if(index===0||index===3){
      arm(dz*side,-dx*side,Math.abs(u)-2.2,-end*dx,-end*dz,'A');
      const off=index===0?Math.abs(u)-3.05:.18;
      put(sign(),new THREE.CircleGeometry(.361,32).rotateY(Math.atan2(-end*dx,-end*dz))
        .translate(x+dz*side*off-end*dx*.19,h+5.1,z-dx*side*off-end*dz*.19));
    }
    arm(-end*dx,-end*dz,index===0||index===3?3.1:5.74,dz*side,-dx*side,'B');
  }
  for(const [m,parts] of batches){
    const geom=mergeGeometries(parts,false);
    parts.forEach(part=>part.dispose());
    const mesh=new THREE.Mesh(geom,m);
    mesh.name='hd-jagok-signals';
    mesh.castShadow=m===metal||m===dark;
    mesh.receiveShadow=mesh.castShadow;
    g.add(mesh);
  }
}
