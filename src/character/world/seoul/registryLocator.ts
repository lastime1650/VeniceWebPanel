import type { Tile } from './rapidBuildings';
import { applyTitles } from './naruteoBuildingFix';
import { registryLocatorData, registryPair, registryAdel, registryAdelSite, type LocatorBefore, type LocatorEntry } from './registryLocatorData';

const noMissingNumbers=new Set<number>();

/** Compare the source, in order, after all earlier site-specific corrections.
 * Neither a digest match nor an unclaimed index alone authorises a change. */
function current(t:Tile,row:LocatorBefore|LocatorEntry){
  const [i,signature,kind,style,floors,h,year,flags,beforeName]=row,a=i*8;
  if(i<0||i>=t.n||t.titles?.has(i)||!Number.isFinite(t.cx[i])||!Number.isFinite(t.cz[i])||
     t.small[a]!==kind||t.small[a+1]!==style||t.small[a+2]!==floors||t.h[i]!==h||
     t.year[i]!==year||t.flags[i]!==flags||t.minH[i]!==0||t.ringStart[i+1]!==t.ringStart[i]+1||
     (t.names[t.name[i]]??'')!==beforeName)return false;
  const first=t.ringStart[i],end=t.vertStart[first+1]*2;
  let hash=2166136261;
  for(let v=t.vertStart[first]*2;v<end;v++)hash=Math.imul(hash^(t.verts[v]&65535),16777619);
  return (hash>>>0)===signature;
}

/** One merged NGII survey at 개포동 1282. Keep 101 at the old index, append
 * 102 after the last existing row. The common translation is inferred from
 * the measured outer edge and HD pavement. See locator-gaepo.json. */
function splitPair(t:Tile){
  const {index:i,first,second,dong,height,levels}=registryPair;
  const n=t.n,r=t.ringStart[i],rings=t.vertStart.length-1;
  const start=2*t.vertStart[r],end=2*t.vertStart[r+1];
  const delta=first.length-(end-start),last=t.verts.length+delta;
  const extend=<T extends Uint8Array|Uint16Array|Uint32Array|Int32Array|Float32Array|Float64Array>(
    from:ArrayLike<number>,to:T):T=>{to.set(from);return to;};
  // Replace one ring, copying every later interior and exterior ring unchanged.
  const vertices=new Int16Array(last+second.length);
  vertices.set(t.verts.subarray(0,start));
  vertices.set(t.verts.subarray(end),start+first.length);
  t.ringStart=extend(t.ringStart,new Uint32Array(n+2));
  t.ringStart[n+1]=rings+1;
  t.vertStart=extend(t.vertStart,new Uint32Array(rings+2));
  for(let j=r+1;j<=rings;j++)t.vertStart[j]+=delta/2;
  t.vertStart[rings+1]=vertices.length/2;
  t.h=extend(t.h,new Float64Array(n+1));
  t.minH=extend(t.minH,new Uint16Array(n+1));
  t.flags=extend(t.flags,new Uint16Array(n+1));
  t.year=extend(t.year,new Uint16Array(n+1));
  t.name=extend(t.name,new Int32Array(n+1));
  t.cx=extend(t.cx,new Float32Array(n+1));
  t.cz=extend(t.cz,new Float32Array(n+1));
  t.small=extend(t.small,new Uint8Array((n+1)*8));
  for(const [j,p,offset,fl] of [[i,first,start,t.small[i*8+2]],[n,second,last,levels]] as const){
    let x=0,z=0;
    for(let k=0;k<p.length;k+=2){
      x+=p[k];z+=p[k+1];
      vertices[offset+k]=Math.round((p[k]-t.ox)*20);
      vertices[offset+k+1]=Math.round((p[k+1]-t.oz)*20);
    }
    t.cx[j]=2*x/p.length;t.cz[j]=2*z/p.length;
    t.small.set([1,1,fl,0,2,0,0,2],j*8);
    t.flags[j]=1|4|8; // rapid, OSM footprint, register height
  }
  t.h[n]=height*10;t.year[n]=t.year[i];t.name[n]=t.name[i];
  t.titles!.set(n,{site:t.titles!.get(i)!.site,dong,inferredNumber:false});
  t.verts=vertices;
  t.n=n+1;
}

/** Old rows and current towers share the same all-or-nothing tile guard. */
export function registryLocator(t:Tile,digest:string):Tile {
  const record=registryLocatorData[t.key];
  if(!record||record[0]!==digest||!record[1].every(row=>current(t,row)))return t;
  if(t.key===registryPair.key&&t.n!==registryPair.before)return t;
  // The 13 original NGII tower rings in 신길로 29 were filtered out because
  // they still carried construction codes. Reject a changed neighbour, too.
  const add=registryAdel[t.key];
  if(add&&(add.before!==t.n||add.digest!==digest||!add.guard.every(row=>current(t,row))))return t;
  for(const [i,,,,,,,flags,,site,dong,height,approved,levels,home] of record[1]){
    if(levels===0){
      // Retired 1980 and 1984 rows stay addressable by their original index.
      t.cx[i]=Infinity;
      continue;
    }
    const a=i*8;
    if(t.h instanceof Uint16Array)t.h=new Float64Array(t.h);
    t.h[i]=height*10;
    t.year[i]=approved;
    t.small[a+2]=levels;
    t.flags[i]=(flags&~(16|32|64))|8;
    if(home){
      if(t.small[a]!==1)t.small[a]=t.small[a+1]=1;
      const ix=t.names.indexOf(site);
      t.name[i]=ix<0?t.names.push(site)-1:ix;
    }
    t.titles??=new Map();
    t.titles.set(i,{site,dong,inferredNumber:dong===0});
  }
  if(t.key===registryPair.key)splitPair(t);
  return add?applyTitles(t,digest,registryAdel,registryAdelSite,2020,noMissingNumbers):t;
}
