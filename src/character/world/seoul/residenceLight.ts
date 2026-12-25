import * as THREE from 'three';
import { rapidInfoOf } from './rapidBuildings';

// An orthographic visibility field, not an environmental photograph. Each
// texel records a real roof or canopy height, local ground, wall bearing and
// number of floors. The reflecting facade and its surroundings share metres.
const N=352, BORDER=76;
type Sample=(x:number,z:number)=>number;
type Block={pts:number[];bb:number[];kind:string;h?:number};
type Chunk={
  key:string;
  buildings:Block[];
  trees:{x:number;z:number}[];
  crowns?:{x:number;z:number;h:number;r:number}[];
  garden?:{plants:{x:number;z:number;h:number;d:number}[]};
};
const finite=(v:number)=>Number.isFinite(v);
const byte=(value:number)=>Math.max(0,Math.min(255,Math.round(value)));
export class ResidenceSky {
  private readonly mask=new Uint8Array(4*N*N);
  private readonly seen=new Set<string>();
  readonly texture:THREE.DataTexture;
  readonly extent:THREE.Vector4;
  constructor(x:number,z:number,datum:number) {
    this.extent=new THREE.Vector4(x-BORDER,Math.round(datum),z-BORDER,1/N);
    this.texture=new THREE.DataTexture(this.mask,N,N,THREE.RGBAFormat,THREE.UnsignedByteType);
    this.texture.name='residential-sky-view';
    this.texture.magFilter=THREE.NearestFilter;
    this.texture.minFilter=THREE.NearestFilter;
    this.texture.generateMipmaps=false;
    this.texture.needsUpdate=true;
  }
  private roof(poly:Block,H:Sample){
    const {x:X,y:Y,z:Z}=this.extent;
    const [x,z,u,v]=poly.bb;
    if(x>=X+N||z>=Z+N||u<X||v<Z||!poly.h||poly.h<2.15)return;
    const outer=poly.pts;
    const h=H((x+u)*.5,(z+v)*.5);
    if(!finite(h)||!finite(poly.h))return;
    const info=rapidInfoOf(outer),holes=info?.holes;
    let angle=0,best=0;
    for(let j=0,k=outer.length-2;j<outer.length;k=j,j+=2){
      const dx=outer[j]-outer[k],dz=outer[j+1]-outer[k+1],length=dx*dx+dz*dz;
      if(length>best){best=length;angle=Math.atan2(dz,dx);}
    }
    const apt=poly.kind==='apartments'||poly.kind==='residential'&&poly.h>18;
    const office=poly.kind==='office'||poly.kind==='commercial';
    const code=(apt?1:office?2:3)*64+((Math.round(angle*64/Math.PI)%64+64)%64);
    const base=byte(h-Y+128),height=byte(poly.h),floors=Math.max(1,byte(info?.fl||poly.h/(apt?2.94:office?3.82:3.19)));
    const paths=holes?[outer,...holes]:[outer];
    const mask=this.mask,intersections:number[]=[];
    const j0=Math.max(0,Math.ceil(z-Z-.5)),j1=Math.min(N,Math.ceil(v-Z-.5));
    for(let j=j0;j<j1;j++){
      const row=Z+j+.5;
      intersections.length=0;
      for(const p of paths)for(let a=0,b=p.length-2;a<p.length;b=a,a+=2){
        const lo=p[b+1],hi=p[a+1];
        if((lo<=row)===(hi<=row))continue;
        const t=(row-lo)/(hi-lo);
        intersections.push(p[b]+(p[a]-p[b])*t-X-.5);
      }
      if(intersections.length>2)intersections.sort((a,b)=>a-b);
      else if(intersections[0]>intersections[1])intersections.reverse();
      for(let a=0;a+1<intersections.length;a+=2){
        const left=Math.max(0,Math.ceil(intersections[a])),right=Math.min(N,Math.ceil(intersections[a+1]));
        for(let k=(left+j*N)*4,end=(right+j*N)*4;k<end;k+=4){
          // In an overlap a wall always takes precedence over leaves. A fixed
          // tie break keeps the raster independent of chunk delivery order.
          if(mask[k+2]>=64 && (mask[k]+mask[k+1]>base+height ||
             (mask[k]+mask[k+1]===base+height && (mask[k]>height ||
              (mask[k]===height && (mask[k+2]>code || mask[k+2]===code && mask[k+3]>=floors))))))continue;
          mask[k]=height;mask[k+1]=base;mask[k+2]=code;mask[k+3]=floors;
        }
      }
    }
  }
  private leaves(x:number,z:number,r:number,h:number,H:Sample){
    const {x:X,y:Y,z:Z}=this.extent;
    if(x+r<X||z+r<Z||x-r>=X+N||z-r>=Z+N||h<2.6||r<.6||!finite(x+z+r+h))return;
    const y=H(x,z);
    if(!finite(y))return;
    const base=byte(y-Y+128+Math.max(1.7,h-r*1.7)),mask=this.mask;
    const a=Math.max(0,Math.floor(z-Z-r)),b=Math.min(N,Math.ceil(z-Z+r));
    const left=Math.max(0,Math.floor(x-X-r)),right=Math.min(N,Math.ceil(x-X+r));
    for(let j=a;j<b;j++)for(let i=left;i<right;i++){
      const k=(i+j*N)*4;
      if(mask[k+2]>=64)continue;
      const s=1-((i+.5+X-x)**2+(j+.5+Z-z)**2)/(r*r);
      if(s<=0)continue;
      const ht=byte(y-Y+128-base+h-.84*r*(1-Math.sqrt(s)));
      if(!ht||mask[k] && (mask[k]+mask[k+1]>base+ht || mask[k]+mask[k+1]===base+ht&&mask[k]>=ht))continue;
      mask[k]=ht;mask[k+1]=base;mask[k+2]=32;mask[k+3]=1;
    }
  }
  ingest(block:Chunk,H:Sample) {
    if(this.seen.has(block.key))return;
    this.seen.add(block.key);
    for(const wall of block.buildings)this.roof(wall,H);
    for(const tr of block.crowns??[])this.leaves(tr.x,tr.z,Math.min(5.35,tr.r),tr.h,H);
    for(const tr of block.trees)this.leaves(tr.x,tr.z,2.1,8.2,H);
    for(const tr of block.garden?.plants??[])if(tr.h>3.2)this.leaves(tr.x,tr.z,Math.min(4.35,tr.d*.46),tr.h,H);
    this.texture.needsUpdate=true;
  }
  dispose(){this.texture.dispose();}
}
