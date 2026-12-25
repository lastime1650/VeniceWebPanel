// Seooreung-ro, point 66. The pole, two black bollards and tactile strip are
// visible in pan-194 and pan-239. See corner.py for the pavement check.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trafficPart } from './trafficSurfaces';
import { cornerBollard } from './hdFacilities';
import { paving } from './streetSurfaces';
import { districtUtilitySites, districtUtilityRuns } from './districtUtilitySites';
import { hospitalRim,hospitalSeats,atHospital } from './districtGreenHospital';
import { outlines,equipment,X,Z,type XY } from './districtGreenSurvey';

// Share the mesh footprints with pedestrian queries. No duplicate rectangles
// from bounding boxes. Preserve the gap for the traffic-island service cabinet.
function footprint(name:string,ring:XY[],opening?:XY[]){
  const pts=ring.flat(), xs=ring.map(p=>p[0]), zs=ring.map(p=>p[1]);
  return {name,pts,opening:opening?.flat(),x0:Math.min(...xs),x1:Math.max(...xs),z0:Math.min(...zs),z1:Math.max(...zs)};
}
const localRing=(points:XY[]):XY[]=>points.map(([x,z])=>[X+x,Z+z]);
// The inner lip is only 39 cm from the facade. Pushing a pedestrian
// 45 cm past it crosses the wall. Only the street-facing edges are exits.
export const hospitalBed={...footprint('최원호병원 화단',hospitalRim),walkEdge:hospitalRim.slice(0,9).flat()};
export const districtSolids=[
  hospitalBed,
  ...hospitalSeats.map(([s,d,w])=>{
    const a=w*.5+.026,b=.427;
    return footprint('최원호병원 벤치',[
      atHospital(s-a,d-b),atHospital(s+a,d-b),atHospital(s+a,d+b),atHospital(s-a,d+b)
    ]);
  }),
  ...outlines.map((ring,i)=>footprint('본서부병원앞 교통섬 화단',localRing(ring),i===0?localRing(equipment):undefined)),
];

const feet=[
  {x:-16878.37,z:-11338.28,r:.115,name:'공영주차장 안내판'},
  {x:-16879.17,z:-11338.18,r:.12,name:'보도 볼라드'},
  {x:-16880.17,z:-11337.50,r:.12,name:'보도 볼라드'},
];
export const districtPosts=[
  ...feet,
  ...[...districtUtilitySites,...districtUtilityRuns].flatMap(s=>s.posts.map(([x,z])=>({x,z,r:.21,name:'전주'}))),
];

// Gate only the inferred white railing, leaving NGII safety facilities intact.
// The curb and planted hedge are continuous in the two recorded directions.
export function hospitalHedge(x:number,z:number) {
  if(x<-16878.3||x>-16861||z<-11339||z>-11315)return false;
  const u=x+16877.36,v=z+11337.72;
  const d=u*.595+v*.804;
  return d>0 && d<26 && Math.abs(u*.804-v*.595)<1.32;
}

export function buildSeooreungCorner(g:THREE.Group,x0:number,z0:number,size:number,H:(x:number,z:number)=>number){
  const {x,z}=feet[0];
  if(x<x0||x>=x0+size||z<z0||z>=z0+size)return;
  const root=new THREE.Group();
  root.name='district-corner/seooreung';
  root.userData.corner=feet.map(t=>[t.x,H(t.x,t.z),t.z]);
  const group=new THREE.Group();
  group.position.set(x,H(x,z),z);
  group.rotation.y=Math.atan2(-.562,-.827);
  const metal=new THREE.MeshStandardMaterial({color:0xb5b2a9,roughness:.49,metalness:.59});
  const parts:THREE.BufferGeometry[]=[];
  const pipe=(y:number,h:number,r:number)=>parts.push(new THREE.CylinderGeometry(r,r,h,16).translate(0,y,0));
  pipe(2.39,5.05,.068);pipe(.025,.05,.115);pipe(4.914,.04,.074);
  const W=1.48,B=.68,C=.82,level=4.415;
  for(const side of [-1,1]){
    pipe(level+side*B/2,.083,.084);
    parts.push(new THREE.CylinderGeometry(.026,.026,W+.09,12)
      .rotateZ(Math.PI/2).translate(C-.035,level+side*B/2,0));
  }
  parts.push(new THREE.BoxGeometry(W,B,.038).translate(C,level,0));
  const frame=mergeGeometries(parts)!;
  for(const p of parts)p.dispose();
  trafficPart(frame,metal,'steel');
  const post=new THREE.Mesh(frame,metal);
  post.castShadow=post.receiveShadow=true;
  group.add(post);
  // Only the large legend is legible. No guessed phone number, name or arrow.
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=352;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#4a3f45';ctx.fillRect(0,0,768,352);
  ctx.fillStyle='#eeeeeb';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold 117px "Malgun Gothic",sans-serif';
  for(const [i,v] of [...'공영주차장'].entries())ctx.fillText(v,126+i*129,180,116);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
  const face=new THREE.MeshStandardMaterial({map:tex,roughness:.49});
  const fg=new THREE.PlaneGeometry(W-.018,B-.033);trafficPart(fg,face,'signFace');
  const front=new THREE.Mesh(fg,face);
  front.position.set(C,level,.021);group.add(front);root.add(group);
  const extra=(g.userData.extra??={mats:[],tex:[]});
  extra.mats.push(metal,face);extra.tex.push(tex);
  for(const t of feet.slice(1)){
    const b=cornerBollard();b.position.set(t.x,H(t.x,t.z),t.z);
    b.castShadow=b.receiveShadow=true;root.add(b);
  }
  const dx=-.827,dz=.562,tx=-16880.04,tz=-11338.43;
  const grid=new THREE.PlaneGeometry(1.8,.6,6,2).rotateX(-Math.PI/2);
  const p=grid.getAttribute('position'),uv=grid.getAttribute('uv');
  for(let i=0;i<p.count;i++){
    const u=p.getX(i),v=p.getZ(i),a=tx+dx*u-dz*v,b=tz+dz*u+dx*v;
    p.setXYZ(i,a-tx,H(a,b)+.008,b-tz);uv.setXY(i,uv.getX(i)*6,uv.getY(i)*2);
  }
  grid.computeVertexNormals();
  const dots=new THREE.Mesh(grid,paving(false));trafficPart(grid,dots.material,'tactile');
  dots.position.set(tx,0,tz);dots.receiveShadow=true;root.add(dots);
  g.add(root);
}
