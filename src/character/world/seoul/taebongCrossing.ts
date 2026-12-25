import * as THREE from 'three';
import {deckAsphalt,streetPaint} from './roads';
import {applyCut} from './cuts';
import {taebongStructure} from './taebongStructure';

// NGII -9_4 and 2026-01-02 roadview fcVMUGANtyAkZmr7k1Aerg.
// See refs/street-review/taebong-plan.md. s increases north-east along
// Taebong-ro, u increases to its right. No road or intersection is added.
const ox=-8109.96315189,oz=4384.4581332;
const axis=45.88*Math.PI/180-Math.PI/2,dx=Math.cos(axis),dz=Math.sin(axis);
const xy=(s:number,u:number)=>[ox+s*dx-u*dz,oz+s*dz+u*dx];
const frame=(x:number,z:number)=>[(x-ox)*dx+(z-oz)*dz,(z-oz)*dx-(x-ox)*dz];
export const schoolYellow=new THREE.Color(0xe6b338);
const white=new THREE.Color(0xd8d9d3);
type H=(x:number,z:number)=>number;
type Mark={x:number;z:number;L:number;W:number;a:number;y:number;k:number};
type Builder={quad(points:number[][],color:THREE.Color):void};
type Belongs=(x:number,z:number)=>boolean;

export function taebongCell(x:number,z:number,size:number){
  return x<-8044&&x+size>-8186&&z<4455&&z+size>4310;
}

export function taebongZebra(x:number,z:number){
  const [s,u]=frame(x,z);
  // Eight distinct 5321 footprints. Keep both walking directions, changing
  // the actual HD paint once, never overlaying a second set of yellow bars.
  return (u>=-17.5&&u<=7.4&&((s>=-42.5&&s<=-35.8)||(s>=-10.2&&s<=-4.1)))
    ||(s>=-26&&s<=-17.5&&u>16.2&&u<20.8)
    ||(s>=-31.7&&s<=-22.5&&u>-28.9&&u<-23.6);
}

export function taebongTurnBay(x:Float32Array,z:Float32Array){
  const a=frame(x[0],z[0]),b=frame(x[x.length-1],z[z.length-1]);
  return Math.hypot(a[0]-25,a[1]+3.86)<.14&&Math.hypot(b[0]-5.56,b[1]+3.69)<.14;
}

type Surface={p:number[];c:number[];uv:number[];idx:number[]};
const buffer=():Surface=>({p:[],c:[],uv:[],idx:[]});
const pigment=new THREE.Color().setRGB(1.44,.34,.32);
let binder:THREE.MeshStandardMaterial|undefined,lettering:THREE.MeshStandardMaterial|undefined;

// The mask encodes only observed lettering and the 50 disc. The asphalt grain,
// reflectance and paint wear are the same materials as the surrounding street.
function stencil(){
  if(lettering)return lettering;
  const el=document.createElement('canvas');el.width=512;el.height=2048;
  const ctx=el.getContext('2d')!;
  ctx.fillStyle='#000';ctx.fillRect(0,0,512,2048);
  ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';
  ['어린이','보호구역','천천히'].forEach((text,i)=>{
    ctx.save();ctx.translate(256,256+i*512);ctx.scale(1,2.8);
    ctx.font='900 158px "Malgun Gothic",sans-serif';ctx.fillText(text,0,0,487);
    ctx.restore();
  });
  ctx.beginPath();ctx.arc(256,1792,248,0,2*Math.PI);ctx.fill();
  ctx.fillStyle='#000';ctx.font='bold 306px Arial';ctx.fillText('50',256,1801,379);
  const mask=new THREE.CanvasTexture(el);mask.anisotropy=8;
  const m=streetPaint();m.alphaMap=mask;m.alphaTest=.48;m.polygonOffsetFactor=-7;m.polygonOffsetUnits=-7;
  m.userData.shared=true;
  return lettering=applyCut(m);
}

function redAsphalt(){
  if(binder)return binder;
  const m=deckAsphalt();
  m.vertexColors=true;m.polygonOffsetFactor=-3.5;m.polygonOffsetUnits=-3.5;
  m.userData.shared=true;
  return binder=applyCut(m);
}

function attach(g:THREE.Group,buf:Surface,mat:THREE.Material,name:string){
  if(!buf.idx.length)return;
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(buf.p,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(buf.c,3));
  if(buf.uv.length)geo.setAttribute('uv',new THREE.Float32BufferAttribute(buf.uv,2));
  geo.setIndex(buf.idx);geo.computeVertexNormals();geo.computeBoundingSphere();
  const mesh=new THREE.Mesh(geo,mat);
  mesh.name=name;mesh.receiveShadow=true;g.add(mesh);
}

export class Taebong {
  private red=buffer();
  private words=buffer();
  constructor(private b:Builder,private H:H,private owns:Belongs){}
  private point(x:number,z:number,h:number){
    return [x,this.H(x,z)+.10+h,z];
  }
  // Section mesh follows the same terrain triangles as the HD surface.
  private surface(fn:(s:number,u:number)=>number[],length:number,width:number,ink:THREE.Color,
    mask=-1,whole=false){
    const data=mask<0?this.red:this.words;
    const n=Math.ceil(length/.85),m=Math.ceil(width/.85);
    for(let i=0;i<n;i++)for(let j=0;j<m;j++){
      const [x,z]=fn((i+.5)/n,(j+.5)/m);
      if(!whole&&!this.owns(x,z))continue;
      const at=data.p.length/3;
      for(const [f,t] of [[i,j],[i,j+1],[i+1,j+1],[i+1,j]]){
        const [px,pz]=fn(f/n,t/m);
        data.p.push(...this.point(px,pz,mask<0?.004:.019));data.c.push(ink.r,ink.g,ink.b);
        if(mask>=0)data.uv.push(t/m,(3-mask+f/n)*.25);
      }
      data.idx.push(at,at+1,at+2,at,at+2,at+3);
    }
  }

