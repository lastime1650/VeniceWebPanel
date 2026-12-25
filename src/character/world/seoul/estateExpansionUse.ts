import type { Tile } from './rapidBuildings';
import { apartmentUses } from './estateExpansionUseData';

// A residential block and its small
// on-site shop can share a PNU, year and name but never share a use record.
// Never claim a registered height for a floor-derived height.
export function correctApartmentUse(t:Tile,digest:string):Tile{
  const set=apartmentUses[t.key];
  if(!set||set.digest!==digest)return t;
  for(const [i,from,fc,floors,dm,site,dong,oldYear,year,height]of set.rows){
    const p=i*8;
    if(i>=t.n||!Number.isFinite(t.cx[i])||t.titles?.has(i)||t.small[p]!==from||
       t.small[p+1]!==fc||t.small[p+2]!==floors||t.h[i]!==dm||t.year[i]!==oldYear)continue;
    t.small[p]=1;t.small[p+1]=1;
    t.year[i]=year;
    if(height){
      if(!(t.h instanceof Float64Array))t.h=Float64Array.from(t.h);
      t.h[i]=height*10;
      // Same source bits as RF. Keep all roof, aerial and footprint flags.
      t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    }
    t.titles??=new Map();
    t.titles.set(i,{site,dong,inferredNumber:false});
  }
  return t;
}
