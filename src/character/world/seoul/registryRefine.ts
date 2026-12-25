import type { Tile as RapidTile, TileIndex } from './rapidBuildings';
import { applyTitles } from './naruteoBuildingFix';
import { registryPatches, type SourceRow } from './registryRefineData';

// The digest covers the original tile. Every earlier local correction must
// also survive this pass, including edits that only changed an interior ring.
function original(t: RapidTile, row: SourceRow): boolean {
  const [i,dm,base,flags,year,name,small,rings]=row;
  if(i<0 || i>=t.n || !Number.isFinite(t.cx[i]+t.cz[i]) || t.titles?.has(i) ||
     t.h[i]!==dm || t.minH[i]!==base || t.flags[i]!==flags || t.year[i]!==year ||
     (t.name[i]<0?null:t.names[t.name[i]])!==name ||
     small.some((v,k)=>t.small[i*8+k]!==v))return false;
  const start=t.ringStart[i];
  if(t.ringStart[i+1]-start!==rings.length)return false;
  for(let j=0;j<rings.length;j++){
    const expected=rings[j],p=t.vertStart[start+j]*2;
    if(t.vertStart[start+j+1]*2-p!==expected.length)return false;
    for(let k=0;k<expected.length;k++)if(t.verts[p+k]!==expected[k])return false;
  }
  return true;
}

const unnumbered=new Set([0]);
const songpa=['2_0','3_0'];

/** Apply confirmed records after the estate replacements. The only shared
 * footprint crosses the 1 km tile boundary, so require both source hashes. */
export function registryRefine(t: RapidTile, digest: string, index?: TileIndex): RapidTile {
  const patch=registryPatches[t.key];
  if(!patch || !digest || patch.digest!==digest || patch.n!==t.n ||
     patch.origin[0]!==t.ox || patch.origin[1]!==t.oz)return t;
  for(const [before,[height,floors,year,kind,flags,name,site,dong]] of patch.changes){
    if(!original(t,before))continue;
    const i=before[0],p=i*8,dm=height*10;
    if(!Number.isInteger(dm) && t.h instanceof Uint16Array)t.h=Float64Array.from(t.h);
    t.h[i]=dm;
    t.year[i]=year;
    t.flags[i]=flags;
    if(t.small[p]!==kind){t.small[p]=kind;t.small[p+1]=1;}
    t.small[p+2]=floors;
    if(name!==null && name!==before[5]){
      const slot=t.names.indexOf(name);
      t.name[i]=slot<0?t.names.push(name)-1:slot;
    }
    if(dong){
      t.titles??=new Map();
      t.titles.set(i,{site,dong,inferredNumber:false});
    }
  }
  if(!patch.append)return t;
  if(songpa.includes(t.key) && !songpa.every(k=>index?.[k]?.[2]===registryPatches[k].digest))return t;
  if(patch.hide){
    if(!original(t,patch.hide))return t;
    t.cx[patch.hide[0]]=Infinity;
  }
  for(const [site,dong,floors,height,year,kind,points] of patch.append){
    const row=t.n;
    applyTitles(t,digest,{[t.key]:{digest,hide:[],add:[[dong,floors,height,points]]}},site,year,unnumbered);
    if(kind===4){t.small[row*8]=4;t.small[row*8+1]=3;}
    // The Bulgwang mixed-use building uses OSM's own separate footprint.
    if(t.key==='-17_-12')t.flags[row]|=4;
  }
  return t;
}
