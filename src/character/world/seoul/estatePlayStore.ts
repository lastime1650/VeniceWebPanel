import type * as THREE from 'three';
import { gardenAnnexBlocked,gardenApproachBlocked } from './estateGardenAnnex';
import { courtBlock } from './estateCourtPlan';
import { PlayHardware,type PlayItem } from './estatePlayHardware';
import { PlaySurfaces,songjeong } from './estatePlaySurface';
import { songjeongCourt } from './estatePlaySongjeong';
type Height=(x:number,z:number)=>number;
type Blocked=(x:number,z:number,pad:number)=>unknown;
type Entry=[number[][],number[][],PlayItem[],number,number];
type Area={x:number;z:number;u:number;v:number;rings:number[][]};
const base='/seoul-estate-play/';
const key=(x:number,z:number)=>Math.floor(x/200)*65536+Math.floor(z/200);
const occupied=new Map<number,Area[]>(),batches=new Map<number,Entry[]>();
let errors=0,total=0;
let ready:Promise<void>|undefined;

function area(rings:number[][]):Area{
  let x=Infinity,z=Infinity,u=-Infinity,v=-Infinity;
  const r=rings[0];
  if(r.length<6||r.length%2)throw Error('Estate play area');
  for(let i=0;i<r.length;i+=2){
    x=Math.min(x,r[i]);z=Math.min(z,r[i+1]);
    u=Math.max(u,r[i]);v=Math.max(v,r[i+1]);
  }
  if(![x,z,u,v].every(Number.isFinite)||u-x>80||v-z>80)throw Error('Estate play extent');
  return {x,z,u,v,rings};
}
function hit(p:Area,x:number,z:number,pad:number){
  if(x<p.x-pad||x>p.u+pad||z<p.z-pad||z>p.v+pad)return false;
  let inside=false;
  for(const r of p.rings){
    for(let i=0,j=r.length-2;i<r.length;j=i,i+=2){
      const a=r[j],b=r[j+1],u=r[i],v=r[i+1],dx=u-a,dz=v-b;
      const den=dx*dx+dz*dz;
      if(!den)continue;
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/den));
      if((x-a-t*dx)**2+(z-b-t*dz)**2<=pad*pad)return true;
      if((b>z)!==(v>z)&&x<a+(z-b)*dx/dz)inside=!inside;
    }
  }
  return inside;
}
function insert<T>(map:Map<number,T[]>,k:number,item:T){
  const a=map.get(k);
  if(a)a.push(item);
  else map.set(k,[item]);
}

async function load(){
  const res=await fetch(base+'index.json');
  if(!res.ok)throw Error('Missing playground index');
  const ix=await res.json();
  if(ix.version!==1||!/^[a-f0-9]{12}$/.test(ix.key))throw Error('Estate play index');
  const file=await fetch(base+ix.key+'.bin');
  if(!file.ok)throw Error('Missing playground data');
  let bytes=await file.arrayBuffer();
  if(new Uint8Array(bytes)[0]===31){
    bytes=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const entries=JSON.parse(new TextDecoder().decode(bytes)) as Entry[];
  if(!Array.isArray(entries)||entries.length!==ix.count)throw Error('Estate play count');
  for(const entry of entries){
    const [floor,path,items]=entry;
    const main=area(floor);
    if(!items.length||!items.every(q=>q.length===6&&q.every(Number.isFinite)))throw Error('Estate play equipment');
    // One mesh owner. Neighbouring chunks still exclude stems on the same pad.
    insert(batches,key((main.x+main.u)*.5,(main.z+main.v)*.5),entry);
    for(const p of (path.length?[main,area(path)]:[main])){
      for(let i=Math.floor((p.x-2)/200);i<=Math.floor((p.u+2)/200);i++){
        for(let j=Math.floor((p.z-2)/200);j<=Math.floor((p.v+2)/200);j++){
          insert(occupied,i*65536+j,p);
        }
      }
    }
  }
  total=entries.length;
}
export function estatePlayReady():Promise<void>{
  return ready??=load().catch(()=>{occupied.clear();batches.clear();errors++;});
}
export function estatePlayStatus(){return {total,cells:batches.size,guards:occupied.size,errors};}
export function estatePlayBlocked(x:number,z:number,pad:number){
  if(x>=-3918.13-pad&&x<=-3880.21+pad&&z>=-5952.22-pad&&z<=-5935.84+pad)return true;
  const list=occupied.get(key(x,z));
  if(list)for(const p of list)if(hit(p,x,z,pad))return true;
  return false;
}
export function addEstatePlay(g:THREE.Group,x0:number,z0:number,H:Height,blocked:Blocked){
  const rows=batches.get(key(x0,z0));
  if(!rows)return;
  const gear=new PlayHardware(),floors=new PlaySurfaces();
  const count={sites:0,access:0,items:0,skipped:0,verified:0};
  const guarded=(x:number,z:number,pad:number)=>!!(gardenAnnexBlocked(x,z,pad)||
    gardenApproachBlocked(x,z,pad)||courtBlock(x,z,pad,true)||blocked(x,z,pad));
  for(const [floor,access,items,source,pad] of rows){
    // The later reverse view 135 shows open rubber where the 60-only
    // interpretation placed a swing and a spring rider. Keep the source
    // unchanged and apply the two-view correction only to C038 ...22106.
    const song=source===3&&items.some(a=>a[0]===9&&Math.abs(a[1]+3906.25)<.1);
    const active:PlayItem[]=song?items.filter(a=>a[0]===9||a[0]===5)
      .map((a):PlayItem=>a[0]===5?[11,-3895.19,-5957.61,-.027,1,a[5]]:a):items;
    const kept=active.filter(([,x,z,,,r])=>{
      if(guarded(x,z,.44))return false;
      for(let t=0;t<8;t++){
        const a=t*Math.PI/4;
        if(guarded(x+Math.cos(a)*r*.89,z+Math.sin(a)*r*.89,.19))return false;
      }
      return true;
    });
    count.skipped+=active.length-kept.length;
    if(!kept.length)continue;
    const seed=source===3?1:Math.abs(Math.round(floor[0][0]*17+floor[0][1]*61));
    if(song)songjeongCourt(g,H,guarded);
    else floors.floor(H,floor,pad,seed,kept);
    count.sites++;
    if(access.length){
      floors.floor(H,access,-1,seed,[]);
      count.access++;
    }
    for(const item of kept){
      gear.add(item,H,.89+(seed%17)/100);
      count.items++;
      if(item[0]===9||item[0]===10)count.verified++;
    }
    if(song)songjeong(g,H,guarded);
  }
  floors.put(g);
  gear.put(g);
  g.userData.estatePlay=count;
}
