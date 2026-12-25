/**
 * 서초대로23길 공동주택 출입구. 2025-08-07 네이버 ubGJL1lNaNJhCpzjc35_gw.
 * refs/street-review/seocho-entry/design.md 참고. GIS 도로와 건물 사이의 지상부만 다룬다.
 * u는 진입 방향, v는 그 우측. 사진은 거리·색·형태 판별에만 사용했다.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { streetPaint } from './roads';
import { pbrMaterial } from '../../render/realism';
import { coverLidGeometry, coverMaterial } from './coverMaterial';
import { treeField } from './treeModels';

const ox = -10941.458945568098, oz = 1351.1700503993982;
const a = 63.5 * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
const X = (u: number,v: number) => ox + s*u + c*v;
const Z = (u: number,v: number) => oz - c*u + s*v;
/** HD 차도와 실제 주차장 출입부가 만나는 한 변의 연석에만 쓴다. */
export function seochoEntryOpening(x: number, z: number) {
  const u = (x-ox)*s - (z-oz)*c, v = (x-ox)*c + (z-oz)*s;
  return u>2.2 && u<3.97 && v> -6.80 && v<1.49;
}
type Point = [number,number,number];
type Finish = 'paint'|'steel'|'wall'|'curb'|'road'|'stripe'|'soil'|'leaves'|'needles';
type Batch = { xyz: number[]; rgb: number[]; uv: number[]; normals: number[] };
let lidMaterial: THREE.MeshStandardMaterial | undefined;
const shared = new Map<Finish,THREE.MeshStandardMaterial>();
// 060°에서 외곽과 두 차륜 자리가 특히 많이 벗겨졌다. 노면 자체가 드러나도록 알파 마스크를 쓴다.
function wornPaint() {
  const mat = streetPaint(), side=512, data=new Uint8Array(side*side*4);
  let seed=403;
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
  for(let j=0;j<side;j++)for(let i=0;i<side;i++) {
    const u=4+i/side*7.6, v=-7.15+j/side*9.5, k=(i+j*side)*4;
    const wheel=Math.min(Math.abs(v+6.04),Math.abs(v+4.35),Math.abs(v+1.98),Math.abs(v+.27));
    const edge=u<7.4 ? Math.max(0,1-Math.min(Math.abs(u-4.53),Math.abs(u-7.22))/.28) : 0;
    const grit=.21*Math.sin(v*16+Math.sin(11*u))+.09*Math.sin(27*v-4*u);
    const damage=1.10-.52*Math.exp(-15*wheel*wheel)-.43*edge+grit-.84*random();
    const value=Math.max(0,Math.min(255,Math.round(255*damage)));
    data[k]=data[k+1]=data[k+2]=value;data[k+3]=255;
  }
  const map=new THREE.DataTexture(data,side,side);
  map.generateMipmaps=true;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.anisotropy=4;
  map.needsUpdate=true;
  mat.alphaMap=map;
  mat.alphaTest=.34;
  mat.alphaToCoverage=true;
  return mat;
}

function material(key: Finish) {
  const old = shared.get(key);
  if (old) return old;
  let m: THREE.MeshStandardMaterial;
  if (key === 'leaves' || key==='needles') {
    const map = new THREE.TextureLoader().load(key==='leaves'?'/textures/plants/shrub_leaves.png':'/plant-models/pine/textures/leaves_2.png');
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    m = new THREE.MeshStandardMaterial({ map, alphaTest: .42, alphaToCoverage: true, roughness: .8 });
    m.userData.leaf = true;
  } else if (key === 'road') m = pbrMaterial('asphalt',4,{ normalScale:.64, gray:.82 });
  else if (key === 'wall') m = pbrMaterial('wallConcrete',2.5,{ normalScale:.68,gray:.76 });
  else if (key === 'curb') m = pbrMaterial('concrete',1.6,{ normalScale:.62,gray:.84 });
  else if (key === 'soil') m = pbrMaterial('rampConcrete',1.25,{ normalScale:.9,gray:.38 });
  else if (key === 'stripe') m = wornPaint();
  else m = new THREE.MeshStandardMaterial({ roughness:key==='steel'?.47:.68, metalness:key==='steel'?.49:.06 });
  m.side=THREE.DoubleSide;
  m.vertexColors=true;
  shared.set(key,m);
  return m;
}

