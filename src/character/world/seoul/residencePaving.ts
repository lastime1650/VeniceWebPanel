import { residencePavingData as index } from './residencePavingData';
import { rapidDebug, rapidEnabled, skylineTile } from './rapidBuildings';

type Fill=(rings:Float32Array[],mask:Uint8Array)=>void;
type Edge=(ax:number,az:number,bx:number,bz:number)=>void;
type Distance=(segments:(emit:Edge)=>void)=>Float32Array;

/** Intersect the walkway field with the outside of actual corrected walls.
 * Operate on w only, after lane, joint, kerb and fill decisions are final.
 * A closed ring is not an HD tile boundary, even when it lies exactly on one. */
export function rapidEnabledForPaving(x0:number,z0:number){
  return !!index.cells[(x0/200)+','+(z0/200)] && rapidEnabled();
}
export async function trimEstateWalk(x0:number,z0:number,roads:Record<string,number>,
  w:Float32Array,own:Uint8Array,car:Uint8Array,joints:Uint8Array,fill:Fill,distance:Distance) {
  const rows=index.cells[(x0/200)+','+(z0/200)];
  if(!rows || !rapidEnabled())return;
  if(Object.entries(index.roads).some(([key,rev])=>roads[key]!==rev))return;
  const manifest=await rapidDebug.loadIndex();
  const area=new Uint8Array(w.length);
  const blockers:Float32Array[]=[];
  for(const [key,id] of rows) {
    if(key==='park'){
      if(manifest?.['-6_-11']?.[2]!==index.footprints['-6_-11'])continue;
      const shapes=index.parks[id].map(p=>Float32Array.from(p));
      blockers.push(...shapes);fill(shapes,area);
      continue;
    }
    if(manifest?.[key]?.[2]!==index.footprints[key])continue;
    const t=await skylineTile(key);
    if(!t?.titles?.has(id) || !Number.isFinite(t.cx[id]) || t.minH[id]>=5)continue;
    const rings:Float32Array[]=[];
    for(let j=t.ringStart[id];j<t.ringStart[id+1];j++){
      const start=t.vertStart[j]*2,stop=t.vertStart[j+1]*2;
      if(stop-start<6)continue;
      const ring=new Float32Array(stop-start);
      for(let k=start;k<stop;k+=2) {
        ring[k-start]=t.ox+t.verts[k]*.05;
        ring[k-start+1]=t.oz+t.verts[k+1]*.05;
      }
      rings.push(ring);blockers.push(ring);
    }
    fill(rings,area);
  }
  if (!blockers.length)return;
  const gap=distance(emit=>{
    for(const r of blockers)for(let i=0,j=r.length-2;i<r.length;j=i,i+=2)
      emit(r[j],r[j+1],r[i],r[i+1]);
  });
  for(let k=0;k<w.length;k++){
    if(car[k] || joints[k])continue;
    w[k]=Math.min(w[k],area[k]?-gap[k]:gap[k]);
    if(area[k])own[k]=1;
  }
}
