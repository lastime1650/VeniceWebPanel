import type {Tile} from './rapidBuildings';
import {approvedHeightData} from './resolvedEstatesHeightData';

/**
 * Match only the original, floor-count-derived main apartment body. Retain the
 * existing footprint, material readings, floor count and dong number. An
 * independent title correction has priority over this secondary pass.
 */
export function applyApprovedHeights(t:Tile,digest:string):void {
  const patch=approvedHeightData[t.key];
  if(!patch || !digest || patch[0]!==digest)return;
  for(const [i,floors,flags,built,estimate,approved,year] of patch[1]){
    if(i>=t.n || t.titles?.has(i) || !Number.isFinite(t.cx[i]) || t.small[i*8]!==1 ||
       t.small[i*8+2]!==floors || t.minH[i]!==0 || t.year[i]!==built || t.h[i]!==estimate ||
       t.flags[i]!==flags || (flags&16)===0 || (flags&8)!==0)continue;
    // Keep the raw SBLD unit (dm) without dropping the approved centimetres.
    if(!Number.isInteger(approved)&&t.h instanceof Uint16Array)t.h=new Float64Array(t.h);
    t.h[i]=approved;
    t.year[i]=year;
    t.flags[i]=(flags&~16)|8; // F_H_FL → F_H_A16, leave aerial and footprint flags untouched
  }
}
