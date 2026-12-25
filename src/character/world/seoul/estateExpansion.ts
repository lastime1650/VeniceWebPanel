import type { Tile } from './rapidBuildings';
import { applyTitles } from './naruteoBuildingFix';
import { expansionData } from './estateExpansionData';
import { correctApartmentUse } from './estateExpansionUse';
import { clearFormerBuildings } from './estateExpansionClear';

const done=new WeakSet<Tile>();
const confirmed=new Set<number>();
const ROUGH=1, H_REGISTER=8, AIR_MISS=256, NEW=8192;

/** Verified additions and old parcel retirements. No spatial search at runtime.
 * The source digest refers to unmodified SBLD. Retain indices occupied by earlier patches. */
export function expandEstates(t:Tile,digest:string):Tile {
  const patch=expansionData[t.key];
  if(!patch||done.has(t))return clearFormerBuildings(correctApartmentUse(t,digest),digest);
  if(patch.digest!==digest||patch.before!==t.n)return t;
  for(const row of patch.hide)t.cx[row]=Infinity;
  for(const group of patch.groups){
    const first=t.n;
    applyTitles(t,digest,{[t.key]:{digest,hide:[],add:group.add}},group.site,group.year,confirmed);
    for(let row=first;row<t.n;row++){
      // Preserve the distinction between registered height and a floor-based estimate.
      t.flags[row]=group.flags;
      if(group.kind!==1){
        t.small[row*8]=group.kind;
        t.small[row*8+1]=4;
        if(!t.titles!.get(row)!.dong)t.titles!.set(row,{site:group.site,dong:0,inferredNumber:true});
      }
    }
  }
  if(patch.set.length){
    t.titles??=new Map();
    if(!(t.h instanceof Float64Array))t.h=Float64Array.from(t.h);
    for(const [row,site,dong,floors,height,year,kind=1] of patch.set){
      const index=t.names.indexOf(site);
      t.name[row]=index<0?t.names.push(site)-1:index;
      t.titles.set(row,{site,dong,inferredNumber:dong===0});
      t.h[row]=height*10;t.year[row]=year;
      t.flags[row]=ROUGH|H_REGISTER|AIR_MISS|NEW;
      t.small.set([kind,kind===1?1:4,floors,0,2,0,3,2],row*8);
    }
  }
  done.add(t);
  return clearFormerBuildings(correctApartmentUse(t,digest),digest);
}
