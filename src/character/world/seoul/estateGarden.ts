/**
 * 단지 조경. 단지·길·초지 경계와 새로 추정한 식재를 별도 계층으로 유지한다.
 * 원점, 200m 청크, 차·보도 단면은 공통 지형 자료와 같다.
 */
import * as THREE from 'three';
import { pbrMaterial } from '../../render/realism';
import { treeField, treeAoHook, formAsset, type FieldTree } from './treeModels';
import { addUnderstory, type Understory } from './estateGardenPlants';
import { gardenMaterials, Patch, Rods, tripod, type V } from './estateGardenKit';
import { jinHwangdoWall } from './estateGardenWall';
import { mapleBedLift, mapleCourt, mapleFoliage } from './estateGardenMaple';
import { gardenAnnexBlocked, gardenApproachBlocked, gardenHardscapeIn } from './estateGardenAnnex';
import { gardenBridgeWalk } from './estateGardenBridgeWalk';
import { gardenBeds,gardenBedsIn } from './estateGardenBeds';
import { courtBeds } from './estateCourtBeds';
import { marginIn, marginOriginal, marginPlanting } from './estateGardenMargins';
import { replacedShrubs } from './estateBoundaryObserved';
import { vergeShrubs } from './estateBoundaryVergeData';
import { gardenVerge,gardenVergeIn,gardenVergeWalk } from './estateGardenVerge';
import { streetReplace } from './estateGardenVergeData';
import { iparkFile } from './estateGardenIparkData';
import { gardenTreeDetail } from './groveTrees';
import { shadePatch } from './groveGrowth';
import { groveSurvey } from './groveSurvey';
export { updateEstateGarden } from './estateGardenPlants';

type Plant = { x:number; z:number; h:number; d:number; form:number; source:number };
export type GardenChunk = {
  x0:number; z0:number;
  edits:number[]; // 81 × 81 vertex number, [green, hardscape, coverage, shade] packed in one word
  plants:Plant[]; walks:number[]; terminals:number[];
};
const base='/seoul-estate-garden/';
const hedgeKey=(x:number,z:number)=>Math.round(x*10)*1000000+Math.round(z*10);
const wallContacts=new Set([...replacedShrubs,...vergeShrubs,...streetReplace].map(([x,z])=>hedgeKey(x,z)));
type Index = {key:string; tiles:Set<string>};
let index: Promise<Index> | undefined;
let loaded=0, errors=0;
const cache=new Map<string,Promise<GardenChunk[]>>();
export function estateGardenStatus(){ return {loaded,errors,cached:cache.size}; }
async function manifest(){
  const r=await fetch(base+'index.json');
  if(!r.ok)throw Error('SCG1 index '+r.status);
  const m=await r.json();
  if(m.version!==1 || m.tile!==1000 || !Array.isArray(m.tiles) || !/^[a-f0-9]{12}$/.test(m.key)) throw Error('SCG1 index');
  return {key:m.key as string,tiles:new Set<string>(m.tiles)};
}