export function addSeochoEntry(g: THREE.Group, x0: number, z0: number, size: number,
  H: (x:number,z:number)=>number) {
  if (ox<x0 || oz<z0 || ox>=x0+size || oz>=z0+size) return;
  const group = new THREE.Group();
  group.name = 'seocho-entry';
  group.position.set(ox,0,oz);
  group.rotation.y = Math.PI/2-a;
  const base = (u:number,v:number) => H(X(u,v),Z(u,v))+.10;
  const batches = new Map<Finish,Batch>();
  const color = new THREE.Color();
  const axis = new THREE.Vector3(), mid = new THREE.Vector3();
  const from = new THREE.Vector3(), to = new THREE.Vector3();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  const up = new THREE.Vector3(0,1,0), scale = new THREE.Vector3(1,1,1);
  function batch(key:Finish) {
    let b=batches.get(key);
    if (!b) { b={xyz:[],rgb:[],uv:[],normals:[]}; batches.set(key,b); }
    return b;
  }
  function emit(geo:THREE.BufferGeometry,tint:number,key:Finish) {
    const b=batch(key), p=geo.attributes.position, n=geo.attributes.normal, uv=geo.attributes.uv;
    color.setHex(tint);
    for(let i=0;i<(geo.index?.count??p.count);i++){
      const k=geo.index?.getX(i)??i;
      b.xyz.push(p.getX(k),p.getY(k),p.getZ(k));
      b.rgb.push(color.r,color.g,color.b);
      b.normals.push(n.getX(k),n.getY(k),n.getZ(k));
      b.uv.push(uv.getX(k),uv.getY(k));
    }
    geo.dispose();
  }
  function box(u:number,v:number,y:number,du:number,dv:number,dy:number,tint:number,key:Finish='paint',ry=0) {
    const radius = key==='paint' && Math.min(du,dy,dv) > .046 ? Math.min(.024,.18*Math.min(du,dy,dv)) : 0;
    const shape = radius ? new RoundedBoxGeometry(du,dy,dv,1,radius) : new THREE.BoxGeometry(du,dy,dv);
    emit(shape.rotateY(ry).translate(u,y,v),tint,key);
  }
  function rod(p0:Point,p1:Point,r:number,tint:number,key:Finish='steel',r2=r) {
    from.set(...p0); to.set(...p1);
    mid.addVectors(from,to).multiplyScalar(.5);
    axis.subVectors(to,from);
    q.setFromUnitVectors(up,axis.clone().normalize());
    m.compose(mid,q,scale);
    emit(new THREE.CylinderGeometry(r2,r,axis.length(),r>.075?16:8).applyMatrix4(m),tint,key);
  }
  function quad(A:Point,B:Point,C:Point,D:Point,tint:number,key:Finish,rect=[0,0,1,1]){
    const b=batch(key);
    color.setHex(tint);
    const pts=[A,B,C,D], us=[rect[0],rect[0],rect[2],rect[2]], vs=[rect[1],rect[3],rect[3],rect[1]];
    for (const k of [0,1,2,0,2,3]) {
      b.xyz.push(...pts[k]);
      if(key==='stripe') b.uv.push((pts[k][0]-4)/7.6,(pts[k][2]+7.15)/9.5);
      else b.uv.push(us[k],vs[k]);
      b.rgb.push(color.r,color.g,color.b);
      b.normals.push(0,1,0);
    }
  }
  const ground = (u:number,v:number,h=0):Point => [u,base(u,v)+h,v];
  // 경계는 HD 차도·보도 꼭짓점과 맞추고 안쪽 면은 0.55m 이하로 삼각분할한다.
  function strip(u0:number,u1:number,v0:number,v1:number,h:number,key:Finish,tint:number,u2=u0,u3=u1){
    const nx=Math.max(1,Math.ceil(Math.max(Math.abs(u1-u0),Math.abs(u3-u2))/.55));
    const nz=Math.max(1,Math.ceil(Math.abs(v1-v0)/.55));
    const pt=(i:number,j:number) => {
      const f=i/nx,t=j/nz;
      return ground((u0+(u1-u0)*f)*(1-t)+(u2+(u3-u2)*f)*t,v0+(v1-v0)*t,h);
    };
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)quad(pt(i,j),pt(i,j+1),pt(i+1,j+1),pt(i+1,j),tint,key);
  }
  // 같은 표면을 따라가는 턱과 담장. 마지막 양 끝의 수직면도 막는다.
  function wall(u0:number,v0:number,u1:number,v1:number,w:number,h0:number,h1:number,tint:number,key:Finish='wall',bottom=-.08){
    const len=Math.hypot(u1-u0,v1-v0), n=Math.ceil(len/.46);
    const nx=-(v1-v0)*w*.5/len, nz=(u1-u0)*w*.5/len;
    const section=(i:number) => {
      const t=i/n, u=u0+(u1-u0)*t, v=v0+(v1-v0)*t, h=h0+(h1-h0)*t;
      return [ground(u-nx,v-nz,bottom),ground(u-nx,v-nz,h),ground(u+nx,v+nz,h),ground(u+nx,v+nz,bottom)];
    };
    const ends=(k:number)=>{const p=section(k);quad(p[0],p[1],p[2],p[3],tint,key);};
    ends(0);ends(n);
    for(let i=0;i<n;i++){
      const p=section(i),d=section(i+1);
      for(let k=0;k<3;k++)quad(p[k],p[k+1],d[k+1],d[k],tint,key);
    }
  }
  // 행정 경계 안쪽 사유지. 기존 도로의 경계에 맞춘 진입 쐐기와 주차장 포장.
  strip(3.648,15.94,-6.78,.68,.002,'road',0xe8e9e9,2.55,15.94);
  strip(2.55,15.94,.68,1.48,.002,'road',0xe8e9e9);
  strip(2.55,11.78,1.48,2.99,.158,'curb',0xbfc0bd);
  wall(2.69,1.47,11.78,1.47,.17,.16,.16,0xd4d3cc,'curb');
  wall(2.634,1.48,2.634,3.0,.16,.16,.16,0xc6c4bc,'curb');
  strip(3.73,12.1,-12.8,-6.79,.058,'soil',0x7e684d);
  wall(3.85,-12.82,3.85,-8.46,.22,.19,.19,0xb8b4a7,'curb');
  wall(3.85,-8.46,4.99,-6.91,.23,.19,.19,0xb8b4a7,'curb');
  wall(4.99,-6.91,11.67,-6.91,.23,.19,.19,0xb8b4a7,'curb');

  // 도로 쪽 황·백 감속 표시. 색은 낡은 콘크리트 표면의 밝기와 결을 공유한다.
  for(let k=0;k<13;k++){
    const l=-6.67+k*.61;
    strip(4.52,7.23,l,l+.597,.013,'stripe',k%2?0xffca5f:0xf2f0eb,4.55,7.21);
  }
  for(const [dir,v] of [[1,-1.02],[-1,-5.24]]) {
    const u=dir===1?8.83:9.17;
    strip(u-.72,u+.72,v-.076,v+.076,.017,'stripe',0xf9f8f4);
    for(const sign of [-1,1]) {
      quad(ground(u+.99*dir,v,.019),ground(u+.36*dir,v+sign*.32,.019),
        ground(u+.21*dir,v+sign*.27,.019),ground(u+.72*dir,v,.019),0xf6f6f3,'stripe');
    }
  }
  // 출차·입차기. 한쪽씩 각각 다른 위치에 설치된 차단봉과 하부 베이스.
  for(const [u,dir,len] of [[7.74,-1,2.5],[9.50,1,3.25]]){
    const v=-3.34,y=base(u,v);
    box(u,v,y+.006,.51,.52,.105,0x8f8d85,'curb');
    box(u,v,y+.614,.377,.38,1.12,0xe89b14);
    box(u,v,y+1.171,.395,.392,.073,0xffb92c);
    box(u,v,y+.087,.391,.39,.05,0xb37923,'steel');
    box(u,v,y+.97,.386,.389,.012,0xa06a16);
    box(u-.197,v,y+1.041,.04,.277,.094,0x5f5142,'steel');
    rod([u-.236,y+1.051,v],[u-.164,y+1.051,v],.072,0xd0d1cd);
    const b=dir<0?u-.245:u+.245;
    box(b,v+len*.5*dir,y+1.05,.064,len,.092,0xf2f1eb);
    for(let j=.37;j<len-.24;j+=.68) box(b,v+dir*(j+.14),y+1.05,.068,.29,.08,0xbd3133);
    for(const p of [-.112,.112]) rod([u-.221,y+1.078,v+p],[u-.243,y+1.078,v+p],.013,0xcccfcf);
  }
  // 철제 배수 트렌치와 두 램프 사이의 분리대. 지하층은 이 단계에서 절개하지 않는다.
  strip(11.56,11.83,-6.65,1.29,.012,'steel',0x403f3a);
  for(let v=-6.62;v<1.28;v+=.09) {
    rod(ground(11.57,v,.026),ground(11.82,v,.026),.015,0x8a8980);
  }
  wall(11.86,-6.68,15.8,-6.68,.24,.74,1.17,0xf1f0e9);
  wall(11.86,1.31,15.8,1.31,.24,.86,1.42,0xf3f1e9);
  wall(11.96,-2.83,15.8,-2.83,.49,.17,.27,0xcac7bc,'curb');
  for(const v of [-6.39,1.02]){
    wall(11.89,v,15.84,v,.31,.26,.26,0xe8c35b,'paint');
    for(let i=0;i<7;i++) wall(12.05+i*.54,v,12.28+i*.54,v,.32,.269,.269,0x393835,'paint',.01);
  }

  // 보도 모서리 회색 블록담과 단차. 출입구 옆 폐기물 수거함 2기와 뒤편 작은 통.
  wall(2.86,2.98,11.7,2.98,.22,1.53,1.56,0xd3d0c7);
  wall(2.86,2.98,2.86,5.72,.22,1.53,1.53,0xd2cfc3);
  wall(2.85,2.98,11.7,2.98,.265,1.59,1.62,0xe0dfd5,'curb',1.53);
  wall(2.86,2.98,2.86,5.72,.265,1.59,1.59,0xe0dfd5,'curb',1.53);
  for(let j=0;j<7;j++){
    const h=.10+j*.205;
    wall(2.86,2.97,11.65,2.97,.225,h+.011,h+.011,0x85837c,'paint',h);
    wall(2.85,2.98,2.85,5.71,.225,h+.011,h+.011,0x85837c,'paint',h);
    for(let v=3.12+(j%2)*.192;v<5.68;v+=.386){
      box(2.746,v,base(2.746,v)+h+.105,.012,.011,.188,0x86857e);
    }
  }
  for (const [u,w,depth,height,lid] of [[4.98,1.35,.81,1.02,0xa6363f],[6.47,1.41,.81,1.02,0xad3e46],[7.58,.56,.56,.77,0x3664ad]]) {
    const v=2.2, y=base(u,v)+.16;
    // 바퀴 높이도 각 모서리의 실제 경사면에서 잰다.
    for(const du of [-1,1]) for(const dv of [-1,1]) {
      const x=u+du*w*.39,z=v+dv*depth*.38,bottom=base(x,z)+.157;
      box(x,z,(bottom+y+.19)/2,.081,.081,y+.19-bottom,0x343436,'steel');
    }
    box(u,v,y+height*.49+.043,w-.08,depth-.082,height-.095,0x9dabb5);
    box(u,v,y+height-.086,w+.018,depth+.02,.068,0x65747c);
    box(u,v,y+height-.022,w+.04,depth+.055,.062,lid);
    for(const dv of [-.27,.27]) box(u,v+dv*depth,y+height+.012,w*.91,.028,.018,lid);
    for(const du of [-1,1]) box(u+du*w*.50,v,y+height-.109,.035,.24,.055,0x262e31);
    if(w>1)box(u-.12,v-.5*depth+.031,y+height-.29,.51,.022,.138,0x426096);
  }
  // 거리뷰에 보이는 연두색 모서리 수거함. 읽히지 않는 상표·관리번호는 쓰지 않는다.
  const binY=base(9.25,2.18)+.16;
  box(9.25,2.18,binY+.63,1.05,1.15,1.28,0xb4c3c8);
  box(9.25,2.18,binY+1.26,1.10,1.19,.07,0x80ac70);
  box(9.38,2.18,binY+1.65,.78,1.12,.74,0xc5cfcf);
  box(8.986,2.18,binY+1.79,.046,.65,.224,0x4b5a56);
  box(9.34,2.18,binY+2.03,.97,1.19,.065,0x77a978);

  // 코너 전신주, 금속 등주, 가까운 보안등 및 안쪽 구형 등.
  function post(u:number,v:number,r:number,top:number,tint:number,key:Finish='steel',cap=r) {
    const y=base(u,v);
    rod([u,y+.018,v],[u,y+top,v],r,tint,key,cap);
  }
  const pu=2.79,pv=2.24,py=base(pu,pv);
  post(pu,pv,.176,10.75,0xd0cfcc,'curb',.119);
  post(pu,pv,.182,2.31,0x777774);
  for(const h of [2.32,2.75,3.29,4.15,5.4,6.35,7.01,7.52,8.69]){
    rod([pu,py+h,pv],[pu,py+h+.035,pv],.181-.0043*h,0x969695);
  }
  box(pu-.153,pv-.141,py+2.18,.17,.15,.254,0x292932,'steel',-.48);
  box(pu-.168,pv-.184,py+2.14,.16,.092,.074,0xadafb2,'paint',-.48);
  for(const v of [pv-.19,pv+.19])rod([pu,py+2.79,v],[pu,py+8.04,v],.015,0x303036);
  // 전선은 사진에서 확인되는 전주 부착부의 굴곡만 표현한다.
  for (let i=0;i<3;i++){
    emit(new THREE.TorusGeometry(.204+i*.018,.013,5,24).rotateY(-.68).translate(pu-.13,py+4.1,pv-.16),0x252526,'paint');
  }
  post(2.624,2.765,.072,5.63,0xa5a7a9,'steel',.061);
  post(2.624,2.765,.075,2.22,0x67686a);
  post(2.642,3.54,.056,4.48,0x777c7d,'steel',.043);
  post(2.642,3.54,.084,.99,0x727374);
  const lampY=base(2.642,3.54)+4.22;
  rod([2.642,lampY,3.54],[2.08,lampY+.38,4.1],.032,0x989996);
  emit(new THREE.SphereGeometry(.19,18,10).scale(.93,.4,1.55).rotateY(-.67).translate(2.05,lampY+.4,4.11),0x4c5052,'steel');
  box(2.048,4.11,lampY+.337,.18,.34,.026,0xdad7cd,'paint',-.67);
  post(11.52,2.23,.051,5.45,0xa8a9a4);
  emit(new THREE.SphereGeometry(.18,16,10).translate(11.52,base(11.52,2.23)+5.47,2.23),0xe3e0cd,'paint');
  // 소형 원형 맨홀. 노면 삼각망에서 원판의 둘레 점을 따로 접지한다.
  const lid=coverLidGeometry(3.92,0,.51,.335);
  const lp=lid.attributes.position;
  for(let i=0;i<lp.count;i++)lp.setY(i,base(lp.getX(i),lp.getZ(i))+.016);
  lid.computeVertexNormals();
  const lidMesh=new THREE.Mesh(lid,lidMaterial??=coverMaterial());
  lidMesh.receiveShadow=true;
  group.add(lidMesh);

  // 전정된 수풀 외피. 길이·폭은 거리뷰에서 식재대 양끝으로 역투영했다.
  // 반복 구 대신 실제 식재선 안에서 작은 가지와 CC0 개별 잎의 방향을 바꾼다.
  let state=57;
  const rand=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  function hedge(u0:number,v0:number,u1:number,v1:number,width:number,height:number,olive:boolean) {
    const len=Math.hypot(u1-u0,v1-v0), du=(u1-u0)/len,dv=(v1-v0)/len;
    for(let j=0;j<len/.20;j++) {
      const d=(j+.3)*.20;
      const u=u0+d*du,v=v0+d*dv,y=base(u,v)+.12;
      const h=height*(.9+.16*rand()), w=width*(.86+.2*rand());
      if(j%2===0)rod([u,y-.058,v],[u+.03,y+h*.62,v-.02],.034,0x67503b,'paint',.021);
      // 안쪽은 어두운 수관, 표면에는 개별 나뭇잎과 밝은 새순.
      const inner = new THREE.SphereGeometry(1,8,7).scale(.31,h*.395,w*.385).rotateY(-Math.atan2(dv,du));
      emit(inner.translate(u,y+.54*h,v),olive?0x595c36:0x263d28,'paint');
      for(let l=0;l<330;l++){
        const phi=rand()*Math.PI*2,ax=(rand()-.5)*.34;
        const ar=(.41+.11*rand()), off=w*ar*Math.cos(phi),dy=h*(.54+ar*Math.sin(phi));
        const p=u+du*ax-dv*off, r=v+dv*ax+du*off;
        const y0=y+dy,angle=phi*.48+rand()*Math.PI*2;
        const dx=Math.cos(angle)*(.018+rand()*.015),dz=Math.sin(angle)*(.018+rand()*.015);
        const tx=dz*2.5,tz=-dx*2.5,ty=.019+.053*rand();
        const col=olive?[0xcce192,0xc9d582,0xebeba0]:[0x83bb8a,0x95c68d,0x76a978,0x6da073];
        const k=Math.floor(rand()*4);
        quad([p-dx,y0,r-dz],[p-dx+tx,y0+ty,r-dz+tz],[p+dx+tx,y0+ty,r+dz+tz],[p+dx,y0,r+dz],
          col[Math.floor(rand()*col.length)],'leaves',[k*.25,.01,k*.25+.248,.99]);
      }
    }
  }
  hedge(4.31,-12.36,4.37,-8.79,.97,1.09,true);
  hedge(4.46,-8.83,5.46,-7.54,1.09,1.23,false);
  hedge(5.46,-7.54,11.37,-7.72,1.22,1.26,false);
  // 오른쪽으로 넓게 펼쳐진 소나무와 원추형 측백류의 바깥 잔가지.
  // 각 수관 속의 기존 잎 자산을 같은 나무 안에서 겹쳐 성긴 가지가 비쳐 보이는 것을 줄인다.
  function twigs(u:number,v:number,h:number,w:number,conical:boolean) {
    const y=base(u,v)+.07;
    const count=conical?500:420;
    for(let k=0;k<count;k++) {
      const theta=rand()*Math.PI*2, t=rand();
      const r=conical ? w*.46*(1-.66*t) : w*.425*Math.sqrt(1-(2*t-1)**2);
      const radius=r*(.47+.52*rand())*(.83+.13*Math.cos(theta*5+t));
      const x=u+radius*Math.cos(theta),z=v+radius*Math.sin(theta);
      const height=y+h*(conical?.23+.67*t:.45+.43*t)+.26*Math.sin(theta*4);
      const half=.21+.21*rand(),alpha=theta+rand()-.5;
      const dx=Math.sin(alpha)*half,dz=-Math.cos(alpha)*half;
      const outward=half*(.57+rand()*.83),tx=Math.cos(theta)*outward,tz=Math.sin(theta)*outward;
      const rise=half*(.88+rand()*.78);
      quad([x-dx,height,z-dz],[x-dx+tx,height+rise,z-dz+tz],[x+dx+tx,height+rise,z+dz+tz],
        [x+dx,height,z+dz],k%3===0?0xb6f19d:0x9feeaa,'needles');
    }
  }
  twigs(7.6,-10.63,8.85,3.98,true);
  twigs(11.56,-10.15,6.76,6.51,false);


  for(const [key,b] of batches) {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(b.xyz,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(b.rgb,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2));
    geo.setAttribute('normal',new THREE.Float32BufferAttribute(b.normals,3));
    if(key!=='leaves'&&key!=='needles')geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,material(key));
    mesh.name='seocho-entry-'+key;
    mesh.receiveShadow=true;
    mesh.castShadow=key!=='road'&&key!=='stripe'&&key!=='soil';
    group.add(mesh);
  }
  g.add(group);
  // 점 위치로 확인되는 수목만 재현한다. 수종은 실측 수형에 맞춘 표현용 분류다.
  for(const [model,u,v,h,cw,ry] of [
    ['metasequoia',7.6,-10.63,8.85,3.98,2.4],
    ['pine',11.56,-10.15,6.76,6.51,.81],
    ['chestnut',3.675,2.539,5.82,4.02,1.68]
  ] as const) {
    const y=base(u,v)+(v>0?.16:.058);
    const tree=treeField(model,[{x:X(u,v),z:Z(u,v),h,cw,ry,y:y-.09}]);
    tree.name='seocho-entry-tree-'+model;
    g.add(tree);
  }
}
