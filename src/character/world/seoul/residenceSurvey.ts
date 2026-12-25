import { APARTMENT, type Footprint } from './buildingFaces';
import { surveyedHomes } from './residenceSurveyData';

export type WallSurvey={role:number;bays:number;finish:number;marker:number};

// The first vertex alone could be shared by different buildings. Verify the
// full outer loop on the 5 cm source grid and the length of every observed wall.
function find(pts:number[],dong?:number){
  const key=Math.round(pts[0]*20)*2097152+Math.round(pts[1]*20);
  const entry=surveyedHomes[key];
  if(!entry||dong!==undefined && entry[1]!==dong)return;
  let digest=2166136261;
  for(const v of pts)digest=Math.imul(digest^Math.round(v*20),16777619);
  return digest===entry[0]?entry[2]:undefined;
}
export function respectObservedGround(pts:number[],plan:Footprint) {
  // A POI on a neighbouring street must not open a shop through a confirmed
  // blind gable, covered passage, stair or planted retaining wall.
  if(!plan.front && !plan.corner)return;
  const edges=find(pts);
  if(!edges)return;
  for(const [i,,role,,finish]of edges){
    if([12,20].includes(finish) || (role===0&&finish!==17))continue;
    if(plan.front?.face===i)plan.front=null;
    if(plan.corner?.face===i)plan.corner=null;
  }
  if(!plan.front&&plan.corner){plan.front=plan.corner;plan.corner=null;}
}
export function applySurvey(pts:number[],plan:Footprint,label:number,dong?:number){
  const edges=find(pts,dong);
  if(!edges||edges.some(([i,d])=>!plan.faces[i]||Math.abs(plan.faces[i].length-d)>.012||plan.faces[i].paint!==undefined))return label;
  let mark=-1;
  for(const [i,,role,bays,finish,marker=0]of edges){
    const f=plan.faces[i];
    f.survey={role,bays,finish,marker};
    f.apartment=role===4?APARTMENT.END:role===0?APARTMENT.BAY:APARTMENT.REAR;
    if(marker>0)mark=i;
    if(i===label)label=-1;
  }
  return mark>=0?mark:label;
}
