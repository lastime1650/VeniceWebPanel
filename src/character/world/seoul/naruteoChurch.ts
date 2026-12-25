// 신반포중앙교회 · 신반포중앙유치원. Ground line is the east edge of
// BDK004 (-10_-1 #315). References: 284, 329 and 273-t30 from 2026-07-01.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {pbrMaterial} from '../../render/realism';
const start=[-9045.05,-859.40],end=[-9033.25,-873.35];
const length=Math.hypot(end[0]-start[0],end[1]-start[1]);
const ax=(end[0]-start[0])/length,az=(end[1]-start[1])/length;
const point=(u:number,d:number)=>[start[0]+ax*length*u-az*d,start[1]+az*length*u+ax*d];
const rot=Math.atan2(-az,ax);
function letters(text:string){
  const el=document.createElement('canvas');el.width=1024;el.height=152;
  const ctx=el.getContext('2d')!;
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 127px "Malgun Gothic",sans-serif';
  ctx.fillStyle='#30251e';ctx.fillText(text,516,83,990);
  ctx.fillStyle='#f6f5f1';ctx.fillText(text,512,76,990);
  const map=new THREE.CanvasTexture(el);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  return new THREE.MeshStandardMaterial({map,alphaTest:.37,roughness:.49});
}
function palette(){
  const metal=(color:number)=>new THREE.MeshStandardMaterial({color,metalness:.39,roughness:.4});
  return {
    brick:pbrMaterial('brick',2.15,{tint:0xd8ac95,normalScale:.76}),
    stone:pbrMaterial('wallConcrete',2.7,{gray:.77,flat:.18}),
    glass:new THREE.MeshStandardMaterial({color:0x333842,roughness:.125,metalness:.48,envMapIntensity:1.33}),
    beam:metal(0x595957),silver:metal(0x9e9890),white:metal(0xf9f7ed),
    black:metal(0x272528),wood:pbrMaterial('wood',1.78,{tint:0xe3ab85}),
    church:letters('신반포중앙교회'),school:letters('신반포중앙유치원'),
  };
}
let cache:ReturnType<typeof palette>;
export function churchFront(g:THREE.Group,H:(x:number,z:number)=>number){
  const mats=cache??=palette();
  const groups=new Map<THREE.Material,THREE.BufferGeometry[]>();
  const [x0,z0]=point(.5,0),base=H(x0,z0)+.08;
  const put=(mat:THREE.Material,geo:THREE.BufferGeometry,u:number,h:number,d:number)=>{
    const [x,z]=point(u,d);
    geo.rotateY(rot).translate(x,base+h,z);
    const a=groups.get(mat)??[];a.push(geo);groups.set(mat,a);
  };
  const box=(mat:THREE.Material,u:number,y:number,d:number,w:number,h:number,thickness:number)=>
    put(mat,new THREE.BoxGeometry(w,h,thickness),u,y,d);
  const area=(mat:THREE.Material,u:number,v:number,a:number,b:number,d:number,w:number)=>
    box(mat,(u+v)/2,(a+b)/2,d,(v-u)*length,b-a,w);
  area(mats.brick,.002,.265,-.16,22.68,.137,.294);
  area(mats.brick,.265,.53,20.24,22.68,.137,.294);
  area(mats.brick,.53,.86,3.53,22.68,.137,.294);
  area(mats.stone,.86,.998,3.53,20.78,.085,.218);
  area(mats.black,.86,.998,20.78,22.56,.058,.143);
  for(let i=0;i<=13;i++)box(mats.silver,.865+i*.0101,21.55,.185,.045,1.45,.13);
  for(let i=0;i<7;i++)box(mats.beam,.93,4+i*2.6,.198,2.48,.013,.014);
  for(let i=0;i<4;i++)box(mats.beam,.866+i*.041,12.18,.198,.014,17.18,.014);
  area(mats.wood,.53,.922,-.22,3.53,.11,.239);
  area(mats.black,.922,.998,-.22,3.53,.032,.088);
  for(let i=0;i<60;i++)box(mats.wood,.533+i*.00646,1.77,.266,.061,3.53,.111);
  area(mats.glass,.265,.53,4.45,20.24,.088,.18);
  for(const f of [0,.24,.5,.76,1])box(mats.beam,.265+.265*f,12.36,.236,.067,15.87,.133);
  for(const h of [4.46,5.48,6.93,8.14,9.58,10.7,12.04,13.51,14.18,15.41,16.49,17.85,18.52,19.58,20.23])
    box(mats.silver,.3975,h,.251,4.842,.064,.106);
  area(mats.stone,.264,.531,3.52,4.45,.128,.257);
  area(mats.glass,.265,.53,-.21,3.52,.117,.24);
  for(let i=0;i<=6;i++)box(mats.black,.265+i*.265/6,1.74,.308,.057,3.55,.116);
  box(mats.black,.3975,2.63,.31,4.85,.058,.095);
  box(mats.beam,.3975,3.56,.713,4.96,.51,1.34);
  for(const u of [.271,.524])box(mats.silver,u,1.65,1.19,.099,3.42,.099);
  for(let i=0;i<3;i++)box(mats.stone,.39,.03+i*.059,1.21-i*.28,5.21,.167,.86);
  // Raised individual lettering represented by a cut-out sign face, no street photograph.
  put(mats.church,new THREE.PlaneGeometry(6.22,.922),.41,21.51,.337);
  put(mats.school,new THREE.PlaneGeometry(4.25,.63),.693,9.96,.331);
  put(mats.school,new THREE.PlaneGeometry(3.12,.46),.395,3.56,1.395);
  box(mats.white,.678,17.63,.421,.293,5.73,.199);
  box(mats.white,.678,18.78,.417,3.22,.291,.194);
  for(const [mat,arr]of groups){
    const geo=mergeGeometries(arr,false);
    arr.forEach(o=>o.dispose());
    const mesh=new THREE.Mesh(geo,mat);mesh.castShadow=mesh.receiveShadow=true;
    mesh.name='hd-naruteo-kindergarten';g.add(mesh);
  }
}
