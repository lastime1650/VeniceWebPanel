/** Surveyed apartment perimeter segments, split only on hard exclusions and
 * the 200 m grid. Original endpoints stay open at gates and gaps in the data. */
import type * as THREE from 'three';
import { courtBlock } from './estateCourtPlan';
import { gardenAnnexBlocked,gardenApproachBlocked } from './estateGardenAnnex';
import { BoundaryProfiles } from './estateBoundaryProfiles';
import { gocheokWall } from './estateBoundaryGocheok';
import { verifiedEdges,originalEdges } from './estateBoundaryObserved';
import { vergeEdges,vergeOld } from './estateBoundaryVergeData';
type Height=(x:number,z:number)=>number;
type Blocked=(x:number,z:number,pad:number,surveyedWall?:boolean)=>unknown;
type Cell={start:number;count:number};
const radius=[.15,.22,.21,.16,.18,.20,.20,.24,.43,.18,.15,.21,.17,.22,.22,
  .18,.16,.20,.22,.20,.18,.19,.21,.22,.16,.22,.22,.17,.17];
// F004 #1436223 is continuous. Two estimated hedge crowns in the original
// snapshot clipped these sections. Supplant the hedge in estateGardenMargins.
const daechi=[[-491552,72947,-491454,72842,7,60,45],[-490644,71977,-490523,71847,7,60,45]];
const base='/seoul-estate-boundary/';
let ready:Promise<void>|undefined;
let layer:ReturnType<typeof decodeBoundary>|undefined;
let errors=0;
const key=(i:number,j:number)=>i*65536+j;

export function decodeBoundary(buffer:ArrayBuffer){
  const d=new DataView(buffer);
  if(d.byteLength<12||d.getUint32(0)!==0x53424431)throw Error('SBD1 header');
  const n=d.getUint32(4,true),segments=d.getUint32(8,true);
  if(12+6*n+12*segments!==d.byteLength)throw Error('SBD1 length');
  const cells=new Map<number,Cell>();
  let pos=12;
  for(let k=0;k<n;k++){
    const id=key(d.getInt16(pos,true),d.getInt16(pos+2,true));
    const count=d.getUint16(pos+4,true);
    pos+=6;
    if(count===0||cells.has(id))throw Error('SBD1 cell');
    cells.set(id,{start:pos,count});
    for(let j=0;j<count;j++,pos+=12){
      if(d.getUint8(pos+8)>=radius.length||d.getUint8(pos+9)===0)throw Error('SBD1 style');
      for(let v=0;v<8;v+=2)if(d.getUint16(pos+v,true)>20000)throw Error('SBD1 position');
    }
  }
  if(pos!==d.byteLength)throw Error('SBD1 layout');
  return {d,cells,segments};
}

async function load(){
  const res=await fetch(base+'index.json');
  if(!res.ok)throw Error('SBD1 missing manifest');
  const ix=await res.json();
  if(ix.version!==1||!/^[a-f0-9]{12}$/.test(ix.key))throw Error('SBD1 manifest');
  const file=await fetch(base+ix.key+'.bin');
  if(!file.ok)throw Error('SBD1 missing data');
  let bytes=await file.arrayBuffer();
  if(new Uint8Array(bytes)[0]===31){
    bytes=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const result=decodeBoundary(bytes);
  if(result.segments!==ix.segments||result.cells.size!==ix.cells)throw Error('SBD1 count');
  layer=result;
}
export function estateBoundaryReady():Promise<void>{
  return ready??=load().catch(()=>{errors++;});
}
export function estateBoundaryStatus(){
  return {loaded:!!layer,cells:layer?.cells.size??0,segments:layer?.segments??0,errors};
}

export function addEstateBoundary(g:THREE.Group,x0:number,z0:number,H:Height,blocked:Blocked){
  if(!layer)return;
  const cell=layer.cells.get(key(x0/200,z0/200));
  const id=x0+','+z0;
  const extra=id==='-22200,0'?gocheokWall:x0===-5000&&z0===600?daechi:(verifiedEdges[id]??vergeEdges[id]);
  if(!cell&&!extra)return;
  const n=cell?.count??0,skip=originalEdges[id]??vergeOld[id];
  const d=layer.d,profiles=new BoundaryProfiles();
  const counts={sections:0,bays:0,blocked:0,metres:0,measured:0};
  // Snapshot the pre-existing SBD1 rows before counting the surveyed stretch.
  let original:typeof counts|undefined;
  for(let row=0;row<n+(extra?.length??0);row++){
    if(row===n&&extra===gocheokWall)original={...counts};
    const pos=(cell?.start??0)+12*row,q=row>=n?extra[row-n]:undefined;
    const x=q?q[0]/100:x0+d.getUint16(pos,true)*.01,z=q?q[1]/100:z0+d.getUint16(pos+2,true)*.01;
    const u=q?q[2]/100:x0+d.getUint16(pos+4,true)*.01,v=q?q[3]/100:z0+d.getUint16(pos+6,true)*.01;
    if(!q&&skip?.includes([x,z,u,v].map(t=>Math.round(t*100)).join(',')))continue;
    const form=q?q[4]:d.getUint8(pos+8),height=(q?q[5]:d.getUint8(pos+9))*.05;
    const check=q?q[6]:d.getUint8(pos+10),seed=q?q[6]*29+row:d.getUint8(pos+11),w=radius[form];
    const dx=u-x,dz=v-z,len=Math.hypot(dx,dz);
    if(len<.03)continue;
    const count=Math.max(1,Math.round(len/(form===1||form===2?2.65:2.44)));
    const invalid=(s:number)=>{
      const px=x+dx*s,pz=z+dz*s;
      return !!(courtBlock(px,pz,w+.09,true)||gardenAnnexBlocked(px,pz,w+.09,0)||
        gardenApproachBlocked(px,pz,w+.09)||blocked(px,pz,w,!!q&&extra===gocheokWall));
    };
    counts.sections++;
    let prev=invalid(0);
    for(let j=0;j<count;j++){
      const a=j/count,b=(j+1)/count;
      const last=invalid(b),mid=(a+b)*.5;
      // Precise plan checks are baked. Sample runtime corrections, exits and
      // temporary visibility reserves along each bay as well as at both posts.
      const hit=prev||last||invalid(mid)||invalid((mid+a)*.5)||invalid((mid+b)*.5);
      prev=last;
      if(hit){counts.blocked++;continue;}
      const X=x+dx*a,Z=z+dz*a,U=x+dx*b,V=z+dz*b;
      profiles.fill({x:X,z:Z,u:U,v:V,h:height,w,form,seed},H);
      counts.bays++;
      counts.metres+=len/count;
      if(check)counts.measured+=len/count;
    }
  }
  if(counts.bays)profiles.put(g);
  if(original)g.userData.gocheokBoundary={
    sections:counts.sections-original.sections,bays:counts.bays-original.bays,
    blocked:counts.blocked-original.blocked,metres:counts.metres-original.metres,
  };
  g.userData.estateBoundary=counts;
}
