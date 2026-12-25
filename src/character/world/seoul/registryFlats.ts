import type { Tile, RawB, RapidInfo } from './rapidBuildings';
import { applyTitles } from './naruteoBuildingFix';
import { parcelUpdates, fallbackFlats } from './registryFlatsData';

const unnamed=new Set([0]);

/** Apply the original OSM household matches only after the main register passes.
 * The former exchange and courthouse must disappear together with the new
 * buildings. Reject the whole local patch on a changed input or shared title. */
export function registryFlats(t:Tile,digest:string):Tile {
  const patch=parcelUpdates[t.key];
  if(!patch || !digest || digest!==patch.digest || patch.n!==t.n)return t;
  for(const [i,dm,base,name,year,flags,small,rings]of patch.old){
    if(i<0 || i>=t.n || !Number.isFinite(t.cx[i]+t.cz[i]) || t.titles?.has(i) ||
      Math.abs(t.h[i]-dm)>1e-6 || Math.abs(t.minH[i]-base)>1e-6 || (t.names[t.name[i]]??'')!==name ||
      t.year[i]!==year || t.flags[i]!==flags || small.some((v,j)=>t.small[i*8+j]!==v))return t;
    const start=t.ringStart[i];
    if(t.ringStart[i+1]-start!==rings.length)return t;
    for(let j=0;j<rings.length;j++){
      const p=2*t.vertStart[start+j];
      if(2*t.vertStart[start+j+1]-p!==rings[j].length || rings[j].some((v,k)=>v!==t.verts[p+k]))return t;
    }
  }
  for(const [i,,,,,,,,change]of patch.old){
    if(!change){t.cx[i]=Infinity;continue;}
    const [site,dong,year,levels,height,kind]=change,p=i*8;
    if(t.h instanceof Uint16Array)t.h=Float64Array.from(t.h);
    t.h[i]=height*10;
    t.year[i]=year;
    t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    if(t.small[p]!==kind){t.small[p]=kind;t.small[p+1]=kind===1?1:3;}
    t.small[p+2]=levels;
    if(site){
      const slot=t.names.indexOf(site);
      t.name[i]=slot<0?t.names.push(site)-1:slot;
    }
    if(dong){
      t.titles??=new Map();
      t.titles.set(i,{site,dong,inferredNumber:false});
    }
  }
  for(const [site,dong,year,levels,height,kind,points,osm]of patch.add){
    const i=t.n;
    applyTitles(t,digest,{[t.key]:{digest,hide:[],add:[[dong,levels,height,points]]}},site,year,unnamed);
    if(osm)t.flags[i]|=4;
    if(kind!==1){
      t.small[i*8]=kind;
      t.small[i*8+1]=kind===5?4:kind===22?6:3;
      t.titles?.delete(i);
    }
  }
  return t;
}

/** Some edge chunks use only the original OSM response. A matching outline
 * must be present. Never append an extra tower or replace the other rows. */
export function applyBorder(rows:RawB[],info:WeakMap<number[],RapidInfo>,i:number,j:number){
  const key=i+','+j;
  for(const [chunk,index,pts,old,fl,num,site,height,year]of fallbackFlats){
    if(key!==chunk)continue;
    const b=rows[index];
    if(!b || b[1]!==old || b[2]!==0 || b[3]!=='apartments' || b[4]!==num || b[6]!==fl ||
      b[0].length!==pts.length || pts.some((a,k)=>a!==b[0][k]))continue;
    b[1]=height;b[4]=site;
    const dong=Number(num);
    info.set(b[0],{fc:1,roof:0,roofCol:2,flags:1|4|8,air:0,year,fl,dong,
      title:{site,dong,inferredNumber:false},inferred:true});
  }
}
