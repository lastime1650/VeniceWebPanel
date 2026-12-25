import {naruteoCrown} from './naruteoSurvey';
import * as THREE from 'three';
import { type StreetField, sampleField, SW } from './streetField';
import type { SeoulLandscape } from './seoulLandscape';
import { hitOpenBlocker, type OpenFacBlocker, treeSightConflict, type TreeSight } from './hdFacilities';
import { inCut } from './cuts';

type V=[number,number,number];
type H=(x:number,z:number)=>number;
const colors=new Map<number,THREE.Color>();
class Sheet {
  pos:number[]=[];col:number[]=[];idx:number[]=[];
  face(a:V,b:V,c:V,d:V,color:number){
    const n=this.pos.length/3;
    let k=colors.get(color);if(!k){k=new THREE.Color(color);colors.set(color,k);}
    this.pos.push(...a,...b,...c,...d);
    for(let i=0;i<4;i++)this.col.push(k.r,k.g,k.b);
    this.idx.push(n,n+1,n+2,n,n+2,n+3);
  }
  add(g:THREE.Group,m:THREE.Material,name:string){
    if(!this.idx.length)return;
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.col,3));
    geo.setIndex(this.idx);geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,m);
    mesh.name='land-'+name;mesh.receiveShadow=true;g.add(mesh);
  }
}
export function paved(f:StreetField|undefined|null,x:number,z:number){
  if(!f?.w)return false;
  const d=sampleField(f,x,z);
  return d>.03&&d<SW-.02&&sampleField({...f,d:f.w},x,z)>.02;
}
export function pavementHeight(H:H,x:number,z:number){
  const a=Math.floor(x/5)*5,b=Math.floor(z/5)*5,u=(x-a)/5,v=(z-b)/5;
  return u+v<=1 ? H(a,b)*(1-u-v)+H(a+5,b)*u+H(a,b+5)*v :
    H(a+5,b+5)*(u+v-1)+H(a+5,b)*(1-v)+H(a,b+5)*(1-u);
}
export function treeBeds(g:THREE.Group,land:SeoulLandscape,field:StreetField,H:H,
    trees:{x:number;z:number;k?:number}[],block:OpenFacBlocker[],sight:TreeSight[]){
  const rail=new Sheet(),kerb=new Sheet();
  let grates=0,beds=0;
  for(const {x,z,k} of trees){
    if(k==null||naruteoCrown(x,z)||!paved(field,x,z)||inCut(x,z)||hitOpenBlocker(block,x,z,1.45)||treeSightConflict(sight,x,z,.18))continue;
    const dx=sampleField(field,x+.5,z)-sampleField(field,x-.5,z),dz=sampleField(field,x,z+.5)-sampleField(field,x,z-.5);
    const t=Math.atan2(dz,dx),nx=Math.cos(t),nz=Math.sin(t);
    const v=(u:number,w:number,y:number):V=>{
      const a=x+nx*u-nz*w,b=z+nz*u+nx*w;
      return [a,pavementHeight(H,a,b)+.26+y,b];
    };
    const rad=.69;
    if([[-rad,-rad],[-rad,rad],[rad,-rad],[rad,rad]].some(([u,w])=>{
      const [a,,b]=v(u,w,0);return !paved(field,a,b)||hitOpenBlocker(block,a,b,.36);
    }))continue;
    const top=(m:Sheet,u:number,w:number,a:number,b:number,y:number,c:number)=>{
      m.face(v(u,w,y),v(u,b,y),v(a,b,y),v(a,w,y),c);
    };
    const raised=k===2||k===7;
    const target=raised?kerb:rail;
    top(kerb,-.64,-.64,.64,.64,.012,raised?0x493425:0x1b1a18);
    for(let i=0;i<4;i++){
      const p=(a:number,b:number,y:number)=>i===0?v(a,b,y):i===1?v(-b,a,y):i===2?v(-a,-b,y):v(b,-a,y);
      const y=raised?.14:.041;
      target.face(p(-rad,rad,y),p(rad,rad,y),p(.588,.588,y),p(-.588,.588,y),raised?0xaaa699:0x535252);
      target.face(p(-rad,rad,y),p(-rad,rad,-.012),p(rad,rad,-.012),p(rad,rad,y),raised?0x868477:0x343638);
      target.face(p(-.588,.588,y),p(.588,.588,y),p(.588,.588,0),p(-.588,.588,0),0x625e51);
    }
    if(raised){beds++;continue;}
    grates++;
    const hole=k===1?.26:.295;
    for(let i=0;i<18;i++){
      const a=-.59+i*1.18/18,b=a+.039;
      const cut=Math.sqrt(Math.max(0,hole*hole-(a+.02)**2));
      top(rail,a,-.59,b,-cut,.034,0x555755);top(rail,a,cut,b,.59,.034,0x555755);
    }
    for(const a of [-.41,.38])top(rail,-.59,a,.59,a+.028,.036,0x686867);
    for(let i=0;i<28;i++){
      const pt=(j:number,r:number)=>v(r*Math.cos(j*Math.PI/14),r*Math.sin(j*Math.PI/14),.038);
      rail.face(pt(i,hole),pt(i+1,hole),pt(i+1,hole+.046),pt(i,hole+.046),0x787775);
    }
  }
  rail.add(g,land.mats.iron,'grate');kerb.add(g,land.mats.bank,'tree-bed');
  return {grates,beds};
}

