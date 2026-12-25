import type {Tile} from './rapidBuildings';
import {applyTitles} from './naruteoBuildingFix';
import {imunData} from './resolvedEstatesImunData';
import {applyApprovedHeights} from './resolvedEstatesHeight';
import {applyGaepo} from './resolvedEstatesGaepo';
import {refitResidentialUses} from './resolvedEstatesRefit';

const confirmed = new Set<number>();

/** 이문로35길 동쪽의 이문아이파크자이 1·2단지. 앞쪽 휘경자이디센시아 행까지 모두 일치할 때만 추가한다. */
export function resolveImun(t:Tile,digest:string):Tile {
  // The 25-district height reconciliation only touches previously uncorrected rows.
  applyApprovedHeights(t,digest);
  applyGaepo(t,digest);
  refitResidentialUses(t,digest);
  const patch=imunData[t.key];
  if(!patch || patch.digest!==digest || t.n!==patch.before)return t;
  const first=t.n;
  applyTitles(t,digest,imunData,'이문아이파크자이',2025,confirmed);
  // 실제 지상 층수에 근거한 높이 추정이다. 로컬 자료에서 대장상 높이값은 확인되지 않았다.
  for(let i=first;i<t.n;i++)t.flags[i]=1|64|256|8192;
  const attach=(i:number,site:string)=>{
    t.titles!.set(i,{site,dong:0,inferredNumber:true});
    t.name[i]=-1;
  };
  for(const [i,site,kind,flags] of patch.attrs){
    attach(i,site);
    t.small[i*8]=kind;
    t.small[i*8+1]=kind===14?6:kind===8?8:4;
    if(site==='이문동교회')t.year[i]=2026;
    t.flags[i]=flags;
  }
  // 두 기존 저층 주택의 도형, 용도, 높이 및 연도는 그대로 둔다.
  for(const [i,site] of patch.walls)attach(i,site);
  return t;
}
