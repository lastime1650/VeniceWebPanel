// Indexed surface builder shared by residential gates, ramps and pavements.
// X follows the frontage. Positive local Z points outwards.
import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import type { PointXZ } from './estateCourtPlan';
import { phLoad } from './replicaBuildings';

export type Height=(x:number,z:number)=>number;
export type P=[number,number,number];
export type Layer='paint'|'stone'|'metal'|'clear'|'tint'|'screen'|'wood'|'paving'|'sign'|'cycle'|'pavers'|'rubble'|'access';
interface Finish {pos:number[];uv:number[];col:number[];idx:number[]}
const mats=new Map<Layer,THREE.Material>();
const transport=new Map<Layer,THREE.Material>();
const overlays=new Map<Layer,THREE.Material>();
function walkOverlay(k:Layer){
  const found=overlays.get(k);if(found)return found;
  const m=courtMaterial(k).clone();
  // The stock sidewalk is drawn with a -2 slope bias. On oblique views
  // its curb edged back through the higher paver plane from about 8m.
  m.polygonOffset=true;m.polygonOffsetFactor=-3;m.polygonOffsetUnits=-3;
  overlays.set(k,m);return m;
}
const colors=new Map<number,THREE.Color>();
function color(k:number) {
  if(!colors.has(k))colors.set(k,new THREE.Color(k));
  return colors.get(k)!;
}
function lettering(access=false) {
  const c=document.createElement('canvas');
  c.width=1024;c.height=4096;
  const g=c.getContext('2d')!;
  g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fff';
  const text=access?['마곡 엠밸리 17단지','OUT','IN','P','주차장','외부인 출입금지','107','108']:['O N E','PERLA','GATE 1-2','RAEMIAN','원페를라','IN','OUT','FOREON','OLYMPIC PARK','','P','2.3m','소방차','전용','119','서리풀 이글루','5초소','R I C E N Z',
    '뷰티온의원','피부과','필러','제모','보톡스','리프팅','재활의학과의원','척추   관절   통증',
    '24시 품 동물의료센터','심장','CT','종양','AVENUE','P O O M'];
  for(const [i,t] of text.entries()){
    g.save();
    g.translate(512,64+128*i);
    g.font=(i===0||i===1?'800 112px Arial':'bold 109px "Malgun Gothic", Arial, sans-serif');
    if(t){g.scale(1000/g.measureText(t).width,1);g.fillText(t,0,0);}
    g.restore();
  }
  const map=new THREE.CanvasTexture(c);
  map.anisotropy=4;
  return map;
}
export function courtMaterial(k:Layer){
  const seen=mats.get(k);
  if(seen)return seen;
  let m:THREE.MeshStandardMaterial;
  if(k==='sign'||k==='access'){
    m=new THREE.MeshStandardMaterial({vertexColors:true,map:lettering(k==='access'),alphaTest:.41,roughness:.38});
  }else if(k==='clear'||k==='screen'||k==='tint'){
    // The green acrylic has very low opacity. The gate's mullion wall
    // behind the booth is opaque so that the door reads at an oblique angle.
    m=new THREE.MeshStandardMaterial({vertexColors:true,roughness:k==='tint'?.24:.13,metalness:.26,
      transparent:k!=='tint',opacity:k==='screen'?.135:k==='tint'?1:.32,depthWrite:k==='tint',
      side:THREE.DoubleSide,envMapIntensity:k==='tint'?.95:.81});
    m.forceSinglePass=true;
  }else if(k==='stone'||k==='paving'||k==='cycle'||k==='pavers'||k==='rubble'){
    const id=k==='rubble'?'cobblestone_floor_04':k==='stone'?'granite_tile_03':k==='pavers'?'square_concrete_pavers':k==='cycle'?'asphalt_04':'stone_tile_wall';
    m=new THREE.MeshStandardMaterial({vertexColors:true,map:phLoad(id,'diff',true),
      normalMap:phLoad(id,'nor',false),normalScale:new THREE.Vector2(.48,.48),
      roughnessMap:phLoad(id,'rough',false),roughness:.97});
  }else{
    m=new THREE.MeshStandardMaterial({vertexColors:true,roughness:k==='metal'?.36:.74,metalness:k==='metal'?.48:.02});
  }
  m.name='estate-court-'+k;
  mats.set(k,m);
  return m;
}
const metric=(a:P,b:P)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
// Build into one indexed mesh per finish. All positions are in world metres.
// Pitch is the change of y across a box, never the tilt of its end posts.
export class Surface {
  private readonly layers=new Map<Layer,Finish>();
  constructor(private x:number,private z:number,private angle:number){}
  axis(x:number,z:number,angle:number){this.x=x;this.z=z;this.angle=angle;}
  point(u:number,y:number,d:number):P{
    const c=Math.cos(this.angle),s=Math.sin(this.angle);
    return [this.x+c*u+s*d,y,this.z-s*u+c*d];
  }
  face(k:Layer,c:number,a:P,b:P,d:P,e:P,shade=1,sign=-1,phase=0,phaseY=0){
    let f=this.layers.get(k);
    if(!f){f={pos:[],uv:[],col:[],idx:[]};this.layers.set(k,f);}
    const top=f.pos.length/3;
    const tile=k==='stone'?1.93:2.28;
    const u=metric(a,b)/tile,v=metric(a,e)/tile;
    if(sign>=0){
      const lo=1-(sign+1)/32,hi=lo+1/32;
      f.uv.push(0,lo,1,lo,1,hi,0,hi);
    }else f.uv.push(phase,phaseY,phase+u,phaseY,phase+u,v+phaseY,phase,v+phaseY);
    const C=color(c),scale=k==='stone'?6.4:k==='paving'?2.12:k==='cycle'?4.18:k==='pavers'?6.46:k==='rubble'?3.24:1;
    for(const p of [a,b,d,e]){
      f.pos.push(...p);f.col.push(C.r*scale*shade,C.g*scale*shade,C.b*scale*shade);
    }
    f.idx.push(top,top+1,top+2,top,top+2,top+3);
  }
  panel(k:Layer,c:number,u:number,y:number,d:number,w:number,h:number,rise=0,sign=-1){
    const a=u-w/2,b=u+w/2,v=y-rise/2,t=y+rise/2;
    this.face(k,c,this.point(a,v-h/2,d),this.point(b,t-h/2,d),this.point(b,t+h/2,d),this.point(a,v+h/2,d),1,sign);
  }
  box(k:Layer,col:number,u:number,y:number,d:number,w:number,h:number,l:number,rise=0,offset=0,phase=0){
    const p=(i:number,j:number,r:number):P=>this.point(u+i*w*.5+j*offset*.5,y+j*h*.5+i*rise*.5,d+r*l*.5);
    const a=p(-1,-1,1),b=p(1,-1,1),c=p(1,1,1),e=p(-1,1,1);
    const f=p(-1,-1,-1),g=p(1,-1,-1),j=p(1,1,-1),t=p(-1,1,-1);
    this.face(k,col,a,b,c,e,1,-1,phase);
    this.face(k,col,g,f,t,j,.92,-1,phase);
    this.face(k,col,e,c,j,t,1.03);
    this.face(k,col,f,g,b,a,.69);
    this.face(k,col,b,g,j,c,.92);
    this.face(k,col,f,a,e,t,.93);
  }
  // A low-sided tube along an arbitrary 3D segment. Use a shared reference
  // normal for successive spans to keep the first and last rings aligned.
  tube(k:Layer,col:number,a:P,b:P,r:number,facets=8,r2=r){
    const h=metric(a,b);
    if(h<.0001)return;
    const x=(b[0]-a[0])/h,y=(b[1]-a[1])/h,z=(b[2]-a[2])/h;
    const d=Math.hypot(z,x);
    const u=d>.0001?z/d:1,v=d>.0001?-x/d:0;
    const ring=(p:P,rad:number,i:number):P=>{
      const c=Math.cos(i*2*Math.PI/facets)*rad,s=Math.sin(i*2*Math.PI/facets)*rad;
      return [p[0]+u*c+y*v*s,p[1]+(z*u-x*v)*s,p[2]+v*c-y*u*s];
    };
    for(let i=0;i<facets;i++)this.face(k,col,ring(a,r,i),ring(a,r,i+1),ring(b,r2,i+1),ring(b,r2,i));
  }
  finish(g:THREE.Group,name:string,footway=false,overWalk=false) {
    for(const [kind,f] of this.layers){
      if(!f.idx.length)continue;
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(f.pos,3));
      geo.setAttribute('uv',new THREE.Float32BufferAttribute(f.uv,2));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(f.col,3));
      geo.setIndex(f.idx);geo.computeVertexNormals();geo.computeBoundingSphere();
      let mat=overWalk?walkOverlay(kind):courtMaterial(kind);
      // Only the street-side barrier, gate controls and access hardware use these
      // variants. Never reassign the original finish shared by other buildings.
      if(/^(estate-onbit|estate-perla-gate|estate-metrobl)$/.test(name)&&
          /^(metal|screen|clear|wood|paint|access|sign)$/.test(kind)){
        let part=transport.get(kind);
        if(!part){part=mat.clone();transport.set(kind,part)}
        mat=part;
        trafficPart(geo,mat,kind==='metal'?'steel':kind);
      }
      const mesh=new THREE.Mesh(geo,mat);
      mesh.name=name+'-'+kind;
      if(footway)mesh.userData.footway=true;
      mesh.castShadow=kind!=='screen'&&kind!=='clear'&&kind!=='sign'&&kind!=='access'&&kind!=='paving';
      mesh.receiveShadow=true;
      g.add(mesh);
    }
    this.layers.clear();
  }
}

