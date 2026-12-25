import { APARTMENT, atFace, type BuildingFace, type Footprint } from './buildingFaces';
import type { RapidInfo } from './rapidBuildings';

/** Centroid checksum, age band, estate finish, households per storey, then
 * sequences of (original wall index, horizontal centimetres, source).
 * No survey photo, personal information or registry identifier is shipped. */
export type ResidenceHint = number[];
type Index = Record<string, [string, Record<number, ResidenceHint>]>;
let request: Promise<Index | undefined> | undefined;

export function residenceIndex() {
  request ??= fetch('/seoul-residence/index.json')
    .then(r=>r.ok?r.json():undefined).then(j=>j?.version===1?j.tiles:undefined).catch(()=>undefined);
  return request;
}
export function residenceHint(rows:Index|undefined,key:string,digest:string,i:number,x:number,z:number) {
  const tile=rows?.[key];
  const hint=tile?.[0]===digest ? tile[1][i] : undefined;
  return hint && Math.round(x)===hint[0] && Math.round(z)===hint[1] && hint.length>=5 && hint.length%3===2 ? hint : undefined;
}
export const HOME_FACE = { LIVING:0, SERVICE:1, GALLERY:2, STAIR:3, FLANK:4, VILLA:5, HOUSE:6 } as const;
export type Entrance = { u:number; rise:number; source:number };
export type ResidentialWall = {
  period:number; palette:number; role:number; bays:number; finish:number; marker:number; entries:Entrance[];
};
export type SurfaceHeight = (x:number,z:number)=>number;

export function envelopePeriod(hint:ResidenceHint|undefined,year:number,levels:number) {
  if (hint?.[2]) return hint[2];
  if (year>=1955 && year<=2026 && (levels<21 || year>1983)) return year<1994?1:year<2005?2:year<2016?3:4;
  return levels>30?4:levels>20?3:2; // inferred, never written back to title data
}
export function residentialPitch(period:number) {
  return [3.55,3.22,3.43,3.66,3.83][period] ?? 3.55;
}
export function estatePalette(f:BuildingFace,hint?:ResidenceHint){
  return hint?.[3]??((Math.abs(Math.floor(f.x/180)*31+Math.floor(f.z/180)*7))%8);
}
// Both LODs use the same long-wall, service-core and gallery decisions.
export function apartmentRhythm(f:BuildingFace,period:number,units:number,levels:number,long:number) {
  if(f.survey){
    const {role,bays}=f.survey;
    return {role,bays,rear:role>0&&role<4,flank:role===4,stair:role===3,gallery:role===2};
  }
  const rear=f.apartment===APARTMENT.REAR;
  const flank=f.apartment===APARTMENT.END||f.apartment===APARTMENT.RETURN;
  const stair=rear && (f.bayRun??0)<16.5 && f.length>=2.65 && f.length<5.85 && f.length<long*.64 && levels>=5;
  const span=Math.max(f.length,f.bayRun??0);
  const gallery=rear && levels>=5 && f.length>=6.2 && (
    period===1 && (span>=21 && (units>=5 || long>27 || !units) || levels>=6 && units>=6 && long>=22 && f.length>=10.5) ||
    period===2 && span>=21 && (units>=8 || units>=6 && levels<=16 && span>42));
  const role=flank?HOME_FACE.FLANK:stair?HOME_FACE.STAIR:gallery?HOME_FACE.GALLERY:rear?HOME_FACE.SERVICE:HOME_FACE.LIVING;
  const pitch=residentialPitch(period);
  const bays=stair?1:Math.max(1,Math.round(f.length/(gallery?3.14:rear?pitch*.88:pitch)));
  return {rear,flank,stair,gallery,role,bays};
}
export function doorWidth(length:number,u:number,apt:boolean,modern:boolean) {
  return Math.max(1.48,Math.min(2*Math.min(u,length-u)-.12,apt?(modern?3.76:3.18):1.76));
}
export function portalHeight(fh:number,apt:boolean) {
  return Math.max(2.28,Math.min(apt?2.96:2.44,fh-(apt?.18:.30)));
}

export function entranceClearance(plan:Footprint,f:BuildingFace,u:number,source:number,apt:boolean,
  period:number,height:number,fh:number,base:number,ground?:SurfaceHeight) {
  if (u<.95 || f.length-u<.95 || f.length<3.2)return 'width';
  if(source<5 && plan.access){
    const width=doorWidth(f.length,u,apt,period>=3);
    const steps=Math.ceil(width/.44);
    for(let i=0;i<=steps;i++)for(const d of [.16,.56,1.05]){
      const p=atFace(f,u+(i/steps-.5)*width,d);
      if(plan.access.occupied(p.x,p.z))return 'occupied';
    }
  }else if(!f.clear)return 'occupied';
  const p=atFace(f,u,.33),q=atFace(f,u,1.01);
  const rise=ground?ground(p.x,p.z)-base:0;
  const limit=source===5?(apt?1.85:.69):Math.min(source<3?6.8:3.8,Math.max(1.2,height*.38));
  if(!Number.isFinite(rise)||rise<-.49||rise>limit)return 'grade';
  if(rise>height-portalHeight(fh,apt)-.19)return 'headroom';
  if(ground && Math.abs(ground(q.x,q.z)-base-rise)>.32)return 'threshold';
  return rise;
}

