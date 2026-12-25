import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import {pbrMaterial} from '../../render/realism';
import type {Opening} from './groundOpenings';
import {deckAsphalt,streetPaint} from './roads';

export type V=[number,number,number];
export type H=(x:number,z:number)=>number;
export type Exit={id:number;x:number;z:number;a:number;w:number;length:number;station:string;lines:number[];ref:string;roof:string;es:number[]};
export type Paint='stone'|'steel'|'pane'|'glass'|'lamp'|'flat'|'pave'|'wood'|'tarmac'|'lane';
export function materials(){
  const metal=(roughness:number,metalness:number)=>new THREE.MeshStandardMaterial({roughness,metalness});
  const glass=(opacity:number)=>new THREE.MeshStandardMaterial({transparent:true,opacity,depthWrite:false,roughness:.14,metalness:.23,envMapIntensity:1.28});
  const mats={
    stone:pbrMaterial('concrete',2.4,{normalScale:.38}),steel:metal(.32,.54),
    pane:glass(.38),glass:glass(.23),flat:metal(.72,.095),
    lamp:new THREE.MeshStandardMaterial({toneMapped:false,roughness:.24,color:0x595959,
      emissive:0xffffff,emissiveIntensity:.88}),
    pave:pbrMaterial('concrete',1.32,{normalScale:.19}),
    wood:metal(.77,.03),tarmac:deckAsphalt(),lane:streetPaint()
  };
  for(const m of Object.values(mats)){
    m.vertexColors=true;m.side=THREE.DoubleSide;
    m.userData.shared=true;
  }
  return mats;
}
export type Palette=ReturnType<typeof materials>;
type Buffer={pos:number[];col:number[];idx:number[]};
const colors=new Map<number,THREE.Color>();
const lightColors=new Map<string,number>();
let palette: THREE.DataTexture | undefined;
function lampUV(geo:THREE.BufferGeometry,buf:Buffer,m:THREE.MeshStandardMaterial){
  const tex=palette??=new THREE.DataTexture(new Uint8Array(256*4),256,1);
  const uv=new Float32Array(buf.pos.length/3*2);
  for(let i=0;i<buf.col.length;i+=12){
    const key=buf.col.slice(i,i+3).join();
    let idx=lightColors.get(key);
    if(idx===undefined){
      idx=lightColors.size;
      if(idx>=256)throw new Error('Infrastructure light palette overflow');
      lightColors.set(key,idx);
      const bytes=tex.image.data;
      for(let c=0;c<3;c++)bytes[idx*4+c]=Math.round(buf.col[i+c]*255);
      bytes[idx*4+3]=255;
      tex.needsUpdate=true;
    }
    for(let k=0;k<4;k++){const u=2*(i/3+k);uv[u]=(idx+.5)/256;uv[u+1]=.5}
  }
  geo.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  m.emissiveMap=tex;
}
export class Kit {
  private data=new Map<Paint,Buffer>();
  constructor(private g:THREE.Group, private mats:Palette, private key:string){}
  face(m:Paint,c:number,a:V,b:V,d:V,e:V){
    let buf=this.data.get(m);
    if(!buf){buf={pos:[],col:[],idx:[]};this.data.set(m,buf);}
    let color=colors.get(c);
    if(!color){color=new THREE.Color(c);colors.set(c,color);}
    const k=buf.pos.length/3;
    buf.pos.push(...a,...b,...d,...e);
    for(let i=0;i<4;i++)buf.col.push(color.r,color.g,color.b);
    buf.idx.push(k,k+1,k+2,k,k+2,k+3);
  }
  finish(){
    for(const [m,buf] of this.data){
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(buf.pos,3));
      geo.setAttribute('color',new THREE.Float32BufferAttribute(buf.col,3));
      geo.setIndex(buf.idx);geo.computeVertexNormals();geo.computeBoundingSphere();
      // The lamp's original vertex colours also drive self-emission. A small palette
      // avoids tinting a whole group of differently coloured LEDs with one colour.
      if(m==='lamp')lampUV(geo,buf,this.mats.lamp);
      if(m!=='tarmac'&&m!=='lane')trafficPart(geo,this.mats[m],m);
      const mesh=new THREE.Mesh(geo,this.mats[m]);
      mesh.name='infra-'+this.key+'-'+m;
      mesh.castShadow=m==='flat'||m==='stone'||m==='steel';
      mesh.receiveShadow=!this.mats[m].transparent&&m!=='lamp';
      this.g.add(mesh);
    }
    this.data.clear();
  }
  panel(c:HTMLCanvasElement,a:V,b:V,d:V,e:V,kind:string){
    const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
    const mat=new THREE.MeshStandardMaterial({map:tex,roughness:.46,emissiveMap:tex,emissive:0xffffff,
      emissiveIntensity:.32,toneMapped:false,side:THREE.FrontSide});
    const extra=this.g.userData.extra??={mats:[],tex:[]};extra.tex.push(tex);extra.mats.push(mat);
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute([...a,...b,...d,...e],3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));
    geo.setIndex([0,1,2,0,2,3]);geo.computeVertexNormals();
    trafficPart(geo,mat,'print');
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name='infra-'+kind;this.g.add(mesh);
  }
}
// s follows the descent, u points right when looking towards the stairs, h is vertical.
export class Frame {
  private dx:number;
  private dz:number;
  constructor(readonly kit:Kit,private x:number,private y:number,private z:number,readonly angle:number){
    this.dx=Math.cos(angle);this.dz=Math.sin(angle);
  }
  p(s:number,u:number,h:number):V{
    return [this.x+this.dx*s-this.dz*u,this.y+h,this.z+this.dz*s+this.dx*u];
  }
  rect(s:number,length:number,width:number):Opening{
    const [x,,z]=this.p(s,0,0);return {x,z,a:this.angle,length,width};
  }
  box(m:Paint,c:number,s:number,u:number,h:number,l:number,w:number,height:number,rise=0){
    if(l<=0||w<=0||height<=0)return;
    const a=s-l/2,b=s+l/2,r=u+w/2,t=u-w/2,y=h-rise/2,z=h+rise/2;
    const q=this.p(a,t,y),d=this.p(a,r,y),e=this.p(b,r,z),f=this.p(b,t,z);
    const A=this.p(a,t,y+height),B=this.p(a,r,y+height),C=this.p(b,r,z+height),D=this.p(b,t,z+height);
    this.kit.face(m,c,q,d,B,A);this.kit.face(m,c,e,f,D,C);
    this.kit.face(m,c,B,C,D,A);this.kit.face(m,c,d,q,f,e);
    this.kit.face(m,c,q,A,D,f);this.kit.face(m,c,d,e,C,B);
  }
  // Face normal -s. Offset from the backing keeps the lettering legible from the edge.
  label(canvas:HTMLCanvasElement,s:number,u:number,h:number,w:number,height:number,key:string){
    this.kit.panel(canvas,this.p(s,u-w/2,h),this.p(s,u+w/2,h),this.p(s,u+w/2,h+height),this.p(s,u-w/2,h+height),key);
  }
}
export function canvas(w:number,h:number,bg:string){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d')!;
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  ctx.textAlign='center';ctx.textBaseline='middle';
  return ctx;
}
export function text(c:CanvasRenderingContext2D,t:string,x:number,y:number,size:number,width:number,color='#ffffff'){
  c.font='700 '+size+'px "Malgun Gothic",Arial,sans-serif';c.fillStyle=color;
  c.fillText(t,x,y,width);
}
