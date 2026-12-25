import type { Tile } from './rapidBuildings';
import { applyTitles } from './naruteoBuildingFix';
import { deckData } from './resolvedEstatesDeckData';
import { resolvedData } from './resolvedEstatesData';

const confirmed = new Set<number>();

/** 두 단지의 보류 동과 재건축 전 건물만 다룬다. refreshNaruteo 적용 후 한 번 호출한다. */
export function resolveEstates(t: Tile, digest: string): Tile {
  const patch = resolvedData[t.key];
  // 이전 목록 및 원본 버전이 다르면 행을 덮지 않는다. 새 소유 청크도 원본 좌표계로 계산한다.
  if (!patch || digest !== patch.digest || patch.before !== t.n) return t;
  applyTitles(t, digest, resolvedData, patch.site, 2025, confirmed);
  // 대장상 독립 건물인 판매시설과 작은도서관. 기존 도형은 원래 행을 유지하고 부속동 번호는 만들지 않는다.
  const auxiliary = (row:number, unit:string, kind:number) => {
    t.titles ??= new Map();
    t.titles.set(row,{site:unit,dong:0,inferredNumber:true});
    t.small[row*8]=kind;
    t.small[row*8+1]=kind===14?6:4;
    // 작은도서관-5의 높이는 명일로에 노출된 지하 외벽 3.7m를 포함해 추정이다.
    if (kind===14) t.flags[row]=1|64|256|8192;
    t.name[row]=-1;
  };
  for (const [offset,unit,kind] of patch.aux) auxiliary(patch.before+offset,unit,kind);
  for (const [row,unit,kind,floors,height] of patch.attrs) {
    auxiliary(row,unit,kind);
    t.h[row]=height*10;
    t.small.set([floors,0,2,0,3,2],row*8+2);
    t.year[row]=2025;
    t.flags[row]=1|8|256|8192;
  }
  // 저층부와 공공도서관의 실측 외곽. 지상 노출 높이를 추정한 공용 기단은 대장 높이로 표시하지 않는다.
  const deck=deckData[t.key];
  if (!deck || deck.before!==t.n || digest!==deck.digest)return t;
  applyTitles(t,digest,deckData,patch.site,2025,confirmed);
  for(const [row,unit,floors,height,inferred] of deck.attrs) {
    auxiliary(row,unit,14);
    t.h[row]=height*10;
    t.small.set([floors,0,2,0,3,2],row*8+2);
    t.year[row]=2025;
    t.flags[row]=1|(inferred?64:8)|256|8192;
  }
  return t;
}