// Ignore clipped 200 m seams. The signed ring orientation supplies the water-facing normal
// for both outer shores and islands. Each short section has an apron and a wet toe.
export function shoreMesh(g:THREE.Group,land:SeoulLandscape,areas:[string,number[][]][],H:H){
  const m=new Sheet();let count=0;
  for(const [kind,rings] of areas){
    if(kind!=='water')continue;
    for(let k=0;k<rings.length;k++){
      const r=rings[k],n=r.length;
      let area=0;
      for(let j=0;j<n;j+=2)area+=r[j]*r[(j+3)%n]-r[(j+2)%n]*r[j+1];
      const dir=Math.sign(area)*(k?-1:1);
      for(let j=0;j<n;j+=2){
        const x=r[j],z=r[j+1],dx=r[(j+2)%n]-x,dz=r[(j+3)%n]-z;
        if((dx===0&&x%200===0)||(dz===0&&z%200===0))continue;
        const len=Math.hypot(dx,dz);if(len<.12)continue;
        const nx=-dir*dz/len,nz=dir*dx/len;
        const parts=Math.ceil(len/2.7);
        for(let i=0;i<parts;i++){
          const a=i/parts,b=(i+1)/parts,cx=x+dx*(a+b)*.5,cz=z+dz*(a+b)*.5;
          if(inCut(cx,cz))continue;
          const water=land.water(cx,cz);
          if(!Number.isFinite(water))continue;
          // Use a stable section along each bank, including neighbouring 200 m tiles.
          const broad=land.distance(cx+nx*14,cz+nz*14)>6;
          const steps=broad?5:3,run=broad?.43:.28;
          const section=(t:number)=>{
            const u=x+t*dx,v=z+t*dz,h=land.water(u,v);
            const level=Number.isFinite(h)?h:water;
            const y=Math.max(level+.34,pavementHeight(H,u,v)+.14,pavementHeight(H,u-nx*.56,v-nz*.56)+.12);
            const point=(s:number,q:number):V=>[u+nx*s,q,v+nz*s];
            const p=[point(-.56,Math.min(level-1,y-1)),point(-.56,y),point(.18,y)];
            const top=Math.min(y,level+.16+steps*.19);
            p.push(point(.18,top));
            for(let q=1;q<=steps;q++){
              const drop=(top-level-.10)/steps,offset=.18+run*q;
              p.push(point(offset,top-drop*(q-1)),point(offset,top-drop*q));
            }
            p.push(point(.18+run*steps,level-.85));
            return p;
          };
          const left=section(a),right=section(b);
          for(let h=0;h<left.length-1;h++){
            const color=h===left.length-2?0x605f53:h===2?0x9d9c90:h%2?0xd1cdbf:0xaaa799;
            m.face(left[h],right[h],right[h+1],left[h+1],color);
          }
          count++;
        }
      }
    }
  }
  m.add(g,land.mats.bank,'shore');
  return count;
}

export function cyclePaths(g:THREE.Group,land:SeoulLandscape,field:StreetField|undefined|null,H:H,
  roads:[string,number,number[],number,string|null][],trees:{x:number;z:number}[]){
  const mesh=new Sheet();
  let count=0;
  for(const [kind,w,pts,flags] of roads){
    if(kind!=='cycleway'||flags&1)continue;
    const radius=Math.max(1.18,Math.min(2.4,w*.5));
    let distance=0;
    for(let i=2;i<pts.length;i+=2){
      const x=pts[i-2],z=pts[i-1],dx=pts[i]-x,dz=pts[i+1]-z,len=Math.hypot(dx,dz);
      if(len<.02)continue;
      const nx=-dz/len,nz=dx/len,n=Math.ceil(len/.85);
      for(let j=0;j<n;j++){
        const t=(j+.5)/n,cx=x+dx*t,cz=z+dz*t;
        if(inCut(cx,cz)||land.distance(cx,cz)<-125||land.distance(cx,cz)>0)continue;
        const outer=radius+.14;
        if(field && [-outer,0,outer].some(r=>{
          const a=cx+r*nx,b=cz+r*nz;
          return sampleField(field,a,b)<.15||paved(field,a,b);
        }))continue;
        if(trees.some(t=>Math.hypot(t.x-cx,t.z-cz)<outer+1.1))continue;
        const point=(k:number,d:number,lift:number):V=>{
          const a=x+dx*k/n+nx*d,b=z+dz*k/n+nz*d;
          return [a,pavementHeight(H,a,b)+.143+lift,b];
        };
        const strip=(l:number,r:number,y:number,col:number)=>mesh.face(point(j,l,y),point(j+1,l,y),point(j+1,r,y),point(j,r,y),col);
        strip(-radius,radius,0,0xb45946);
        for(const s of [-1,1]){
          strip(s*(radius-.13),s*(radius-.065),.009,0xf0e9d7);
          strip(s*radius,s*(radius+.105),-.015,0x827665);
        }
        if((distance+j*len/n)%5<2.4)strip(-.038,.038,.011,0xe9c586);
        count++;
      }
      distance+=len;
    }
  }
  mesh.add(g,land.mats.cycle,'cycleway');return count;
}