  // Replace the generic double row of white squares on the recorded 534
  // rectangles. Their actual geometry is retained, including width and bearing.
  mark(r:Mark,kind:string,draw:(m:Mark,code:string)=>void,isRoad:Belongs){
    const [s,u]=frame(r.x,r.z),a=Math.cos(r.a),z=Math.sin(r.a);
    if(kind==='5392'&&u>-6.8&&u<-5.3&&s>4&&s<58){
      // Combined left and U-turn, in one 10 m surveyed rectangle.
      const l=(r.L-5)/2;
      draw({...r,x:r.x+l*a,z:r.z+l*z,L:5,W:1.4},'5372');
      draw({...r,x:r.x-l*a,z:r.z-l*z,L:5,W:1.2},'5391');
      return true;
    }
    if(kind!=='534'||s<-35||s>-11||u<-23||u>15||r.L<14||r.L>32)return false;
    const road=(v:number,w:number)=>[r.x+a*v-z*w,r.z+z*v+a*w];
    const p=(v:number,w:number)=>{const [x,y]=road(v,w);return this.point(x,y,.016);};
    // A rectangular mark can protrude under a rounded kerb. Intersect each
    // longitudinal grid line with the actual drivable HD polygons at both ends.
    const limits=new Map<number,number[]>();
    const span=(w:number)=>{
      let pair=limits.get(w);
      if(!pair){
        pair=[-1,1].map(side=>{
          let a=0,b=r.L/2;
          const inside=(l:number)=>{const [x,z]=road(side*l,w);return isRoad(x,z);};
          if(inside(b))return side*b;
          for(let j=0;j<12;j++){
            const mid=(a+b)/2;
            if(inside(mid))a=mid;else b=mid;
          }
          return side*Math.max(0,a-.052);
        });
        limits.set(w,pair);
      }
      return pair;
    };
    this.surface((f,t)=>{
      const w=(t-.5)*r.W,[lo,hi]=span(w);
      return road(lo+(hi-lo)*f,w);
    },r.L,r.W,pigment,-1,true);
    const paint=(v:number,l:number,w:number,b:number)=>{
      const left=span(w),right=span(b);
      const lo=Math.max(v,left[0],right[0]),hi=Math.min(v+l,left[1],right[1]);
      if(hi>lo+.008)this.b.quad([p(lo,w),p(lo,b),p(hi,b),p(hi,w)],white);
    };
    const n=Math.round(r.L/2),d=r.L/n;
    for(let i=0;i<n;i++){
      paint((i-n/2+.27)*d,.46*d,-.055,.055);
      // The white edge is on the traffic side, not on the yellow zebra.
      const side=u<-20?1:-1;
      const edge=side*(r.W/2-.07);
      paint((i-n/2)*d,d,edge-.047,edge+.047);
    }
    return true;
  }

  async build(g:THREE.Group){
    // Limits of the two red approaches and the bicycle lanes follow the
    // actual B2 edges. No coating is projected through the intersection.
    const pave=(s:number,t:number,l:number,r:number,left:number,right:number)=>
      this.surface((a,b)=>xy(s+(t-s)*a,(1-b)*(l+(left-l)*a)+b*(r+(right-r)*a)),
        t-s,Math.max(r-l,right-left),pigment);
    pave(.22,44,-16.42,-3.94,-16.95,-4.12);
    pave(-65,-46.3,-6.36,6.25,-6.55,6.41);
    pave(-2.5,37,6.09,7.41,5.62,6.94);
    pave(-3.45,44,-18.21,-16.96,-18.86,-17.53);
    pave(-67,-43.9,-17.47,-16.31,-17.84,-16.59);
    pave(-65,-42.48,6.86,7.98,6.52,7.75);
    const symbol=(s:number,u:number,l:number,w:number,k:number,ink=white)=>{
      this.surface((a,b)=>xy(s+(a-.5)*l,u+(b-.5)*w),l,w,ink,k);
    };
    // Three repeated south-west-facing messages visible from pan 060.
    for(let lane=0;lane<3;lane++){
      const offset=(s:number)=>-1.94+lane*3-.0115*s;
      const s=13.61+lane*.09,u=offset(s);
      // Elliptical speed roundel. The central 50 is an unpainted stencil.
      const edge=(a:number,t:number)=>{
        const [x,z]=xy(s+1.74*Math.cos(a)*t,u+1.056*Math.sin(a)*t);
        return this.point(x,z,.016);
      };
      if(this.owns(...xy(s,u) as [number,number]))for(let j=0;j<44;j++){
        const a=j*Math.PI/22,b=(j+1)*Math.PI/22;
        this.b.quad([edge(a,.8),edge(b,.8),edge(b,1),edge(a,1)],new THREE.Color(0xbb4144));
      }
      symbol(s,u,2.96,1.79,3);
      for(let row=0;row<3;row++){
        const q=23.65-3.37*row+.09*lane;
        symbol(q,offset(q),2.93,2.52,row);
      }
    }
    if(this.red.idx.length)attach(g,this.red,redAsphalt(),'hd-taebong-paving');
    if(this.words.idx.length)attach(g,this.words,stencil(),'hd-taebong-stencil');
    if(this.owns(ox,oz))await taebongStructure(g,this.H);
  }
}
