import type { Tile } from './rapidBuildings';
import { gaepoData } from './resolvedEstatesGaepoData';

/**
 * 영동대로4길 20. 같은 지번의 1983 GIS와 2022 대장이 뒤섞인 위치다.
 * 현행 901~912동은 12개 실측 다각형을 유지하고 대장과 OSM이 일치하는
 * 동·층수만 적용한다. 구 외곽은 해당 타일의 입력 전체가 확정될 때만 숨긴다.
 */
export function applyGaepo(t:Tile,digest:string):void{
  const p=gaepoData;
  if(t.key!==p.key || digest!==p.digest || t.n!==p.before)return;
  // Complete check before mutation. Invalidated rows may have been superseded by a later survey.
  for(const [i,kind,levels,h,built,flags,x,z]of p.guards){
    if(t.titles?.has(i) || !Number.isFinite(t.cx[i]) ||
      t.small[i*8]!==kind || t.small[i*8+2]!==levels || t.minH[i]!==0 || t.h[i]!==h ||
      t.year[i]!==built || t.flags[i]!==flags)return;
    const v=t.vertStart[t.ringStart[i]]*2;
    if(t.verts[v]!==x || t.verts[v+1]!==z)return;
  }
  const site='서울개포상록스타힐스';
  const slot=t.names.indexOf(site);
  const name=slot<0?t.names.push(site)-1:slot;
  t.titles??=new Map();
  for(const [i,dong,levels,height]of p.setters){
    t.titles.set(i,{site,dong,inferredNumber:false});
    t.name[i]=name;
    t.small[i*8]=1;
    t.small[i*8+1]=1;
    t.small[i*8+2]=levels;
    t.h[i]=Math.round(height*10);
    t.year[i]=2022;
    t.flags[i]=(t.flags[i]&~(16|32|64))|8;
  }
  for(const i of p.hide)t.cx[i]=Infinity;
}
