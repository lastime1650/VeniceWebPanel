import type { Tile } from './rapidBuildings';
import { naruteoData } from './naruteoBuildingsData';
import { taebongVoids } from './naruteoBuildingVoids';
import { reviewedEstates } from './naruteoBuildingEstates';
import { retiredHomes } from './naruteoBuildingRetired';

export type TitleAddition = [dong: number, floors: number, height: number, pts: number[]];
export type Correction = {digest: string; hide: number[]; add: TitleAddition[]};
export type TitleMatch = {dong: number; site: string; inferredNumber: boolean};

// 기존 행 순서·정점 인덱스·digest는 유지한다. 제외한 행은 외곽/원경 모두 같은 표식으로 건너뛴다.
// 이 어댑터는 조사에서 승인한 대지별 명시 목록만 사용한다. 런타임 근사 매칭은 하지 않는다.
export function applyTitles(t: Tile, digest: string, changes: Record<string,Correction>,
  site: string, approved: number, unconfirmed: ReadonlySet<number>): Tile {
  const patch=changes[t.key];
  if(!patch || patch.digest!==digest) return t;
  for(const row of patch.hide) t.cx[row]=Infinity;
  if (!patch.add.length) return t;
  const previous=t.n, count=patch.add.length;
  const rings=t.vertStart.length-1, nv=t.verts.length/2;
  const extra=patch.add.reduce((n,a)=>n+a[3].length,0);
  const extend=<T extends Uint8Array|Uint16Array|Int16Array|Uint32Array|Int32Array|Float32Array|Float64Array>(
    source:ArrayLike<number>, array:T): T => {array.set(source); return array;};
  const n=previous+count;
  t.ringStart=extend(t.ringStart,new Uint32Array(n+1));
  t.vertStart=extend(t.vertStart,new Uint32Array(rings+count+1));
  t.verts=extend(t.verts,new Int16Array(nv*2+extra));
  // 원본 단위 dm 유지. 대장 높이 83.65 m 등 cm 단위를 잘라내지 않는다.
  t.h=extend(t.h,new Float64Array(n));
  t.minH=extend(t.minH,new Uint16Array(n));
  t.flags=extend(t.flags,new Uint16Array(n));
  t.year=extend(t.year,new Uint16Array(n));
  t.small=extend(t.small,new Uint8Array(n*8));
  t.name=extend(t.name,new Int32Array(n));
  t.cx=extend(t.cx,new Float32Array(n));
  t.cz=extend(t.cz,new Float32Array(n));
  t.titles ??= new Map();
  const slot=t.names.push(site)-1;
  let v=nv;
  for(let j=0;j<count;j++) {
    const [dong,fl,height,p]=patch.add[j], b=previous+j;
    let sx=0,sz=0;
    for(let k=0;k<p.length;k+=2) {
      t.verts[2*v]=Math.round((p[k]-t.ox)*20);
      t.verts[2*v+1]=Math.round((p[k+1]-t.oz)*20);
      sx+=p[k];sz+=p[k+1];v++;
    }
    t.ringStart[b+1]=rings+j+1;
    t.vertStart[rings+j+1]=v;
    t.cx[b]=Math.max(t.ox-500,Math.min(t.ox+499.95,2*sx/p.length));
    t.cz[b]=Math.max(t.oz-500,Math.min(t.oz+499.95,2*sz/p.length));
    t.h[b]=height*10;
    t.year[b]=approved;
    t.flags[b]=1|8|256|8192; // 신속 모델, 대장 높이, 옛 항공 지붕색 제외, 신축
    t.small.set([1,1,fl,0,2,0,3,2],b*8);
    t.name[b]=slot;
    t.titles.set(b,{site,dong,inferredNumber:unconfirmed.has(dong)});
  }
  t.n=n;
  return t;
}
const uncertain = new Set([113]); // 지형도에 남은 101동 중복 표기
const confirmed = new Set<number>();
export function refreshNaruteo(t:Tile,digest:string) {
  if(taebongVoids[t.key]) return applyTitles(t,digest,taebongVoids,'',0,confirmed);
  const estate=reviewedEstates[t.key];
  if(estate) {
    if(estate.digest===digest && retiredHomes[t.key])applyTitles(t,digest,retiredHomes,'',0,confirmed);
    return applyTitles(t,digest,reviewedEstates,estate.site,2025,confirmed);
  }
  // NGII B0010000000SK8WRJ 외곽 유지. 1981년 표제와 현장 외관이 다르므로 층수·연도·이름 자동 생성 제외.
  // 2026-07-01 yIxf-oWXsN6rhRu1FDFjUw 양 시야에서 벽돌 지붕선 23.16~23.54 m, 현관 +0.6 m.
  if(t.key==='-10_-1' && digest==='f4f883e6') {
    const b=315;
    t.h[b]=227;
    t.small.set([8,8,0,0,2,0,0,0],8*b);
    t.flags[b]=1|64|256;
    t.year[b]=0;
    t.name[b]=-1;
    t.manualWall=b;
  }
  return applyTitles(t,digest,naruteoData,'메이플자이',2025,uncertain);
}
