// Census of geometry decisions, independent of shop assignment and public
// visibility. Every inference here is reported as such. Do not equate the
// number of revised bands with a count of field-verified historic windows.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const {FrontageIndex:Before,planApartment:prior}=await import('../../../backup/residence-20261213-2054/seoul/buildingFaces.ts');
const {FrontageIndex,planApartment,APARTMENT}=await import('../../../src/character/world/seoul/buildingFaces.ts');
const {applySurvey}=await import('../../../src/character/world/seoul/residenceSurvey.ts');
const {apartmentRhythm,envelopePeriod}=await import('../../../src/character/world/seoul/residencePlan.ts');
const root='refs/residence/profile-cache/';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const {source,keys}=read(root+'current.json');
const table=read('public/seoul-residence/index.json').tiles;
const old=new Before([],0,0,1),now=new FrontageIndex([],0,0,1);
const result={source,rows:0,ignored:0,labels:[0,0],retained:0,gained:0,lost:0,relocated:0,
  plateCandidates:0,numberKnown:0,splitFlanks:0,compound:0,wide:0,blocks:0,span:0,examples:[],before:{},after:{},surveyed:0,periods:{},notable:{}};
function previous(f,period,units,levels,long){
  if(f.apartment===APARTMENT.END||f.apartment===APARTMENT.RETURN)return 4;
  if(f.apartment!==APARTMENT.REAR)return 0;
  if(f.length>=2.65&&f.length<5.85&&f.length<long*.64&&levels>=5)return 3;
  if(period<=2&&f.length>=21&&(units>=5||period===1&&(long>27||!units)))return 2;
  return 1;
}
function bump(obj,k){obj[k]=(obj[k]??0)+1;}
for(const key of keys){
  const tile=read(root+source+'/'+key+'.json');
  for(const [idx,k,year,n,h,dong,site,mh,,,raw] of tile.rows){
    if(k!==1)continue;
    if(mh>=.5 || h<2.9 || raw.length<6){result.ignored++;continue;}
    const pts=raw.map((v,i)=>v*.05+tile.origin[i%2]);
    const a=old.plan(pts,[],false),b=now.plan(pts,[],false);
    const from=prior(a,h),to=planApartment(b,h);
    const levels=n||Math.max(1,Math.round(h/2.94));
    const hint=table[key]?.[1][idx],period=envelopePeriod(hint,year,levels),units=hint?.[4]??0;
    const long=Math.max(...a.faces.map(f=>f.length)),extent=Math.max(...b.faces.map(f=>f.bayRun??f.length));
    result.rows++;bump(result.periods,period);
    if(from>=0)result.labels[0]++;
    if(to>=0)result.labels[1]++;
    if(b.faces[to]?.sillNumber){result.plateCandidates++;if(dong>0)result.numberKnown++;}
    if(from===to&&to>=0)result.retained++;
    if(to<0&&from>=0)result.lost++;
    if(to>=0&&from<0)result.gained++;
    if(to>=0&&from>=0&&from!==to)result.relocated++;
    let opened=0;
    for(let j=0;j<b.faces.length;j++){
      const was=a.faces[j],f=b.faces[j];
      const before=previous(was,period,units,levels,long);
      const {role,bays}=apartmentRhythm(f,period,units,levels,extent);
      assert(bays>=1&&Number.isFinite(bays));
      if(f.length<2.55)continue;
      bump(result.before,before);bump(result.after,role);
      if(before===4&&role!==4){
        assert(Number.isFinite(f.bayRun));
        if(f.bayRun>17.7&&f.bayRun>1.36*f.length)result.compound++;
        else result.wide++;
        result.splitFlanks++;opened++;
        result.span+=f.length;
      }
    }
    if(opened){
      result.blocks++;
      if(result.examples.length<24||site.includes('천왕이펜')&&dong===307)
        result.examples.push({key,idx,site,dong,opened,from,to});
    }
    applySurvey(pts,b,to,dong);
    result.surveyed+=b.faces.filter(f=>f.survey).length;
    if((site.includes('천왕이펜')&&[305,307].includes(dong))||site.includes('래미안수유')&&dong===103)
      result.notable[site+'-'+dong]=b.faces.map((f,j)=>[j,Math.round(f.length*10)*.1,Math.round(f.bayRun??0),
        apartmentRhythm(f,period,units,levels,extent).role]).filter(r=>r[1]>2.5);
  }
}
result.span=+result.span.toFixed(2);
await atomicWrite('refs/residence/shapes.json',JSON.stringify(result,null,2));
const {examples,notable,...summary}=result;console.log(summary);
assert(result.splitFlanks>0&&result.rows>30000);