/** Resolve a single building, including its steps on a slope. A measured entrance
 * wins over a walkway inference, which wins over an implicit stair-core landing.
 * Addresses, dong numbers, wall text and building attributes are untouched. */
export function planResidence(plan:Footprint,info:RapidInfo|undefined,apt:boolean,villa:boolean,
  height:number,fh:number,bw:number,base:number,ground?:SurfaceHeight) {
  const hint=info?.residence, levels=info?.fl||Math.round(height/fh);
  // An individually reconciled title is newer than the city snapshot, which
  // can still identify the previous apartment on precisely the same parcel.
  const period=envelopePeriod(info?.title && info.year ? undefined : hint,info?.year??0,levels);
  const first=plan.faces[0];
  if (!first) return;
  const palette=estatePalette(first,hint);
  const units=hint?.[4]??0;
  const long=Math.max(...plan.faces.map(f=>f.bayRun??f.length));
  const doors=new Map<number,number[]>();
  if (hint) for (let j=5;j<hint.length;j+=3) {
    const wall=hint[j];
    let list=doors.get(wall);
    if(!list)doors.set(wall,list=[]);
    list.push(j);
  }
  let suggested:BuildingFace|undefined, best=-Infinity, count=0;
  function place(f:BuildingFace,u:number,source:number) {
    if (u<.95 || f.length-u<.95 || !f.residence || f.length<3.2) return;
    // A blocked far end should not cancel an independently mapped lobby.
    // Recheck the specific opening, including the space to walk through.
    if(source<5 && plan.access){
      const width=doorWidth(f.length,u,apt,period>=3);
      const steps=Math.ceil(width/.44);
      for(let i=0;i<=steps;i++)for(const d of [.16,.56,1.05]){
        const p=atFace(f,u+(i/steps-.5)*width,d);
        if(plan.access.occupied(p.x,p.z))return;
      }
    }else if(!f.clear)return;
    const p=atFace(f,u,.33), q=atFace(f,u,1.01);
    const rise=ground ? ground(p.x,p.z)-base : 0;
    const limit=source===5?(apt?1.85:.69):Math.min(source<3?6.8:3.8,Math.max(1.2,height*.38));
    if (!Number.isFinite(rise) || rise<-.49 || rise>Math.min(height-portalHeight(fh,apt)-.19,limit))return;
    if (ground && Math.abs(ground(q.x,q.z)-base-rise)>.32)return;
    f.residence.entries.push({u,rise,source});
    count++;
  }
  for(let i=0;i<plan.faces.length;i++){
    const f=plan.faces[i];
    if(f.paint!==undefined)continue; // specific street survey takes precedence
    const retail=plan.front?.face===i||plan.corner?.face===i;
    const shape=apt?apartmentRhythm(f,period,units,levels,long):undefined;
    const {rear,flank,stair,gallery}=shape??{};
    const role=shape?.role??(villa?HOME_FACE.VILLA:HOME_FACE.HOUSE);
    const bays=shape?.bays??Math.max(1,Math.round(f.length/bw));
    const finish=f.survey?.finish??0, marker=f.survey?.marker??0;
    f.residence={period,palette,role,bays,finish,marker,entries:[]};
    if(retail || height<2.9 || f.length<3.2)continue;
    if(hint)for(const j of doors.get(i)??[])place(f,hint[j+1]/100,hint[j+2]);
    if(f.residence.entries.length>1)f.residence.entries.sort((a,b)=>a.u-b.u);
    if(f.survey && [2,6,12,17,20,29].includes(finish))continue;
    if(!f.clear||flank||f.score<.56||!apt&&i!==plan.primary)continue;
    const score=f.score+(stair?4.8:gallery?3:rear?2:0)+(f.length>6?.5:0);
    if(score>best){best=score;suggested=f;}
  }
  // Do not move a mapped entrance onto another facade or onto a surveyed shop.
  if(!count && !doors.size && suggested?.residence && plan.area>35 && height>=3.4) {
    const f=suggested, n=suggested.residence.bays;
    const u=apt||n===1?f.length*.5:f.length*(n-.5)/n;
    place(f,u,5);
  }
}