/** Decimetres in each km file. Edge edits belong to both neighbours, plants to one chunk. */
export function decodeEstateGarden(data:ArrayBuffer,i:number,j:number):GardenChunk[]{
  const v=new DataView(data);
  if(v.byteLength<32 || v.getUint32(0)!==0x53434731 || v.getInt32(4,true)!==i || v.getInt32(8,true)!==j ||
    v.getUint32(24,true)!==250)throw Error('SCG1 header');
  const edits=v.getUint32(12,true), plants=v.getUint32(16,true), triangles=v.getUint32(20,true);
  const ends=v.getUint32(28,true);
  if(32+8*(edits+plants)+12*triangles+10*ends!==v.byteLength)throw Error('SCG1 length');
  const cells:GardenChunk[]=Array.from({length:25},(_,k)=>({
    x0:i*1000+200*(k%5),z0:j*1000+200*Math.floor(k/5),edits:[],plants:[],walks:[],terminals:[]
  }));
  let pos=32;
  for(let n=0;n<edits;n++,pos+=8){
    const vertex=v.getUint32(pos,true), rgba=v.getInt32(pos+4,true);
    const x=vertex%401,z=Math.floor(vertex/401);
    if(z>400)throw Error('SCG1 vertex');
    for(let b=Math.max(0,Math.floor((z-1)/80)); b<5 && b*80<=z; b++)
      for(let a=Math.max(0,Math.floor((x-1)/80)); a<5 && a*80<=x; a++)
        cells[b*5+a].edits.push(x-80*a+81*(z-80*b),rgba);
  }
  const u=(p:number)=>v.getUint16(p,true);
  for(let n=0;n<plants;n++,pos+=8){
    const dx=u(pos),dz=u(pos+2);
    const h=v.getUint8(pos+4)/10,d=v.getUint8(pos+5)/10,form=v.getUint8(pos+6),source=v.getUint8(pos+7);
    if(dx>=10000||dz>=10000||form>7||source<1||source>4||h<.2||d<.7)throw Error('SCG1 plant');
    cells[Math.floor(dx/2000)+5*Math.floor(dz/2000)].plants.push({x:1000*i+dx/10,z:1000*j+dz/10,h,d,form,source});
  }
  for(let n=0;n<triangles;n++,pos+=12){
    const x=Math.floor((u(pos)+u(pos+4)+u(pos+8))/6000),z=Math.floor((u(pos+2)+u(pos+6)+u(pos+10))/6000);
    if(x>=5||z>=5)throw Error('SCG1 path');
    for(let k=pos;k<pos+12;k+=4){
      if(u(k)>10000||u(k+2)>10000)throw Error('SCG1 coordinate');
      cells[z*5+x].walks.push(1000*i+u(k)/10,1000*j+u(k+2)/10);
    }
  }
  for(let n=0;n<ends;n++,pos+=10){
    const owner=u(pos);
    if(owner>=25)throw Error('SCG1 end');
    for(let k=pos+2;k<pos+10;k+=4){
      if(u(k)>10000||u(k+2)>10000)throw Error('SCG1 end coordinate');
      cells[owner].terminals.push(1000*i+u(k)/10,1000*j+u(k+2)/10);
    }
  }
  return cells;
}
async function readTile(i:number,j:number,url:string){
  const r=await fetch(url);
  if(!r.ok)throw Error('SCG1 tile '+r.status);
  let bytes=await r.arrayBuffer();
  if(new Uint8Array(bytes)[0]===31){
    const raw=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes=await new Response(raw).arrayBuffer();
  }
  const chunks=decodeEstateGarden(bytes,i,j);
  loaded++;
  return chunks;
}
async function readEstate(i:number,j:number,url:string){
  if(i!==-5||j!==-11)return readTile(i,j,url);
  // The new r15073106 parcel and the base snapshot have disjoint vertex
  // and plant ownership. Only this 1 km tile needs the extra SCG1 payload.
  const [chunks,addition]=await Promise.all([readTile(i,j,url),
    readTile(i,j,base+iparkFile).catch(e=>{
      if(++errors<=3)console.warn('estate supplement',e);
      return undefined;
    })]);
  if(addition)for(let k=0;k<chunks.length;k++){
    const a=addition[k],c=chunks[k];
    c.edits=c.edits.concat(a.edits);
    c.plants=c.plants.concat(a.plants);
    c.walks=c.walks.concat(a.walks);
    c.terminals=c.terminals.concat(a.terminals);
  }
  return chunks;
}
export async function estateGardenIn(ci:number,cj:number):Promise<GardenChunk|undefined>{
  const i=Math.floor(ci/5),j=Math.floor(cj/5),id=i+'_'+j;
  try{
    const m=await (index??=manifest().catch(e=>{index=undefined;throw e;}));
    if(!m.tiles.has(id))return;
    let tile=cache.get(id);
    if(tile)cache.delete(id);
    else tile=readEstate(i,j,base+m.key+'/'+id+'.bin');
    cache.set(id,tile);
    if(cache.size>12)cache.delete(cache.keys().next().value!);
    const c=(await tile)[ci-5*i+5*(cj-5*j)];
    if(c.edits.length||c.plants.length||c.walks.length||gardenBedsIn(c.x0,c.z0)||marginIn(c.x0,c.z0)||
      gardenVergeIn(c.x0,c.z0))return c;
  }catch(e){
    cache.delete(id);
    if(++errors<=3)console.warn('estate garden',id,e);
  }
}