export class Forecourt extends Surface {
  constructor(private transform:(u:number,d:number)=>PointXZ,angle:number,private H:Height){
    super(...transform(0,0),angle);
  }
  height(u:number,d:number,h=0){return this.H(...this.transform(u,d))+h;}
  ground(u:number,d:number,h:number):P{return this.point(u,this.height(u,d,h),d);}
  strip(k:Layer,c:number,a:number,e:number,r:number,t:number,dy:number,shift=0){
    const nx=Math.max(1,Math.ceil((e-a)/2.45)),nz=Math.max(1,Math.ceil((t-r)/2.45));
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const p=(f:number,g:number)=>this.ground(a+(e-a)*(i+f)/nx+shift*(j+g)/nz,r+(t-r)*(j+g)/nz,dy);
      this.face(k,c,p(0,1),p(1,1),p(1,0),p(0,0),1,-1,.17*i-.31*j);
    }
  }
  curb(a:number,r:number,t:number,sign:number){
    for(let j=r;j<t;j+=1.6){
      const f=Math.min(j+1.6,t);
      const p=(v:number,h:number)=>this.ground(a,v,h);
      const d=sign>0?j:f,e=sign>0?f:j;
      this.face('stone',0xbebeb8,p(e,.047),p(d,.047),p(d,.263),p(e,.263));
    }
  }
}
