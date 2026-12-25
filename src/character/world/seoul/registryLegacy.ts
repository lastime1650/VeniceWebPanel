import type { Tile,TileIndex } from './rapidBuildings';
import { oldParcels } from './registryLegacyData';

/** The VWorld predecessor and the active survey footprint were merged from
 * different vintages. Only mask the confirmed, unedited historical feature.
 * Leave both buildings alone if either source tile has been replaced. */
export function registryLegacy(t:Tile,digest:string,index?:TileIndex):Tile {
  const group=oldParcels[t.key];
  if(!group || !digest || group[0]!==digest)return t;
  for(const [i,year,flags,dm,name,small,rings,key,hash]of group[1]){
    if(index?.[key]?.[2]!==hash || i>=t.n || !Number.isFinite(t.cx[i]+t.cz[i]) || t.titles?.has(i) ||
       t.year[i]!==year || t.flags[i]!==flags || t.h[i]!==dm || t.minH[i]!==0 ||
       (t.names[t.name[i]]??'')!==name || small.some((v,j)=>v!==t.small[i*8+j]))continue;
    const r=t.ringStart[i];
    if(t.ringStart[i+1]-r!==rings.length || !rings.every((ring,j)=>{
      const start=t.vertStart[r+j]*2;
      return t.vertStart[r+j+1]*2-start===ring.length && ring.every((v,k)=>t.verts[start+k]===v);
    }))continue;
    t.cx[i]=Infinity;
  }
  return t;
}