/** Apply to CityBlocks.vertices()'s private copy only. Keep measured forest and canopy shade. */
export function applyEstateSurface(surface:Uint8Array,garden:GardenChunk){
  if(surface.length!==81*81*4)return;
  const e=garden.edits;
  const annex=gardenHardscapeIn(garden.x0,garden.z0);
  for(let i=0;i<e.length;i+=2){
    const p=e[i]*4, packed=e[i+1], a=((packed>>>16)&255)/255;
    const green=packed&255, pavement=(packed>>>8)&255;
    surface[p]=Math.round(surface[p]*(1-a)+green*a);
    surface[p+1]=Math.round(surface[p+1]*(1-a*pavement/240));
    surface[p+2]=Math.round(surface[p+2]*(1-a)+pavement*a);
    const shade=packed>>>24;
    let local=shade;
    if(green>138&&pavement<59){
      const x=garden.x0+(e[i]%81)*2.5,z=garden.z0+Math.floor(e[i]/81)*2.5;
      // Modulate only recorded turf. Shade is a world-space field shared
      // by neighbouring vertices. Leave green/paved boundaries unchanged.
      const patch=shadePatch(x,z);
      local=Math.min(174,Math.round(shade*(1.238+.126*patch)+a*(13+10.6*patch)));
    }
    surface[p+3]=Math.max(surface[p+3],shade,local);
    if(!annex)continue;
    const x=garden.x0+(e[i]%81)*2.5,z=garden.z0+Math.floor(e[i]/81)*2.5;
    if(gardenAnnexBlocked(x,z,.36,0)||gardenApproachBlocked(x,z,.36)){
      surface[p]=surface[p+1]=0;
      surface[p+2]=Math.max(surface[p+2],96);
    }
  }
}
type Height=(x:number,z:number)=>number;
// Use the same diagonal as the displayed ground triangles even on steep sites.
function contact(g:THREE.Group,H:Height):Height{
  const mesh=g.children.find(o=>o.name==='land-earth') as THREE.Mesh|undefined;
  const v=mesh?.geometry.getAttribute('position');
  if(v?.count!==81*81)return H;
  const x0=v.getX(0),z0=v.getZ(0);
  return (x,z)=>{
    const a=(x-x0)/2.5,b=(z-z0)/2.5;
    if(a<0||b<0||a>=80||b>=80)return H(x,z);
    const i=Math.floor(a),j=Math.floor(b),u=a-i,w=b-j,k=j*81+i;
    const A=v.getY(k),B=v.getY(k+1),C=v.getY(k+81),D=v.getY(k+82);
    return u+w<=1?A+(B-A)*u+(C-A)*w:D+(C-D)*(1-u)+(B-D)*(1-w);
  };
}
let pathMat:THREE.Material|undefined;
function paths(g:THREE.Group,walks:number[],ends:number[],H:Height){
  if(!walks.length)return;
  const pos:number[]=[],edges=new Map<string,[V,V]>();
  for(let i=0;i<walks.length;i+=2){
    const x=walks[i],z=walks[i+1];
    pos.push(x,H(x,z)+.26,z);
  }
  // Keep a closed vertical edge between the actual paving and the lawn.
  // The paired edge vanishes on internal triangles and on 200m clip lines.
  for(let i=0;i<pos.length;i+=9){
    for(let j=0;j<3;j++){
      const a=i+3*j,b=i+3*((j+1)%3);
      const x=pos[a],z=pos[a+2],u=pos[b],v=pos[b+2];
      if((x===u&&x%200===0)||(z===v&&z%200===0))continue;
      const one=x+','+z,two=u+','+v,key=one<two?one+'/'+two:two+'/'+one;
      if(!edges.delete(key))edges.set(key,[[x,pos[a+1],z],[u,pos[b+1],v]]);
    }
  }
  const side=new Patch();
  for(const [a,b] of edges.values())side.quad(a,b,[b[0],b[1]-.42,b[2]],[a[0],a[1]-.42,a[2]]);
  for(let i=0;i<ends.length;i+=4){
    const x=ends[i],z=ends[i+1],u=ends[i+2],v=ends[i+3];
    const y=H(x,z),w=H(u,v);
    side.quad([x,y+.26,z],[u,w+.26,v],[u,w-.16,v],[x,y-.16,z]);
  }
  side.put(g,'estate-walk-border',gardenMaterials().kerb);
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geom.computeVertexNormals();
  const mesh=new THREE.Mesh(geom,pathMat??=pbrMaterial('squarePavers',2.4,{normalScale:.52}));
  mesh.receiveShadow=true;
  mesh.name='estate-walk-osm-OA21208';
  g.add(mesh);
}
const shapes=['zelkova','pine','ginkgo','metasequoia','chestnut'];
let pineLeaves:THREE.MeshStandardMaterial|undefined;
// The pine atlas has a measured sRGB mean of (64,64,42) under its mask.
// Preserve its fine needles and reach a low green reflectance under overcast
// lighting without changing the shared material used by street or forest trees.
function adjustPine(group:THREE.Group){
  group.addEventListener('childadded',event=>{
    const part=event.child;
    if(!(part instanceof THREE.InstancedMesh)||!part.name.endsWith(':leaves'))return;
    const shared=part.material;
    if(!(shared instanceof THREE.MeshStandardMaterial))return;
    if(!pineLeaves){
      pineLeaves=shared.clone();
      pineLeaves.userData={...shared.userData};
      pineLeaves.alphaTest=.27;
      pineLeaves.alphaToCoverage=true;
      pineLeaves.color.setRGB(.88,1.56,.96);
      pineLeaves.customProgramCacheKey=()=> 'estatePineAO';
      treeAoHook(pineLeaves,'attr');
    }
    part.material=pineLeaves;
  });
}
export function estateGardenField(g:THREE.Group,garden:GardenChunk,H:Height,
  blocked:(x:number,z:number,r:number)=>boolean,
  edgeBlocked?:(x:number,z:number,r:number)=>boolean):number{
  const y=contact(g,H);
  const walks=gardenVergeWalk(garden.x0,garden.z0,gardenBridgeWalk(garden.x0,garden.z0,garden.walks));
  paths(g,walks,garden.terminals,H);
  const list:Record<string,FieldTree[]>={},beds:Understory[]=[];
  const posts=new Rods(),ties=new Rods();
  if(garden.x0===2400&&garden.z0===-2600)jinHwangdoWall(g,y,beds);
  const counts={trees:0,shrubs:0,rejected:0,walkTriangles:walks.length/6,edits:garden.edits.length/2,source:[0,0,0,0,0]};
  if(garden.x0===-9200&&garden.z0===-1000){
    // 20/139 plant positions are measured against the surveyed bend and
    // garage, like the other edge beds. The background forest exclusion
    // includes the entire narrow strip next to the driveway.
    counts.trees+=mapleCourt(g,H,y,beds,posts,ties,list,edgeBlocked??blocked);
  }
  if(edgeBlocked&&gardenBedsIn(garden.x0,garden.z0)){
    counts.trees+=gardenBeds(g,garden.x0,garden.z0,H,beds,list,posts,ties,edgeBlocked);
  }
  const margin=marginIn(garden.x0,garden.z0);
  if(edgeBlocked&&margin)counts.trees+=marginPlanting(g,garden.x0,garden.z0,H,beds,list,edgeBlocked);
  if(edgeBlocked&&gardenVergeIn(garden.x0,garden.z0)){
    counts.trees+=gardenVerge(g,garden.x0,garden.z0,y,beds,list,posts,ties,edgeBlocked);
  }
  if(edgeBlocked)counts.trees+=courtBeds(g,garden.x0,garden.z0,H,beds,list,posts,ties,edgeBlocked);
  const survey=edgeBlocked?groveSurvey(g,garden.x0,garden.z0,garden.plants,y,beds,blocked,edgeBlocked):undefined;
  counts.shrubs=beds.length;
  for(const raw of garden.plants){
    const t=survey&&survey.row===raw?survey.replacement:raw;
    const {x,z,h,d,form}=t;
    const r=d*.5;
    if(form>=5&&wallContacts.has(hedgeKey(x,z))){counts.rejected++;continue;}
    if(edgeBlocked&&margin&&marginOriginal(x,z)){counts.rejected++;continue;}
    if(gardenAnnexBlocked(x,z,r+.14,h)||gardenApproachBlocked(x,z,r+.14)||blocked(x,z,r)){counts.rejected++;continue;}
    counts.source[t.source]++;
    const ry=Math.atan2(Math.sin(x*19.23+z*3.83),Math.cos(z*17.44-x*11.59));
    if(form>=5){
      const lift=mapleBedLift(x,z);
      beds.push({x,z,y:lift?H(x,z)+lift:y(x,z),h,d,ry,form,source:lift?undefined:t.source});
      counts.shrubs++;
    }else{
      const key=formAsset(shapes[form],x,z);
      (list[key]??=[]).push({x,y:y(x,z)-.14,z,h:h+.14,cw:d,ry});
      if(t.source===4&&h<7.3&&d<4.55)tripod(posts,ties,y,x,z,h,d,ry);
      counts.trees++;
    }
  }
  for(const [key,group] of Object.entries(list)){
    const tiers=key==='pine'?[{lod:0,r:30,max:6},{lod:1,r:46,max:8}]:[{lod:1,r:38,max:8}];
    const sapling=key.startsWith('maple:');
    const field=treeField(sapling?key.slice(6):key,group,{tiers,shadow:false});
    if(sapling)mapleFoliage(field);
    if(key==='pine')adjustPine(field);
    if(!sapling)gardenTreeDetail(field,key);
    field.name='estate-grove';
    g.add(field);
  }
  if(beds.length)addUnderstory(g,beds,y);
  if(counts.trees&&(counts.source[4]||garden.x0===-9200&&garden.z0===-1000||g.userData.estateBeds||
    g.userData.courtBeds||g.userData.estateVerge)){
    const mat=gardenMaterials();
    posts.put(g,'estate-tree-support',mat.support);
    ties.put(g,'estate-tree-ties',mat.tie);
  }
  g.userData.estateGarden=counts;
  return counts.trees+counts.shrubs;
}
