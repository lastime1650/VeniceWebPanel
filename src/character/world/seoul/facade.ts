/**
 * 서울 건물 외벽 세트 (실험실 maplab에서 먼저) — 건물 종류마다 한국 도시에서 흔한 모양을 셰이더로 그림
 *  · 사진 재질 3가지(회반죽·벽돌·콘크리트, Poly Haven CC0) 위에 종류별 무늬:
 *      1 아파트: 층마다 발코니 띠(난간 벽 + 통유리 + 창틀) + 세대 사이 벽, 옆면은 작은 창 + 색 띠 + 동 번호, 1층 필로티(일부)
 *      2 빌라(다세대): 1층 필로티 주차장(안쪽 깊이가 보임 + 기둥), 위층은 흰 창틀 창 + 방범창·에어컨 실외기
 *      3 근생 상가: 1층 통유리 가게(안에 진열장) + 색 간판 띠(한글 일반 업종명), 위층 넓은 띠창 + 일부 창에 글자
 *      4 사무·큰 상업: 유리 커튼월(세로 멀리언, 층마다 스팬드럴) 또는 석재 격자 + 세로 창, 1층 로비 유리
 *      5 단독주택: 벽돌, 듬성듬성한 창 + 1층 방범창, 현관문
 *      6 학교·공공: 크림색, 층마다 긴 띠창, 윗단 색 띠
 *      7 공장·창고: 골강판(세로 골), 위쪽 채광창 띠, 1층 셔터
 *      8 교회: 벽돌, 길쭉한 창
 *      0 그 밖: 칸마다 창
 *  · 창 안쪽 방 (interior mapping): 유리 너머에 벽·바닥·천장·가구가 시점에 따라 입체로 보임 (가까울 때만, 멀면 유리색)
 *  · 정점 속성: aFac = (종류, 층 높이, 칸 너비, 건물마다 난수), aSeg = (이 벽면 시작 u, 벽면 길이, 벽 높이, 바닥에서 띄운 높이), aNum = 아파트 동 번호
 *    uv = (벽 둘레를 따라 m, 벽 아래에서 위로 m) → 창은 벽면마다 정수 개로 맞춰 모서리에서 잘리지 않음
 *  · 정점 색(건물 색)은 벽에만 곱하고 유리·간판·실외기에는 곱하지 않음
 *  · 간판 글자: 실제 상호·상표가 아닌 일반 업종 이름만 (분식·세탁소·약국 …)
 */
import * as THREE from 'three';
import { observedLettering } from './residenceLettering';
import { phLoad } from './replicaBuildings';
import { LOW_OPENINGS } from './residenceSection';
import { HOME_FUNCTIONS, HOME_SETUP, HOME_BODY, HOME_BAYS, HOME_LOBBY, HOME_GLASS, MAPLE_GARDEN } from './residenceFacade';
import { RESOLVED_ESTATE_GLSL } from './resolvedEstatesFacade';
import type { ResidenceSky } from './residenceLight';
import { SKY_FUNCTIONS, SKY_RESPONSE } from './residenceGlass';
import { pbrMaterial, type PbrName } from '../../render/realism';
import { drawSign } from './brands';
import { ROOM_GLSL, ROOMS_UNIFORM, ROOMS_READY, ROOM_TW } from './interiors';

export const FACADE = { GENERIC: 0, APT: 1, VILLA: 2, SHOP: 3, OFFICE: 4, HOUSE: 5, SCHOOL: 6, INDUSTRIAL: 7, CHURCH: 8 } as const;
export type WallMat = 'wallPlaster' | 'wallBrick' | 'wallConcrete';
export interface FacadeChoice { mat: WallMat; fac: [number, number, number, number]; tint: THREE.Color }

const pick = <T,>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length) % xs.length];

// 옥탑은 별도 형상이다. 외벽 높이에서 일괄 3 m를 빼면 표준층이 사라지거나 한 층 더 보인다.
export function apartmentStorey(height: number, levels: number) {
  const pitch = height / levels;
  if (!(pitch >= 2 && pitch <= 5.5)) return 2.85;
  return (height - Math.min(.72, height * .022)) / levels;
}

/** 건물 하나의 외벽: 종류·재질·층 높이·칸 너비·색 */
export function facadeOf(kind: string, h: number, minH: number, levels: number | null, colour: string | null, r: () => number): FacadeChoice {
  const tall = h - minH;
  let style: number, mat: WallMat, fh: number, bw: number, tint: string;
  const apt = kind === 'apartments' || (kind === 'residential' && tall > 18);
  if (apt) {
    style = FACADE.APT; mat = 'wallPlaster'; fh = 2.85; bw = 3.6;
    tint = pick(r, ['#ffffff', '#fbf7f0', '#f6f1e8', '#fffaf3', '#eef0f2', '#f3efe9']);
  } else if (kind === 'villa' || kind === 'residential' || kind === 'apartments') {
    style = FACADE.VILLA; fh = 2.8; bw = 3.4;
    mat = r() < 0.72 ? 'wallBrick' : 'wallPlaster';
    tint = mat === 'wallBrick' ? pick(r, ['#ffffff', '#ffffff', '#efe2d8', '#d9c9bb', '#c8b7a6']) : pick(r, ['#f4ecdd', '#efe6d6', '#f7efe6', '#e9e1d4', '#f2e4dc']);
  } else if (kind === 'retail' || ((kind === 'commercial' || kind === 'office' || kind === 'hotel' || kind === 'hospital') && tall < 24)) {
    style = FACADE.SHOP; fh = 3.5; bw = 4.4;
    const q = r();
    mat = q < 0.5 ? 'wallConcrete' : q < 0.75 ? 'wallBrick' : 'wallPlaster';
    tint = mat === 'wallConcrete' ? pick(r, ['#d9d6d0', '#c9c5be', '#e6e1d8', '#a9a7a3', '#cfc2b2', '#b8b2aa']) : mat === 'wallBrick' ? pick(r, ['#ffffff', '#e8dbd0', '#d2c2b4']) : pick(r, ['#f1eadf', '#e8e4dc', '#f4eee6']);
  } else if (kind === 'commercial' || kind === 'office' || kind === 'hotel' || kind === 'hospital' || kind === 'train_station' || kind === 'government') {
    style = FACADE.OFFICE; mat = 'wallConcrete'; fh = 3.9; bw = 1.6;
    tint = pick(r, ['#d8d6d2', '#c4c2bf', '#e2ddd5', '#b9b6b1']);
  } else if (kind === 'house' || kind === 'detached' || kind === 'semidetached_house' || kind === 'terrace') {
    style = FACADE.HOUSE; fh = 2.9; bw = 3.6;
    mat = r() < 0.7 ? 'wallBrick' : 'wallPlaster';
    tint = mat === 'wallBrick' ? pick(r, ['#ffffff', '#f0e2d6', '#d8c6b6']) : pick(r, ['#efe6d6', '#e8e0cf', '#f3eadc', '#dcd6cc']);
  } else if (kind === 'school' || kind === 'university' || kind === 'kindergarten' || kind === 'college' || kind === 'civic' || kind === 'social' || kind === 'public') {
    style = FACADE.SCHOOL; mat = 'wallPlaster'; fh = 3.6; bw = 3.3;
    tint = pick(r, ['#f3e7cf', '#f1e2c4', '#efe9dc', '#f5ddc8', '#e9e5dc']);
  } else if (kind === 'industrial' || kind === 'warehouse' || kind === 'garage' || kind === 'garages' || kind === 'shed' || kind === 'factory') {
    style = FACADE.INDUSTRIAL; mat = 'wallConcrete'; fh = 5; bw = 6;
    tint = pick(r, ['#e4e6e8', '#d5dade', '#c9d6e0', '#e8e2d6', '#b8c2c8']);
  } else if (kind === 'church' || kind === 'chapel' || kind === 'cathedral') {
    style = FACADE.CHURCH; mat = 'wallBrick'; fh = 4.5; bw = 3.4;
    tint = pick(r, ['#ffffff', '#e6d4c6']);
  } else {
    style = FACADE.GENERIC; fh = 3.1; bw = 3.2;
    const q = r();
    mat = q < 0.55 ? 'wallPlaster' : q < 0.75 ? 'wallBrick' : 'wallConcrete';
    tint = pick(r, ['#ffffff', '#f2ece4', '#e9eef2', '#f6efe6', '#e4e0da']);
  }
  // 층수를 알면 실제 층마다 창 한 줄 (지붕 옥탑·난간 몫은 뺌)
  if (levels && levels > 0 && style === FACADE.APT) {
    fh = apartmentStorey(tall, levels);
  } else if (levels && levels > 0) {
    const roofExtra = 1;
    const ground = style === FACADE.SHOP ? 0.7 : 0; // 상가 1층은 더 높음
    fh = THREE.MathUtils.clamp((tall - roofExtra - ground) / levels, 2.5, 5.5);
  }
  // A multi-storey industrial building is not a single high-bay shed.
  // Preserve the industrial material family and derive the storey count
  // only from the floor record. Do not infer tenants from the openings.
  if (style===FACADE.INDUSTRIAL && kind==='industrial' && levels && levels>=5 &&
      tall>=18 && minH<.5 && (tall-1)/levels>=2.5 && (tall-1)/levels<=5.5)
    bw=3.6;
  let col = new THREE.Color(tint);
  if (colour) { try { col = new THREE.Color(colour).lerp(new THREE.Color('#ffffff'), 0.35); } catch { /* 이상한 색 */ } }
  return { mat, fac: [style, fh, bw, r()], tint: col };
}

/** 건물 이름에서 아파트 동 번호 ("잠실엘스 101동" → 101) — 없으면 0 */
export function dongNumber(name: string | null | undefined) {
  if (!name) return 0;
  const m = name.match(/(\d{3,4})\s*동/) ?? name.match(/(?:^|\s)(\d{3,4})$/);
  return m ? Number(m[1]) : 0;
}

// ── 글자 판: 업종 90칸, 숫자 0~9, 현장 판독 전용 100~127 (8×16, 흰 글자 알파)
//  상호·상표가 아닌 일반 업종 이름만. 0~9칸 = 숫자, 10칸부터 = 업종 이름
export const SIGN_WORDS = [
  '분식', '김밥', '떡볶이', '치킨', '호프', '국밥', '중국집', '횟집', '식당', '한식',
  '고깃집', '삼겹살', '족발', '칼국수', '냉면', '돈까스', '초밥', '술집', '빵집', '떡집',
  '카페', '커피', '아이스크림', '반찬', '정육점', '과일', '야채', '수산', '슈퍼', '편의점',
  '마트', '약국', '내과', '치과', '한의원', '안과', '소아과', '피부과', '정형외과', '이비인후과',
  '동물병원', '병원', '의원', '미용실', '헤어', '네일', '세탁소', '수선', '열쇠', '철물점',
  '부동산', '은행', '우체국', '세무사', '사진관', '인쇄', '카센터', '주유소', '안경', '꽃집',
  '문구', '서점', '휴대폰', '옷가게', '신발', '이불', '가구', '인테리어', '화장품', '전자',
  '자전거', '수학학원', '영어학원', '학원', '피아노', '태권도', '미술학원', '독서실', '노래방', 'PC방',
  '당구장', '헬스', '필라테스', '어린이집', '경로당', '도서관', '주민센터', '파출소', '보건소', '치킨호프',
];
const W = (w: string) => { const i = SIGN_WORDS.indexOf(w); return i < 0 ? -1 : i; };
/** 지도 장소 종류(OSM shop·amenity) → 간판 업종 이름 번호 (-1 = 간판 없음) */
export function wordForKind(kind: string): number {
  const k = kind.startsWith('shop:') ? kind.slice(5) : kind;
  return KIND_WORD.get(k) ?? -1;
}
const KIND_WORD = new Map(Object.entries({
    restaurant: '식당', fast_food: '분식', food_court: '식당', cafe: '카페', bar: '술집', pub: '호프', ice_cream: '아이스크림',
    pharmacy: '약국', hospital: '병원', clinic: '의원', doctors: '의원', dentist: '치과', veterinary: '동물병원',
    bank: '은행', post_office: '우체국', fuel: '주유소', karaoke_box: '노래방', internet_cafe: 'PC방', library: '도서관',
    kindergarten: '어린이집', childcare: '어린이집', police: '파출소', townhall: '주민센터', community_centre: '주민센터', social_facility: '경로당',
    convenience: '편의점', supermarket: '마트', bakery: '빵집', pastry: '빵집', butcher: '정육점', greengrocer: '과일', seafood: '수산',
    hairdresser: '미용실', beauty: '네일', laundry: '세탁소', dry_cleaning: '세탁소', tailor: '수선', locksmith: '열쇠', hardware: '철물점', doityourself: '철물점',
    estate_agent: '부동산', optician: '안경', florist: '꽃집', stationery: '문구', books: '서점', mobile_phone: '휴대폰', telecommunication: '휴대폰',
    clothes: '옷가게', boutique: '옷가게', shoes: '신발', bed: '이불', furniture: '가구', interior_decoration: '인테리어', cosmetics: '화장품',
    electronics: '전자', computer: '전자', bicycle: '자전거', car_repair: '카센터', photo: '사진관', copyshop: '인쇄', alcohol: '술집',
    coffee: '커피', tea: '카페', deli: '반찬', variety_store: '마트', department_store: '마트', mall: '마트', sports: '헬스', fitness_centre: '헬스',
    music: '피아노', art: '미술학원', tutoring: '학원', language_school: '영어학원', school: '학원', dance: '필라테스',
} as Record<string, string>).map(([k, w]) => [k, W(w)] as [string, number]).filter(([, i]) => i >= 0));
let atlas: THREE.CanvasTexture | null = null;
const FONT = (px: number) => `bold ${px}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif`;
/** 업종 이름·숫자 글자 판 (8×16 칸, 한 칸 256×128, 흰 글자 → 알파) */
function signAtlas() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 2048;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const cell = (k: number) => [(k % 8) * 256, Math.floor(k / 8) * 128] as const;
  // 숫자: 칸(256×128)을 벽의 세로로 긴 자리(1.2m × 2m)에 펴므로 가로로 넓혀 그려 둠
  for (let d = 0; d < 10; d++) {
    const [x, y] = cell(d);
    g.font = FONT(118);
    const tw = g.measureText(String(d)).width;
    g.save();
    g.translate(x + 128, y + 68);
    g.scale(200 / tw, 1);
    g.fillText(String(d), 0, 0);
    g.restore();
  }
  SIGN_WORDS.forEach((w, k) => {
    const [x, y] = cell(10 + k);
    g.font = FONT(92);
    const tw = g.measureText(w).width;
    g.save();
    g.translate(x + 128, y + 66);
    g.scale(Math.min(1, 236 / tw), 1);
    g.fillText(w, 0, 0);
    g.restore();
  });
  // Surveyed building text. Keep it out of the generic neighbourhood sign pool.
  for(const [index,value]of Object.entries(observedLettering)){
    const pos=Number(index);
    if(pos<100||pos>=116||!value) continue;
    const [x,y]=cell(pos);
    g.font=FONT(92);
    g.save();
    g.translate(x+128,y+66);
    g.scale(236/g.measureText(value).width,1);
    g.fillText(value,0,0);
    g.restore();
  }
  ['강동중앙도서관','높이제한 2.2M','힐스테이트 청량리 메트로블','종합방재실','MAIN LIBRARY','중앙도서관','ONE BAILEY','온 빛 채','Godeok On Bit Chae','RAEMIAN','GOLDEN LOUNGE','365'].forEach((w,k)=>{
    const [x,y]=cell(116+k);
    g.font=FONT(92);
    const tw=g.measureText(w).width;
    g.save();
    g.translate(x+128,y+66);
    g.scale(236/tw,1);
    g.fillText(w,0,0);
    g.restore();
  });
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.anisotropy = 4;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  return atlas;
}

/**
 * 칸(200m)마다 글자 판 (RGBA 1024×1024, 한 칸 256×64, 4×16 = 64칸) — 칸을 버릴 때 같이 버림
 *  name: 지도 자료의 실제 건물 이름 (흰 글자, 알파만 씀 — 색은 셰이더가)
 *  sign: 실제 가게 간판 그림 통째 (바탕색·아이콘·이름 — 브랜드는 패러디, brands.ts)
 */
export const CHUNK_SLOTS = 64;
export type AtlasItem = { type: 'name' | 'blade'; text: string } | { type: 'sign'; text: string; room?: number; generic?: boolean; blade?: number };
// 상호가 없는 곳은 임의로 상표를 붙이지 않고 업종을 표시한다.
const BOARD: Record<string,[string,string,string]> = {
  '편의점': ['#f3f5f1','#147567','MART'], '약국': ['#fafbf4','#197658','+'],
  '카페': ['#254b43','#f6ebd6','COFFEE'], '빵집': ['#873e23','#fff3d5','BAKERY'],
  '김밥': ['#fcf3e1','#ab391c','분식'], '국밥': ['#372521','#f7e3c5','한식'],
  '세탁소': ['#20609a','#f9faff','CLEAN'], '미용실': ['#342e33','#fbefdb','HAIR'],
  '안경': ['#10294a','#fafafa','OPTICAL'], '꽃집': ['#f9f4e4','#465d3e','FLOWER'],
};
function tradeBoard(g:CanvasRenderingContext2D,x:number,y:number,w:string) {
  const [bg,fg,sub]=BOARD[w];
  g.save();g.translate(x,y);
  g.fillStyle=bg;g.fillRect(0,0,256,64);
  g.fillStyle=fg;g.fillRect(0,58,256,6);
  g.font=FONT(39);g.textAlign='center';g.textBaseline='middle';
  g.fillText(w,104,32,143);
  g.fillRect(181,14,1,32);g.font=FONT(sub==='+'?47:14);g.fillText(sub,217,31,63);
  if(w==='편의점'){g.fillStyle='#efa637';g.fillRect(0,54,256,4);}
  g.restore();
}
export function chunkAtlas(items: AtlasItem[]) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const g = c.getContext('2d')!;
  items.slice(0, CHUNK_SLOTS).forEach((it, k) => {
    const x = (k % 4) * 256, y = Math.floor(k / 4) * 64;
    if (it.type === 'sign') {
      if (it.generic && BOARD[it.text]) tradeBoard(g,x,y,it.text);
      else drawSign(g, x, y, 256, 64, it.text);
      // 이 가게의 방 번호를 칸의 알파에 숨겨 둠 (255 - (번호+1)·4) — 셰이더가 간판 칸 뒤에 맞는 방을 보여 줌
      if (it.room !== undefined && it.room >= 0) {
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = `rgba(0,0,0,${((it.room + 1) * 4) / 255})`;
        g.fillRect(x, y, 256, 64);
        g.globalCompositeOperation = 'source-over';
      }
      return;
    }
    if (it.type === 'blade') {
      g.save();g.translate(x+256,y);g.rotate(Math.PI/2);
      g.fillStyle=BOARD[it.text]?.[0] ?? '#f3f0e4';g.fillRect(0,0,64,256);
      g.fillStyle=BOARD[it.text]?.[1] ?? '#24394a';g.fillRect(5,6,54,7);g.fillRect(5,243,54,7);
      g.textAlign='center';g.textBaseline='middle';
      const step=Math.min(90,211/it.text.length);
      g.font=FONT(Math.min(46,step*.52));
      [...it.text].forEach((c,i)=>{
        g.save();g.translate(32,128+(i-(it.text.length-1)*.5)*step);g.scale(1,1.65);g.fillText(c,0,1);g.restore();
      });
      g.restore();return;
    }
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = FONT(50);
    const tw = g.measureText(it.text).width;
    g.save();
    g.translate(x + 128, y + 34);
    g.scale(Math.min(1, 248 / tw), 1);
    g.fillText(it.text, 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}
const noNames = (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); t.needsUpdate = true; return t; })();

/**  lift = [무채색으로 당길 비율, 밝기 배율] — 회반죽 사진은 누런 베이지라 회색·밝게 당겨 건물 색이 잘 보이게 */
//  names = 이 칸의 건물 이름 글자 판 (nameAtlas) — 칸마다 재질을 따로 만들어 씀 (프로그램은 같음)
type Program='street'|'apartment'|'survey'|'witness'|'deck'|'imun';
/** Each survey shader shares the stone, glass and sky calculations. Keep
 * location-specific branches out of the other sites' GPU programs. */
export function facadeProgram(label:number,style:number):Program {
  if(label < -119.5 && label > -139.5)return 'imun';
  if(label < -21.5 && label > -88.5){
    return label < -80.5?'deck':label < -39.5?'witness':'survey';
  }
  return style===FACADE.APT?'apartment':'street';
}
type Variants={resolve:(program:Program)=>THREE.Material};
const variants=new WeakMap<THREE.Material,Variants>();

/** A surveyed garage, a standard apartment and a shop need different surface
 * logic. Select by face, not by pixel. Keep a single set of vertex attributes.
 * This prevents loading every estate shader when first visiting any district. */
export function facadeGroups(geo:THREE.BufferGeometry,mat:THREE.Material) {
  const factory=variants.get(mat);
  if(!factory||geo.index)return mat;
  const facade=geo.getAttribute('aFac'),text=geo.getAttribute('aTxt');
  if(!facade||!text||facade.count%3)return mat;
  const buckets:Record<Program,number[]>={street:[],apartment:[],survey:[],witness:[],deck:[],imun:[]};
  for(let i=0;i<facade.count;i+=3){
    const p=facadeProgram(text.getX(i),facade.getX(i));
    buckets[p].push(i,i+1,i+2);
  }
  const active=(Object.keys(buckets) as Program[]).filter(k=>buckets[k].length);
  if(!active.length)return mat;
  if(active.length===1)return factory.resolve(active[0]);
  const index=facade.count>65535 ? new Uint32Array(facade.count) : new Uint16Array(facade.count);
  const m=active.map(k=>factory.resolve(k));
  let pos=0;
  for(const [j,k]of active.entries()){
    const list=buckets[k];
    index.set(list,pos);
    geo.addGroup(pos,list.length,j);
    pos+=list.length;
  }
  geo.setIndex(new THREE.BufferAttribute(index,1));
  return m;
}
export function facadeMaterial(name: PbrName, tile: number, lift: [number, number] = [0, 1], names: THREE.Texture | null = null, program:Program='street', sky?:ResidenceSky):THREE.MeshStandardMaterial {
  const m = pbrMaterial(name, tile, { mapFromUv: true, tint: '#ffffff' });
  m.vertexColors = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, rr) => {
    prev.call(m, sh, rr);
    if(program!=='street'){
      const key=program==='apartment'?'ESTATE_APARTMENT':'ESTATE_OBSERVED';
      const mode=program==='apartment'||program==='survey'?'':'#define ESTATE_'+program.toUpperCase()+' 1\n';
      sh.fragmentShader=mode+'#define '+key+' 1\n'+sh.fragmentShader;
    }
    sh.uniforms.uTile = { value: tile };
    sh.uniforms.uLift = { value: new THREE.Vector2(lift[0], lift[1]) };
    sh.uniforms.uRoofs = { value: sky?.texture??noNames };
    sh.uniforms.uRoofSteps = { value: 13 };
    sh.uniforms.uRoofExtent = { value: sky?.extent??new THREE.Vector4(0,0,0,0) };
    sh.uniforms.uGranite = { value: phLoad('granite_tile_03','diff',true) };
    sh.uniforms.uSigns = { value: signAtlas() };
    sh.uniforms.uNames = { value: names ?? noNames };
    sh.uniforms.uRooms = ROOMS_UNIFORM;
    sh.uniforms.uRoomsReady = ROOMS_READY;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFac;\nattribute vec4 aSeg;\nattribute float aNum;\nattribute vec4 aTxt;\nattribute vec4 aHome;\nvarying vec4 vHome;\nvarying vec2 vWall;\nvarying vec4 vFac;\nvarying vec4 vSeg;\nvarying float vNum;\nvarying vec4 vTxt;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n  vWall = uv; vFac = aFac; vSeg = aSeg; vNum = aNum; vTxt = aTxt; vHome = aHome;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
#define NW ${SIGN_WORDS.length}.0
uniform float uTile;
uniform vec2 uLift;
uniform sampler2D uSigns;
uniform sampler2D uNames;
${ROOM_GLSL}
varying vec2 vWall;
varying vec4 vFac;
varying vec4 vSeg;
varying float vNum;
varying vec4 vTxt;  // (이름 칸 번호, 첫 간판 칸 번호, 간판 수, 이름 없는 가게 업종) — 없으면 -1
float fHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
// 부드러운 가장자리 사각형 (화면 픽셀 크기만큼 흐림 → 멀리서도 계단 없이)
//  흐림 폭은 0.15까지만: 칸 경계(fract가 1→0으로 넘어가는 곳)에서 fwidth가 튀어 점선이 생기지 않게
float fRect(vec2 p, vec2 lo, vec2 hi) {
  vec2 w = clamp(fwidth(p) * 0.75, vec2(1e-4), vec2(0.15));
  vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p));
  return a.x * a.y;
}
float fBand(float p, float lo, float hi) { float w = clamp(fwidth(p) * 0.75, 1e-4, 0.15); return smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p)); }
vec2 fwW;      // 벽 좌표(m)가 한 화면 픽셀에 변하는 양 (갈래 밖에서 한 번 구함)
${HOME_FUNCTIONS}
${SKY_FUNCTIONS}
vec3 fSign(float h) {
  h = fract(h * 7.0);
  return h < 0.16 ? vec3(0.62, 0.06, 0.07) : h < 0.30 ? vec3(0.05, 0.22, 0.55) : h < 0.42 ? vec3(0.05, 0.42, 0.22) : h < 0.54 ? vec3(0.85, 0.62, 0.05)
    : h < 0.66 ? vec3(0.92, 0.92, 0.9) : h < 0.78 ? vec3(0.85, 0.32, 0.05) : h < 0.9 ? vec3(0.08, 0.1, 0.25) : vec3(0.45, 0.1, 0.35);
}
// 글자 판 한 칸 (0~9 숫자, 10~99 업종, 100~127 현장 판독) — l = 칸 안 위치 (0~1), 밖이면 0
//  벽 u는 바깥에서 보면 오른쪽→왼쪽으로 늘어나므로 x를 뒤집어 읽음 (안 그러면 글자가 거울에 비친 듯 뒤집힘)
//  세밀도(lod)는 직접 정함: 글자 상자 경계나 if 갈래에서 화면 미분이 튀면 가장 흐린 단계를 골라 상자 테두리가 비치므로

vec2 fBox;     // 지금 글자 상자 크기 (m)
float fText(vec2 l, float k) {
  if (l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0) return 0.0;
  float cx = mod(k, 8.0), cy = floor(k / 8.0);
  float lod = log2(max(max(fwW.x * 256.0 / max(fBox.x, 0.01), fwW.y * 128.0 / max(fBox.y, 0.01)), 1e-3));
  return textureLod(uSigns, vec2((cx + 1.0 - l.x) / 8.0, 1.0 - (cy + 1.0 - l.y) / 16.0), lod).a;
}
// 업종 이름 (번호 0~NW-1)
float fWord(vec2 l, float w) { return fText(l, 10.0 + w); }
// 건물 이름 (칸 글자 판의 slot번, 상자 l 0~1)
float fName(vec2 l, float slot) {
  if (slot < 0.0 || l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0) return 0.0;
  float cx = mod(slot, 4.0), cy = floor(slot / 4.0);
  float lod = log2(max(max(fwW.x * 256.0 / max(fBox.x, 0.01), fwW.y * 64.0 / max(fBox.y, 0.01)), 1e-3));
  return textureLod(uNames, vec2((cx + 1.0 - l.x) / 4.0, 1.0 - (cy + 1.0 - l.y) / 16.0), lod).a;
}
// 가게 간판 그림 (칸 글자 판의 slot번을 l 상자에 통째로)
vec3 fSignImg(vec2 l, float slot) {
  l = clamp(l, vec2(0.004), vec2(0.996));
  float cx = mod(slot, 4.0), cy = floor(slot / 4.0);
  float lod = log2(max(max(fwW.x * 256.0 / max(fBox.x, 0.01), fwW.y * 64.0 / max(fBox.y, 0.01)), 1e-3));
  return textureLod(uNames, vec2((cx + 1.0 - l.x) / 4.0, 1.0 - (cy + 1.0 - l.y) / 16.0), lod).rgb;
}
// 벽면 가운데에 이름 상자 (높이 th, 바닥 y0) — 상자 안 글자 알파 (벽면이 minL보다 짧으면 0)
float fNameAt(float lu, float L, float y, float y0, float th, float minL) {
  if (vTxt.x < 0.0 || L < minL) return 0.0;
  float tw = min(L * 0.86, th * 4.0);   // 이름 칸은 가로:세로 = 4:1
  th = min(th, tw / 4.0);
  fBox = vec2(tw, th);
  return fName(vec2((lu - (L - tw) * 0.5) / tw, (y - y0) / th), vTxt.x);
}
float fTextU(vec2 l, float k) { return fText(vec2(1.0 - l.x, l.y), k); } // 이미 뒤집은 좌표용 (숫자)
// 숫자 n (cnt자리)을 l(0~1) 상자에 (왼쪽부터 큰 자리 — 바깥에서 본 왼쪽 = u가 큰 쪽)
float fDigits(vec2 l, float n, float cnt) {
  if (l.x < 0.0 || l.x > 1.0) return 0.0;
  l.x = 1.0 - l.x;
  float k = floor(l.x * cnt);
  float d = mod(floor(n / pow(10.0, cnt - 1.0 - k) + 0.001), 10.0);
  return fTextU(vec2(fract(l.x * cnt) * 0.9 + 0.05, l.y), d);
}
// 꼭대기 이름판 (흰 판 + 글자): x = 글자, y = 판 — 상가·기타 건물
vec2 fTopPanel(float lu, float L, float y, float top) {
  float nm = fNameAt(lu, L, y, top - 1.95, 1.15, 6.0);
  if (vTxt.x < 0.0 || L < 6.0) return vec2(0.0);
  float panel = fRect(vec2(lu, y), vec2((L - fBox.x) * 0.5 - 0.3, top - 2.1), vec2((L + fBox.x) * 0.5 + 0.3, top - 0.65));
  return vec2(nm, panel);
}
// 커튼·블라인드 (방마다): rgb = 색, a = 가림
vec4 fCurtain(float fx, float fy, float h) {
  if (h < .18) {
    // 창틀을 따라 좌우로 열린 부분과 주름 음영. 먼 거리에는 주름 주파수를 낮춘다.
    float width = .16 + .39 * fract(h*79.);
    float mask = 1. - smoothstep(width-.017,width+.017,min(fx,1.-fx));
    float fine = 1. - smoothstep(.008,.06,fwW.x);
    float folds = 1. - fine * .135 * (1. + cos(fx * 137.));
    return vec4(mix(vec3(.42,.39,.33),vec3(.61,.6,.56),fract(h * 37.)) * folds,.77 * mask);
  }
  if (h < .27) {
    float mask = smoothstep(.25,.28,fy);
    float slat = fBand(fract(fy*17.),.28,1.);
    return vec4(vec3(.47,.5,.5),mask*mix(.4,.69*slat,1.-smoothstep(.025,.14,fwW.y)));
  }
  return vec4(0.);
}
/**
 * 방 안 (interior mapping): 창 칸 뒤에 상자 모양 방이 있다고 보고 시선이 닿는 면(뒷벽·옆벽·바닥·천장)의 색
 *  p = 칸 안 위치 (m, 왼쪽 아래 0), s = 방 (폭, 높이, 깊이), d = 벽 기준 시선 (x 벽 따라, y 위, z 바깥(-면 안쪽))
 *  k = 0 집, 1 가게, 2 사무·교실, 3 필로티 주차장
 */
vec3 fRoom(vec2 p, vec3 s, vec3 d, float h, float k, float ov) {
  d.z = min(d.z, -0.03);
  vec3 o = vec3(clamp(p, vec2(0.01), s.xy - 0.01), 0.0);
  float tx = d.x > 0.0 ? (s.x - o.x) / d.x : (d.x < 0.0 ? -o.x / d.x : 1e5);
  float ty = d.y > 0.0 ? (s.y - o.y) / d.y : (d.y < 0.0 ? -o.y / d.y : 1e5);
  float tz = -s.z / d.z;
  float t = min(tx, min(ty, tz));
  vec3 q = o + d * t;
  float depth = clamp(-q.z / s.z, 0.0, 1.0);
  if (uRoomsReady > 0.5) {
    // 미리 찍어 둔 3D 방 (GTA5·스파이더맨식 interior mapping): 방 가운데 → 교점 방향으로 아틀라스를 읽음
    vec3 n = clamp(vec3(q.x / s.x, q.y / s.y, depth), 0.0, 1.0);
    vec2 rk = RKIND[int(k)];
    float idx = rk.x + min(floor(h * rk.y), rk.y - 1.0);
    if (ov >= 0.0) { idx = ov; for (int i = 0; i < 4; i++) if (ov >= RKIND[i].x && ov < RKIND[i].x + RKIND[i].y) k = float(i); } // 가게 종류에 맞춘 방
    float dist = length(vViewPosition);
    float lod = clamp(log2(max(1.0, ${ROOM_TW.toFixed(1)} * dist / (max(s.x, 1.0) * 700.0))), 0.0, 4.0); // 방 그림 한 장이 화면에서 차지하는 크기로
    vec3 c = roomAtlas(n, idx, k, lod);
    // 모서리 그늘 (방 구석이 살짝 어둡게)
    vec3 e = min(n, 1.0 - n);
    float ex = t == tx ? 1.0 : smoothstep(0.0, 0.1, e.x), ey = t == ty ? 1.0 : smoothstep(0.0, 0.12, e.y), ez = t == tz ? 1.0 : smoothstep(0.0, 0.08, e.z);
    c *= mix(0.72, 1.0, ex * ey * ez);
    float lit2 = k < 0.5 ? (fract(h * 13.1) < 0.4 ? 1.0 : 0.55) : 1.0;
    float ks2 = k < 0.5 ? 0.75 : k < 1.5 ? 1.05 : k < 2.5 ? 0.9 : 1.0;
    return c * lit2 * ks2 * mix(1.0, 0.8, depth);
  }
  vec3 wallC, floorC, ceilC;
  float lit;
  if (k < 0.5) {
    wallC = fract(h * 9.7) < 0.25 ? vec3(0.76, 0.8, 0.78) : mix(vec3(0.8, 0.77, 0.7), vec3(0.88, 0.88, 0.85), fract(h * 3.1));
    floorC = mix(vec3(0.42, 0.3, 0.2), vec3(0.62, 0.5, 0.36), fract(h * 5.3));
    ceilC = vec3(0.9); lit = fract(h * 13.1) < 0.4 ? 1.0 : 0.5;
  } else if (k < 1.5) {
    wallC = mix(vec3(0.86, 0.84, 0.8), fSign(h + 0.3), 0.2);
    floorC = vec3(0.56, 0.54, 0.5); ceilC = vec3(0.9); lit = 0.95;
  } else if (k < 2.5) {
    wallC = vec3(0.84, 0.85, 0.86); floorC = vec3(0.36, 0.38, 0.42); ceilC = vec3(0.92); lit = 0.95;
  } else {
    wallC = vec3(0.52, 0.52, 0.5); floorC = vec3(0.3, 0.3, 0.31); ceilC = vec3(0.44); lit = 0.55;
  }
  vec3 c;
  if (t == tz) {
    // 뒷벽
    c = wallC * 0.92;
    vec2 b = q.xy / s.xy;
    if (k < 0.5) {
      float x0 = 0.1 + 0.3 * fract(h * 3.7);
      c = mix(c, mix(vec3(0.28, 0.22, 0.18), vec3(0.58, 0.52, 0.46), fract(h * 21.0)), step(b.y, 0.3) * step(x0, b.x) * step(b.x, x0 + 0.45)); // 장·소파
      c = mix(c, vec3(0.22, 0.27, 0.32), step(0.55, b.y) * step(b.y, 0.78) * step(0.62, b.x) * step(b.x, 0.84) * step(0.5, fract(h * 17.0))); // 액자·TV
    } else if (k < 1.5) {
      float row = floor(b.y * 4.0), fyr = fract(b.y * 4.0);
      float shelf = step(0.84, fyr) * step(b.y, 0.86);
      float items = step(0.35, fract(b.x * 10.0 + row * 0.37)) * step(fyr, 0.6) * step(b.y, 0.86);
      c = mix(c, fSign(fHash(vec3(floor(b.x * 10.0), row, h))) * 0.9 + 0.08, items * 0.75); // 진열 상품
      c = mix(c, vec3(0.5, 0.46, 0.42), shelf);
    } else if (k < 2.5) {
      c = mix(c, vec3(0.32, 0.34, 0.38), step(b.y, 0.34)); // 칸막이·책상
    } else {
      c = mix(c, vec3(0.7, 0.66, 0.3), step(0.3, b.y) * step(b.y, 0.34)); // 벽 줄
    }
  } else if (t == ty) {
    if (d.y > 0.0) {
      c = ceilC;
      float panel = step(abs(q.x - s.x * 0.5), s.x * 0.2) * step(abs(fract(-q.z / 2.4) - 0.5), 0.16);
      c = mix(c, vec3(1.7, 1.65, 1.5), panel * step(0.6, lit)); // 천장 조명
    } else {
      c = floorC;
      if (k > 2.5) c = mix(c, vec3(0.8, 0.78, 0.7), step(0.93, fract(q.x / 2.5))); // 주차선
    }
  } else {
    c = wallC * 0.78; // 옆벽
  }
  // 낮에 밖에서 보면 집·사무실 안은 바깥보다 어둡다 (가게는 밝게 켜 둠)
  float ks = k < 0.5 ? 0.6 : k < 1.5 ? 1.0 : k < 2.5 ? 0.8 : 1.0;
  return c * lit * ks * mix(1.0, 0.5, depth);
}`)
      .replace('#include <map_fragment>', `
  float glassM = 0.0;   // 유리 (매끈·반사)
  float openM = 0.0;    // 유리 없이 뚫린 곳 (필로티)
  float keepM = 0.0;    // 건물 색을 곱하지 않는 부분 (유리·간판·실외기·문)
  float flatM = 0.0;    // 사진 요철을 없앨 부분
  float metalM = 0.0;
  float shopM = 0.0;    // 가게 유리 (안이 보이게 덜 반사)
  float dullM = 0.0;    // 반사를 줄일 비율 (아파트 창)
  float neighbourAO=0., reflectedBlock=0., innerPane=0.;
  float roomVis = 0.0;  // 방 안이 보이는 정도 (가까울수록)
  float reveal = 1.0;   // 프레임과 창턱 안쪽의 차폐
  float gRoom = -1.0;   // 간판에서 읽은 방 번호 (없으면 -1)
  vec3 roomEmit = vec3(0.0);
  #ifdef USE_MAP
  {
    vec2 W = vWall;
    fwW = fwidth(W);
    float st = floor(vFac.x + 0.5), fh = vFac.y, bw = vFac.z, seed = vFac.w;
    float u0 = vSeg.x, L = max(vSeg.y, 0.01), H = vSeg.z, minH = vSeg.w;
    float lu = clamp(W.x - u0, 0.0, L);
    float y = W.y + minH;                 // 땅에서 높이
    float top = H + minH;
    // 가게 칸은 상층부의 좁은 멀리언과 독립적으로 배치 (buildingFaces.shopBays).
    float sgh = min(top-.03, st == 3.0 ? 4.2 : st == 4.0 ? 5.0 : st == 1.0 ? 4.5 : fh);
    bool shopGround = (vTxt.z > .5 || vTxt.w >= 0. || vTxt.w < -1.5) && minH < .5 && L >= 3.2;
    bool storefront = shopGround && y < sgh;
    float nb = storefront ? clamp(floor(L/5.2+.5),1.,12.) : max(1.0, floor(L / bw + 0.5));
    float cw = L / nb;                    // 칸 너비 (m)
    float bx = lu / L * nb, bi = floor(bx), fx = fract(bx);
    vec3 photo = texture2D(map, W / uTile).rgb;
    photo = mix(photo, vec3(dot(photo, vec3(0.333)) * uLift.y), uLift.x); // 회반죽 사진의 누런 기를 빼고 밝게 (색은 건물 색으로)
    vec3 col = photo;                     // 건물 색이 곱해질 벽
    vec3 over = vec3(0.0);                // 건물 색 없이 그대로 쓸 색
    float overM = 0.0;
    float tiny = step(L, 2.2);            // 아주 짧은 벽면: 창 없음
    float fi, fy;
    // 방 (창 뒤): 위치·크기·종류 (-1 = 없음)
    vec2 rP = vec2(0.0); vec3 rS = vec3(1.0); float rK = -1.0;
    float plinthOn = 0.0;                 // 아래 돌 마감 띠
    // 1층 가게: 상가 건물 + 지도에 가게가 있는 빌라·주택·기타 (상가주택) — 아래 9번 갈래
    if (storefront) st = 9.0;
    ${HOME_SETUP}
    #ifdef ESTATE_OBSERVED
    {
      ${RESOLVED_ESTATE_GLSL}
    }
    #else
    #ifdef ESTATE_APARTMENT
    if (st == 1.0) {
      // 실측 외곽의 짧은 꺾임·장변·후면·측벽은 planApartment와 같은 구분이다.
      fi = floor(y / fh); fy = fract(y / fh);
      bool plaque=lettering==6. && vNum>.5;
      bool endWall = !plaque && (vNum > .5 || (vNum < -.5 && vNum > -1.5));
      bool rear = (vNum < -1.5 && vNum > -2.5) || (plaque && zone>.5 && zone<3.5);
      bool blank = vNum < -2.5;
      bool old = bw < 3.5;
      float storey = fy * fh;
      float edge = min(lu, L - lu);
      float cap = min(.72, max(.15, top * .022));
      float crown = fBand(y, top - cap, top + .2);
      float fine = 1. - smoothstep(.07, .38, max(fwW.x, fwW.y));
      vec3 coat = old ? vec3(.82,.80,.75) : vec3(.82,.835,.83);
      col = mix(photo, coat, .54);
      col *= 1. - .085 * (1. - smoothstep(0., .24, edge));
      plinthOn = 1.;
      ${HOME_BODY}
      if (vTxt.x < -88.5) {
        ${MAPLE_GARDEN}
      } else if (vTxt.x < -10.5) {
        // 메이플자이. 114동 유리 측면, 201동 요철 마감, 마당/도로의 서로 다른 입면.
        bool marker = vTxt.x > -12.5;
        bool glazed = vTxt.x > -11.5;
        bool yard = vTxt.x > -13.5 || vTxt.x < -16.5;
        bool narrow = abs(vTxt.x+15.)<.5;
        bool roadCorner = abs(vTxt.x+16.)<.5;
        bool courtCorner = abs(vTxt.x+17.)<.5;
        bool stair = abs(vTxt.x+18.)<.5;
        bool centerWall = abs(vTxt.x+19.)<.5;
        vec3 ivory = vec3(.685,.693,.724);
        vec3 stone = vec3(.345,.33,.303);
        vec3 slate = vec3(.102,.113,.141);
        float floorY = y/fh;
        float podium = 1.-smoothstep(1.94,2.,floorY);
        float plinth = 1.-smoothstep(6.72,6.75,floorY);
        float joint = fBand(fract(y/1.02),.0,.018);
        vec3 finish = mix(ivory,stone,.91*plinth);
        if(marker) {
          if(glazed) {
            float panel = fBand(fract(lu/L*9.),.023,.977)*fBand(fy,.015,.963);
            col=mix(vec3(.087,.108,.118),vec3(.218,.304,.36),panel);
            col*=1.-.34*fBand(fy,.04,.264);
            glassM=panel*.38;
            dullM=.15;
          } else {
            float fluting=fract(lu/L*12.);
            float relief=.29*fBand(fluting,.015,.415)+.132*fBand(fluting,.027,.109);
            col=finish*(1.-relief*(1.-.88*plinth)-.079*joint);
          }
          float width=glazed ? 3.24 : 3.84, ht=glazed ? 1.89 : 2.14;
          fBox=vec2(width/3.,ht);
          over=glazed ? vec3(.99,.98,.94) : vec3(.012,.022,.037);
          // 측면 모서리의 재투영과 번호 중심을 기준으로 계산한 표고. 두 벽의 원근이 다르다.
          float dm = fDigits(vec2((lu-(glazed?.49:.46)*L)/width+.5,(y-(glazed?23.24:24.81))/ht),floor(vNum+.5),3.);
          overM = dm;
          glassM *= 1.-dm;
        } else if (narrow) {
          col = finish*.85;
        } else {
          float stripe = yard ? step(.5,mod(bi,4.)) * (1.-step(1.5,mod(bi,4.)))
            : 1.-smoothstep(.335,.346,1.-lu/L);
          if(roadCorner) stripe = 1.-step(3.5,bi);
          if(courtCorner) stripe = 1.-step(2.5,bi);
          if(stair) stripe=0.;
          if(centerWall) stripe = step(3.5,bi);
          if(vTxt.x < -19.5) stripe=1.;
          vec2 wp=vec2(fx,fy);
          vec2 lo=yard?vec2(.331,.223):vec2(.131,.163);
          vec2 hi=yard?vec2(.669,.871):vec2(.869,.918);
          if(yard&&stripe>.5) {lo=vec2(.267,.183);hi=vec2(.733,.884);}
          if(stair) {lo=vec2(.415,.312);hi=vec2(.516,.678);}
          if(roadCorner) {
            float inset=mod(bi,3.)<.5?.267:.081;
            lo=vec2(inset,.127);hi=vec2(1.-inset,.832);
          }
          float pane=fRect(wp,lo,hi);
          float mull=1.-fBand(abs(fx-(yard?.467:.536)),.018,1.);
          float frame=fRect(wp,lo-.025,hi+.025);
          vec3 bandColor=roadCorner?vec3(.113,.163,.202):slate;
          col=mix(finish,bandColor,stripe*.91);
          col*=1.-.103*joint-.145*fBand(fy,.025,.053)-.158*fBand(fx,.012,.041);
          if(roadCorner) col*=1.-.21*fBand(fy,.027,.138);
          over=vec3(.017,.026,.036);overM=frame;
          glassM=pane*(1.-mull*.91);
          vec2 e=min(wp-lo,hi-wp)*vec2(cw,fh);
          reveal=(yard?.132:.193)+(yard?.274:.383)*smoothstep(.017,.23,min(e.x,e.y));
          reveal*=.865+.135*smoothstep(.022,.203,e.y);
          rP=vec2(fx*cw,storey);rS=vec3(cw,fh,4.2);rK=0.;
        }
        float door = (!marker && !narrow && !stair) ? fBand(y,.05,3.75)*fBand(fx,.083,.917) : 0.;
        vec3 low=mix(stone,vec3(.011,.014,.016),door);
        low*=1.-.157*joint-.094*fBand(fract(lu/1.346),.01,.037);
        col=mix(col,low,podium);
        col=mix(col,photo,.076);
        glassM*=1.-podium; overM*=1.-podium;
        plinthOn=0.;
      } else if (vTxt.x < -1.5) {
        // 밤고개로 거리뷰 2026-01. aTxt.x = -2 서측 동번호, -3 북측 두 창군, -4 남측 산호색 판넬.
        float s = 1.-lu/L; // 외부에서 보아 왼쪽에서 오른쪽
        bool partial = vTxt.x < -5.5 && vTxt.x > -6.5;
        bool west = vTxt.x > -2.5 || partial;
        bool corner = vTxt.x < -4.5 && vTxt.x > -5.5;
        bool lh = vTxt.x < -6.5;
        bool north = vTxt.x < -2.5 && vTxt.x > -3.5;
        float podium = 1. - smoothstep(lh ? .93 : 1.58,lh ? .98 : 1.64,y/fh);
        float divider = fBand(fy,.0,.165);
        vec3 pale = vec3(.80,.81,.79);
        if (lh) {
          // LH수서 104·105동의 작은 측벽 번호와 밝은 개구부, 남쪽 세로 마감.
          col = mix(photo,vec3(.88,.875,.83),.8);
          if(vTxt.x > -7.5) {
            vec2 wp=vec2(s,fy);
            glassM = fRect(wp,vec2(.238,.36),vec2(.348,.82));
            over = vec3(.091,.093,.096);
            float tw = 3.45, th = 1.86;
            fBox = vec2(tw/3.,th);
            overM = fDigits(vec2((.718-s)*L/tw+.5,(y-5.26*fh)/th),floor(vNum+.5),3.);
            rP=vec2((.353-s)*L,storey); rS=vec3(.12*L,fh,3.8); rK=0.;
          } else {
            float count = floor(L/3.+.5);
            float cell = s*count;
            float pane = fract(cell);
            float mid = fBand(s,.47,.55);
            float rail = fBand(fy,.244,.315);
            float glazing = fRect(vec2(pane,fy),vec2(.096,.075),vec2(.91,.95));
            float accent = fBand(pane,.75,.98)*fBand(fy,.155,.92);
            glassM = glazing*(1.-mid)*(1.-rail)*(1.-accent);
            col=mix(col,vec3(.77,.41,.1),accent);
            col=mix(col,vec3(.74,.36,.27),mid);
            rP=vec2((1.-pane)*3.,storey); rS=vec3(3.,fh,4.5); rK=0.;
          }
          reveal=.62;
        } else if (corner) {
          col=mix(vec3(.61,.219,.203),pale,divider);
          glassM=fRect(vec2(s,fy),vec2(.012,.215),vec2(.625,.94));
          reveal=.49;
        } else if (west) {
          float band = 1. - smoothstep(.736,.744,s);
          float groove = (1.-fBand(fract(fy*4.),.023,.977))*fine;
          col = mix(photo,mix(pale,vec3(.307,.307,.285),band*(1.-divider)),.88)*(1.-.2*groove);
          float opening = fRect(vec2(s,fy),vec2(.735,.40),vec2(.892,.794));
          float frame = fRect(vec2(s,fy),vec2(.724,.358),vec2(.903,.832));
          glassM = opening;
          overM = frame;
          over = vec3(.035,.042,.045);
          rP = vec2((s-.72)*L,storey); rS = vec3(.19*L,fh,2.5); rK=0.;
          reveal = .44;
          float y0 = (floor(top/fh*.45)+.23)*fh;
          float th = fh*.63, tw = min(3.8,L*.4);
          fBox = vec2(tw/3.,th);
          float dm = fDigits(vec2((.265-s)*L/tw+.5,(y-y0)/th),floor(vNum+.5),3.);
          overM = partial ? frame : max(frame,dm);
        } else {
          float wing = north ? (s < .5 ? s : 1.-s) / .4 : s;
          float split = north ? 1. - smoothstep(.986,1.,wing) : 1.;
          float windows = north ? 4. : 8.;
          float unit = fract(wing*windows);
          float panel = fBand(unit,.51,.985)*split*(1.-divider);
          vec3 coral = north ? vec3(.405,.117,.119) : vec3(.64,.188,.192);
          col = mix(photo,mix(pale,coral,panel),.90);
          glassM = fRect(vec2(unit,fy),vec2(.088,.24),vec2(.55,.91))*split;
          float frame = fRect(vec2(unit,fy),vec2(.066,.204),vec2(.58,.944))*split;
          over = vec3(.055,.062,.072); overM=frame;
          rP=vec2(unit*3.,storey); rS=vec3(3.,fh,4.5); rK=0.;
          reveal = .43+.19*smoothstep(.24,.66,fy);
        }
        plinthOn = 0.;
        col = mix(col,lh ? vec3(.29,.281,.255) : vec3(.051,.049,.05),podium);
        glassM *= 1. - podium; overM *= 1. - podium;
      } else if (endWall || blank) {
        // 단지 이름·동번호는 별칭/대장 자료가 있는 경우에만 한 면에 놓는다.
        float inset = fBand(edge, .35, .44);
        col *= 1. - .08 * inset * fine - .048 * fBand(storey, .015, .037) * fine;
        if (endWall) {
          float line = min(2.85, top * .105);
          float y1 = top - max(1.15, .067 * top);
          if(lettering==3.||lettering==5.||lettering==8.){
            line=min(1.56,fh*.58);
            y1=fh*(lettering==5.?1.79:lettering==8.?3.28:faceSet==29.?3.91:2.76)+line*.48;
          }
          float y0 = y1 - line;
          float nameY = vNum > .5 ? y0 - line * .84 : y0;
          float nm = fNameAt(lu,L,y,nameY,line * .75,5.5);
          if(lettering==3.||lettering==5.)nm=0.;
          if(lettering==8.)nm=fNameAt(lu,L,y,top-.275*top,line*1.32,5.5);
          over = lettering==3.?(faceSet==29.?vec3(.095,.076,.061):vec3(.306,.347,.404)):lettering==5.||lettering==8.?vec3(.845,.857,.848):vec3(.095,.136,.17);
          overM = nm;
          if (vNum > .5) {
            float number = floor(vNum + .5);
            float cnt = number >= 1000. ? 4. : number >= 100. ? 3. : number >= 10. ? 2. : 1.;
            float dw = min(line * .64, L * .75 / cnt);
            float tw = dw * cnt;
            fBox = vec2(dw * .9, line);
            float dm = fDigits(vec2((lu - (L - tw) * .5) / tw, (y - y0) / line),number,cnt);
            overM = max(nm, dm);
            if(lettering==2.||lettering==7.){
              float lw=lettering==7.?1.018:.913;
              float lowY=lettering==7.?3.09*fh:faceSet==27.?3.27*fh:1.22*fh;
              fBox=vec2(lw*.9,1.346);
              float low=fDigits(vec2((lu-L*.5)/(lw*cnt)+.5,(y-lowY)/1.346),number,cnt);
              over=mix(over,lettering==7.?vec3(.072,.081,.086):vec3(.857,.837,.817),low);
              overM=max(overM,low);
            }
          }
        }
      } else if (home) {
        ${HOME_BAYS}
      } else {
        // 창턱, 구조벽과 창틀은 미터 단위. 근접 시 buildingKit의 입체 부재와 같은 리듬.
        float left = rear ? .34 : bi < .5 || mod(bi,2.) < .5 ? .20 : .09;
        float right = rear ? .34 : bi > nb-1.5 || mod(bi,2.) > .5 ? .20 : .09;
        float sill = rear ? fh * .34 : old ? fh * .315 : fh * .15;
        float head = fh - (rear ? .40 : .245);
        vec2 p = vec2(fx * cw,storey);
        vec2 lo = vec2(left,sill), hi = vec2(cw - right,head);
        vec2 margin = min(p - lo,hi - p);
        float jamb = min(margin.x,margin.y);
        float win = fRect(p,lo,hi) * (1. - tiny) * step(0.,fi);
        float doubleSash = abs(abs(p.x - .5*(hi.x + lo.x)) - (rear ? 0. : (hi.x-lo.x)*.256));
        float join = 1. - fBand(doubleSash, .027, 10.);
        float strip = rear || old ? 0. : fBand(storey, .98, 1.047);
        float frame = max(max(join, strip), 1. - fBand(jamb,.065,10.)) * win;
        float seal = max(1. - fBand(jamb,.091,10.),1. - fBand(doubleSash,.048,10.)) * win;
        overM = max(frame,seal);
        over = mix(vec3(.055,.068,.075), old ? vec3(.62,.61,.57) : vec3(.45,.48,.49),frame);
        glassM = win * (1. - overM);
        // 상부 깊이와 모서리의 차폐가 유리 반사·실내에도 이어진다.
        float underHead = 1. - smoothstep(.08,.36,hi.y-p.y);
        float bySash = 1. - smoothstep(.04,.14,doubleSash);
        reveal = (1. - .36 * underHead - .13 * bySash) * (.67 + .33 * smoothstep(.03,.23,jamb));
        if (!rear && !old) reveal *= mix(.72,1.,smoothstep(.985,1.065,storey));
        float slab = fBand(storey,.026,.18);
        col *= 1. - .21 * fBand(storey,fh-.17,fh) - .085 * slab;
        col *= 1. - .18 * (1. - smoothstep(.0,.13,abs(jamb))) * fine;
        float pair = mod(bi,2.);
        rP = vec2((rear ? fx : pair + fx) * cw,storey);
        rS = vec3(cw * (rear ? 1. : 2.),fh,rear ? 3.3 : 5.);
        rK = 0.;
      }
      if(plaque){
        float cnt=vNum>=1000.?4.:vNum>=100.?3.:vNum>=10.?2.:1.;
        float panelH=clamp(fh*.119,.254,.365);
        float c=(floor(nb*.5)+.5)*cw, x=lu-c, yy=y-2.*fh-.195;
        float panelW=cnt*panelH*.684;
        float plate=fRect(vec2(x,yy),vec2(-panelW*.5-.122,-.04),vec2(panelW*.5+.122,panelH+.054));
        fBox=vec2(panelH*.635,panelH);
        float letters=fDigits(vec2(x/panelW+.5,yy/panelH),floor(vNum+.5),cnt);
        over=mix(over,mix(vec3(.063,.092,.139),vec3(.935,.921,.889),letters),plate);
        overM=max(overM,plate);glassM*=1.-plate;
      }
      col *= 1. - .27 * crown;
      glassM *= 1. - crown;
      overM *= 1. - crown;
    }
    #else
    if ((st==2. || st==5.) && home) {
      fi=floor(y/fh);fy=fract(y/fh);
      ${LOW_OPENINGS}
    } else if (st == 2.0) {
      // ── 빌라: 1층 필로티 주차장, 위층 창
      fi = floor(y / fh); fy = fract(y / fh);
      plinthOn = 1.0;
      if (fi < 0.5 && fract(seed * 5.0) < 0.75) {
        float hole = fBand(fx, 0.1, 0.9) * fBand(fy, -0.1, 0.88) * (1.0 - tiny);
        openM = hole; plinthOn = 0.0;
        rP = vec2(fx * cw, fy * fh); rS = vec3(cw, fh, 6.0); rK = 3.0;
        // 필로티 위 보 (콘크리트 띠)
        float beam = fBand(fy, 0.88, 1.0) * (1.0 - tiny);
        over = vec3(0.62, 0.61, 0.58); overM = beam;
      } else {
        float h = fHash(vec3(bi, fi, seed * 91.0));
        vec2 lo = vec2(0.22, 0.32), hi = vec2(0.78, 0.82);
        float frame = fRect(vec2(fx, fy), lo - 0.035, hi + 0.035);
        float win = fRect(vec2(fx, fy), lo, hi) * (1.0 - tiny);
        frame *= (1.0 - tiny);
        glassM = win * (1.0 - (1.0 - fBand(fract(fx * 2.0), 0.03, 0.97)) * fBand(fx, lo.x, hi.x));
        over = vec3(0.9, 0.9, 0.88); overM = frame * (1.0 - win) + win * (1.0 - glassM);
        rP = vec2(fx * cw, fy * fh); rS = vec3(cw, fh, 3.5); rK = 0.0;
        // 방범창 (세로 쇠창살)
        if (h > 0.55) { float bars = (1.0 - fBand(fract(fx * 22.0), 0.15, 0.85)) * win; over = mix(over, vec3(0.2, 0.2, 0.2), bars); overM = max(overM, bars); glassM *= 1.0 - bars; }
        // 에어컨 실외기 (창 아래, 흰 상자 + 팬 그릴)
        if (h < 0.3 && fi > 0.5 && length(vViewPosition)>62.) {
          float ac = fRect(vec2(fx, fy), vec2(0.3, 0.04), vec2(0.62, 0.27));
          vec2 c = (vec2(fx, fy) - vec2(0.46, 0.155)) * vec2(1.0, 1.4);
          float fan = 1.0 - smoothstep(0.06, 0.075, length(c));
          over = mix(over, mix(vec3(0.82, 0.82, 0.8), vec3(0.25), fan * 0.8), ac); overM = max(overM, ac);
        }
        col *= 1.0 - 0.2 * fRect(vec2(fx, fy), vec2(lo.x - 0.05, lo.y - 0.08), vec2(hi.x + 0.05, lo.y - 0.035)); // 창턱 그늘
      }
      float cap = fBand(y, top - 0.45, top + 1.0);
      over = mix(over, vec3(0.78, 0.77, 0.74), cap); overM = max(overM, cap);
      // 빌라 이름 (○○빌라·○○하이츠 — 위층 창 위에 칠한 큰 글자)
      float nm = fNameAt(lu, L, y, top - 1.75, 1.1, 7.0);
      float nq = fract(seed * 23.0);
      vec3 nc = nq < 0.45 ? vec3(0.32, 0.2, 0.1) : nq < 0.8 ? vec3(0.1, 0.14, 0.3) : vec3(0.72, 0.56, 0.2);
      over = mix(over, nc, nm); overM = max(overM, nm); glassM *= 1.0 - nm;
    } else if (st == 3.0 && y < sgh) {
      // 골목 후면의 하부 석재, 환기창과 설비 패널. 실제 간판을 건물 전체에 되풀이하지 않는다.
      fi = 0.; fy = y/sgh; plinthOn = 1.;
      vec2 stone = fract(vec2(lu/1.24,y/.56));
      float grout = 1.-fRect(stone,vec2(.004,.009),vec2(.996,.991));
      col = mix(photo,vec3(.59,.57,.53),.52)*(1.-.29*grout);
      float vent = fRect(vec2(fx,fy),vec2(.23,.49),vec2(.77,.75))*(1.-tiny);
      over = vec3(.09,.106,.116)*(.8+.4*step(.6,fract(y*11.))); overM=vent;
    } else if (st == 3.0) {
      // 근린상가 상층부. 실제 업종 자료가 없는 층에 글자를 만들지 않는다.
      plinthOn = 1.0;
      float yy = y - sgh;
      fi = floor(yy / fh) + 1.0; fy = fract(yy / fh);
      float win = fBand(fy, 0.3, 0.86) * fBand(fx, 0.07, 0.93) * (1.0 - tiny);
      float mull = (1.0 - fBand(fract(fx * 3.0), 0.025, 0.975)) * win;
      glassM = win * (1.0 - mull);
      over = vec3(0.55, 0.56, 0.57); overM = mull;
      rP = vec2(fx * cw, fy * fh); rS = vec3(cw, fh, 6.0); rK = 2.0;
      vec2 joint = fract(vec2(lu/1.16,yy/.58));
      float gap = 1.-fRect(joint, vec2(.005,.01),vec2(.995,.99));
      if(seed > .32) col = mix(photo,vec3(.67,.65,.61),.46)*(1.-.26*gap);
      vec2 rim = min(vec2(fx-.07,fy-.3),vec2(.93-fx,.86-fy))*vec2(cw,fh);
      reveal = .63+.37*smoothstep(.015,.24,min(rim.x,rim.y));
      col *= 1.-.16*fBand(fy,.258,.30)*fBand(fx,.06,.94);
      col *= 1.0 - 0.18 * fBand(fy, 0.86, 0.92);
      float cap = fBand(y, top - 0.6, top + 1.0);
      over = mix(over, vec3(0.7, 0.7, 0.68), cap); overM = max(overM, cap);
      // 건물 이름판 (○○빌딩·○○프라자)
      vec2 tp = fTopPanel(lu, L, y, top);
      over = mix(over, vec3(0.95, 0.95, 0.93), tp.y); overM = max(overM, tp.y); glassM *= 1.0 - tp.y;
      over = mix(over, fSign(seed + 0.6) * 0.85, tp.x);
    }
    #endif
    else if (st == 9.0) {
      // 1층 가게. POI가 있는 칸만 업종이나 실제 상호를 사용한다.
      plinthOn = 1.0;
      fi = 0.0; fy = y / sgh;
      float gTop = sgh * 0.69, sb0 = sgh * 0.72, sb1 = sgh * 0.94;
      float door = fBand((fx-.5)*cw,.0,min(1.1,.41*cw));
      float shop = fBand(y, mix(.45,.04,door), gTop) * fBand(fx, 0.03, 0.97) * (1.0 - tiny);
      float mull = (1.0 - fBand(fract(fx * 2.0), 0.02, 0.98)) * shop;
      float jamb = min((min(fx,1.-fx)-.03)*cw,abs(fx-.5)*cw);
      reveal = (.65+.35*smoothstep(.035,.18,jamb)) * (.53+.47*smoothstep(.035,.42,gTop-y));
      glassM = shop * (1.0 - mull); shopM = glassM;
      rP = vec2(fx * cw, y - 0.13); rS = vec3(cw, gTop - 0.13, 5.7); rK = 1.0;
      float sb = fBand(y, sb0, sb1);
      float sw = min(cw*.93,(sb1-sb0)*5.35);
      float sx = (fx-.5)*cw/sw+.5;
      sb *= fBand(sx,.0,1.);
      col=mix(photo,vec3(.142,.148,.154),.79);
      float nS = vTxt.z;   // 이 건물에 들어 있는 (이름 있는) 실제 가게 수
      // 실제 간판은 벽면 가운데 쪽에 고르게 (칸 nb개 중 stp칸마다 하나)
      float kS = -1.0;
      if (nS > 0.5) {
        float m = min(nS, nb), stp = max(1.0, floor(nb / m));
        float b0 = floor((nb - 1.0 - (m - 1.0) * stp) * 0.5), rel = bi - b0;
        // mod()는 GPU에 따라 mod(3,3)≈3 이 되므로 반올림으로 칸 번호를 구하고 차이로 확인
        float k = floor((rel + 0.5) / stp);
        if (rel > -0.5 && abs(rel - k * stp) < 0.5 && k < m - 0.5) kS = k;
      }
      if (kS >= 0.0) {
        // 실제 간판: 가게 이름 (브랜드는 패러디 이름·아이콘) 그림을 칸 너비에 맞춰
        fBox = vec2(sw, sb1 - sb0);
        vec3 si = fSignImg(vec2(sx, (y - sb0) / (sb1 - sb0)), vTxt.y + kS);
        over = mix(vec3(0.15, 0.15, 0.16), si, sb); overM = max(sb, mull);
      } else if(nS < .5 && bi == floor((nb-1.)*.5) && vTxt.w>=0.) {
        // 아틀라스가 꽉 찼을 때에도 선택한 한 칸에만 업종을 그린다.
        float hs = fHash(vec3(bi, 3.0, seed * 37.0));
        vec3 sc = fSign(hs);
        float th = (sb1 - sb0) * 0.72, tw = min(cw * 0.84, th * 3.0);
        float word = vTxt.w;
        fBox = vec2(tw, th);
        float letters = fWord(vec2((fx * cw - (cw - tw) * 0.5) / tw, (y - (sb0 + sb1) * 0.5 + th * 0.5) / th), word) * sb;
        vec3 lc = dot(sc, vec3(0.33)) > 0.5 ? vec3(0.08, 0.08, 0.1) : vec3(0.97, 0.96, 0.9);
        over = mix(vec3(0.15, 0.15, 0.16), mix(sc, lc, letters), sb); overM = max(sb, mull);
      } else {
        over = vec3(.075,.086,.093); overM=mull;
      }
      // 한 점포가 여러 칸을 쓰면 같은 업종의 방을 보여 준다. 먼 거리에는 아틀라스 재조회가 없다.
      if(nS>.5 && glassM>.01 && length(vViewPosition)<95.) {
        float sl=vTxt.y+(kS>=0.?kS:min(nS-1.,floor(bi*nS/nb)));
        float ra=textureLod(uNames,vec2((mod(sl,4.)+.5)/4.,1.-(floor(sl/4.)+.5)/16.),0.).a;
        gRoom=clamp(floor((1.-ra)*255./4.+.5)-1.,-1.,23.);
      }
      // 문틀·시선 유도 띠, 비어 있는 칸은 불투명한 상인방.
      float rim = (fBand(y,sb0-.055,sb0)+fBand(y,sb1,sb1+.046))*fBand(sx,0.,1.)*step(-.5,kS);
      float decal=fBand(y,1.18,1.245)*glassM*.54;
      over=mix(over,vec3(.82,.84,.81),decal); overM=max(overM,decal); glassM*=1.-decal;
      plinthOn *= 1.-door;
      over = mix(over, vec3(0.55, 0.56, 0.58), rim); overM = max(overM, rim);
    }
    #ifndef ESTATE_APARTMENT
    else if (st == 4.0) {
      // ── 사무·큰 상업: 유리 커튼월 / 석재 격자
      fi = floor(y / fh); fy = fract(y / fh);
      bool stone = fract(seed * 11.0) < 0.35;
      if (y < 5.0) {
        float lob = fBand(y, 0.1, 4.7) * fBand(fx, 0.04, 0.96);
        glassM = lob; shopM = lob * 0.6;
        rP = vec2(mod(bx, 3.0) * cw, y - 0.1); rS = vec3(cw * 3.0, 4.6, 10.0); rK = 2.0;
      } else if (stone) {
        float win = fRect(vec2(fx, fy), vec2(0.18, 0.18), vec2(0.82, 0.92));
        glassM = win;
        col *= 1.0 - 0.25 * fRect(vec2(fx, fy), vec2(0.14, 0.14), vec2(0.86, 0.18));
        vec2 edge = min(vec2(fx-.18,fy-.18),vec2(.82-fx,.92-fy))*vec2(cw,fh);
        reveal = .58+.42*smoothstep(.02,.24,min(edge.x,edge.y));
        float joint = 1. - fRect(fract(vec2(bx,fy*4.)),vec2(.008,.01),vec2(.992,.99));
        col *= 1. - joint*.22;
        rP = vec2(fx * cw, fy * fh); rS = vec3(cw, fh, 6.0); rK = 2.0;
      } else {
        float edge = min(fx,1.-fx)*cw;
        float mull = 1. - fBand(edge,.039,10.);   // 수직 멀리언
        float span = fBand(fy,.0,.2);              // 층 사이 스팬드럴
        float gasket = (1.-fBand(edge,.064,10.))*(1.-mull);
        over = mix(vec3(.23,.265,.28),vec3(.069,.1,.119),span * (1.-mull)); overM = max(mull, span);
        reveal = (1.-gasket*.58) * (.61+.39*smoothstep(.04,.18,edge)) * (.65+.35*smoothstep(.0,.12,1.-fy));
        glassM = (1.0 - mull) * (1.0 - span);
        metalM = overM;
        rP = vec2(mod(bx, 3.0) * cw, fy * fh); rS = vec3(cw * 3.0, fh, 9.0); rK = 2.0;
      }
      float cap = fBand(y, top - 1.2, top + 1.0);
      over = mix(over, vec3(0.55, 0.56, 0.58), cap); overM = max(overM, cap); glassM *= 1.0 - cap;
      // 빌딩 이름 (긴 벽면, 꼭대기 아래 은색 글자)
      float th = clamp(L * 0.08, 1.2, 3.5);
      float nm = fNameAt(lu, L, y, top - 1.4 - th, th, 12.0);
      over = mix(over, vec3(0.93, 0.94, 0.96), nm); overM = max(overM, nm); glassM *= 1.0 - nm; metalM = max(metalM, nm * 0.5);
    } else if (st == 5.0) {
      // ── 단독주택
      fi = floor(y / fh); fy = fract(y / fh);
      plinthOn = 1.0;
      float h = fHash(vec3(bi, fi, seed * 17.0));
      float has = step(0.35, h) * (1.0 - tiny);
      vec2 lo = vec2(0.26, 0.36), hi = vec2(0.74, 0.8);
      float win = fRect(vec2(fx, fy), lo, hi) * has;
      float frame = fRect(vec2(fx, fy), lo - 0.04, hi + 0.04) * has;
      glassM = win;
      over = vec3(0.88, 0.88, 0.86); overM = frame * (1.0 - win);
      rP = vec2(fx * cw, fy * fh); rS = vec3(cw, fh, 3.5); rK = 0.0;
      if (fi < 0.5) { float bars = (1.0 - fBand(fract(fx * 20.0), 0.15, 0.85)) * win; over = mix(over, vec3(0.18), bars); overM = max(overM, bars); glassM *= 1.0 - bars; }
      // 현관문 (벽면 하나에 하나쯤)
      if (fi < 0.5 && bi == floor(fract(seed * 3.0) * nb) && h < 0.35 && L > 4.0) {
        float door = fRect(vec2(fx, fy), vec2(0.32, 0.0), vec2(0.68, 0.78));
        over = mix(over, vec3(0.32, 0.22, 0.16), door); overM = max(overM, door); glassM *= 1.0 - door;
      }
      float cap = fBand(y, top - 0.4, top + 1.0);
      over = mix(over, vec3(0.74, 0.73, 0.7), cap); overM = max(overM, cap);
    } else if (st == 6.0) {
      // ── 학교·공공: 긴 띠창
      fi = floor(y / fh); fy = fract(y / fh);
      float win = fBand(fy, 0.32, 0.86) * fBand(fx, 0.06, 0.94) * (1.0 - tiny);
      float mull = (1.0 - fBand(fract(fx * 2.0), 0.03, 0.97)) * win;
      glassM = win * (1.0 - mull);
      over = vec3(0.86, 0.87, 0.88); overM = mull;
      rP = vec2(mod(bx, 3.0) * cw, fy * fh); rS = vec3(cw * 3.0, fh, 7.0); rK = 2.0;
      col *= 1.0 - 0.2 * fBand(fy, 0.86, 0.92);
      float band = fBand(y, top - (vTxt.x >= 0.0 ? 2.0 : 1.0), top + 1.0);
      over = mix(over, fSign(seed + 0.11) * 0.8, band); overM = max(overM, band); glassM *= 1.0 - band;
      // 학교 이름 (띠 안 흰 글자)
      float nm = fNameAt(lu, L, y, top - 1.85, 1.4, 14.0);
      over = mix(over, vec3(0.97, 0.96, 0.92), nm); overM = max(overM, nm);
    } else if (st == 7.0 && bw < 4.) {
      // High-rise work floors. Recessed continuous glazing, structural
      // spandrels and mullions are a material estimate, not surveyed windows.
      fi=floor(y/fh);
      fy=fract(y/fh);
      vec2 q=vec2(fx*cw,fy*fh);
      float base=fi<.5 ? .47 : .88;
      float jamb=min(q.x,cw-q.x);
      float transom=min(q.y-base,fh-.56-q.y);
      float jamb2=abs(q.x-.5*cw);
      float awning=abs(q.y-(fh-1.08));
      float extent=fBand(y,0.,top-1.02)*(1.-tiny);
      float recess=fBand(jamb,.127,cw)*fBand(transom,.0,fh)*extent;
      float frame=fBand(jamb,.199,cw)*fBand(jamb2,.044,cw)*fBand(awning,.041,fh)*fBand(transom,.067,fh);
      float joint=fBand(q.y,.04,.062)+fBand(jamb,.051,.075);
      float trim=fBand(q.y,fh-.465,fh-.196)*extent;
      col=mix(photo,vec3(.67,.71,.75),.44)*(1.-.24*joint);
      col=mix(col,vec3(.18,.228,.25),trim*.58);
      col*=1.-.24*fBand(q.y,fh-.2,fh-.06)*extent;
      over=vec3(.075,.097,.118);overM=recess*(1.-frame);
      glassM=recess*frame;
      reveal=.62+.38*smoothstep(.08,.32,min(jamb,transom));
      metalM=.24;
      rP=q;rS=vec3(cw,fh,5.8);rK=1.;
      plinthOn=1.;
    } else if (st == 7.0) {
      // ── 공장·창고: 골강판 + 위쪽 채광창 + 1층 셔터
      fi = floor(y / fh); fy = fract(y / fh);
      col = mix(photo, vec3(0.8), 0.75) * (0.86 + 0.14 * smoothstep(0.2, 0.5, abs(fract(lu * 4.0) - 0.5) * 2.0));
      metalM = 0.35;
      float clere = fBand(y, top - 2.4, top - 1.3) * fBand(fx, 0.08, 0.92) * step(4.0, H) * (1.0 - tiny);
      glassM = clere;
      if (fHash(vec3(bi, 7.0, seed * 29.0)) < 0.3 && L > 5.0) {
        float sh = fRect(vec2(fx, y), vec2(0.18, 0.0), vec2(0.82, 3.8));
        over = vec3(0.58, 0.6, 0.6) * (0.85 + 0.15 * step(0.5, fract(y * 6.0))); overM = sh;
      }
      vec2 tp = fTopPanel(lu, L, y, top);
      over = mix(over, vec3(0.95, 0.95, 0.93), tp.y); overM = max(overM, tp.y); glassM *= 1.0 - tp.y;
      over = mix(over, vec3(0.1, 0.2, 0.45), tp.x);
    } else if (st == 8.0 && vTxt.x < -20.5) {
      // 나루터로 신반포중앙교회. 정면 개구부와 표기는 거리뷰로 확인한 입체 부재가 맡는다.
      fi = floor(y/fh); fy = fract(y/fh);
    } else if (st == 8.0) {
      // ── 교회: 길쭉한 창
      fi = floor(y / fh); fy = fract(y / fh);
      float win = fRect(vec2(fx, fy), vec2(0.4, 0.15), vec2(0.6, 0.85)) * (1.0 - tiny);
      glassM = win;
      // 교회 이름 (입구 위) + 꼭대기 십자가
      float nm = fNameAt(lu, L, y, min(fh, top - 2.0) * 0.72, 0.8, 6.0);
      over = mix(over, vec3(0.2, 0.18, 0.18), nm); overM = max(overM, nm); glassM *= 1.0 - nm;
      if (vTxt.x >= 0.0 && L >= 6.0 && H > 6.0) {
        float c0 = L * 0.5;
        float crs = max(fRect(vec2(lu, y), vec2(c0 - 0.14, top - 3.2), vec2(c0 + 0.14, top - 0.3)), fRect(vec2(lu, y), vec2(c0 - 0.7, top - 2.3), vec2(c0 + 0.7, top - 2.02)));
        over = mix(over, vec3(0.9, 0.9, 0.9), crs); overM = max(overM, crs); glassM *= 1.0 - crs;
      }
    } else {
      // ── 그 밖: 칸마다 창
      fi = floor(y / 3.1); fy = fract(y / 3.1);
      bool ground = y < 3.1;
      vec2 lo = ground ? vec2(0.1, 0.14) : vec2(0.18, 0.28);
      vec2 hi = ground ? vec2(0.9, 0.82) : vec2(0.82, 0.80);
      glassM = fRect(vec2(fx, fy), lo, hi) * (1.0 - tiny);
      rP = vec2(fx * cw, fy * 3.1); rS = vec3(cw, 3.1, 4.0); rK = 0.0;
      vec2 tp = fTopPanel(lu, L, y, top);
      over = mix(over, vec3(0.95, 0.95, 0.93), tp.y); overM = max(overM, tp.y); glassM *= 1.0 - tp.y;
      over = mix(over, vec3(0.12, 0.14, 0.2), tp.x);
    }
    #endif
    #endif
    // 비 자국·때: 꼭대기에서 흘러내린 세로 얼룩 + 창 아래 얼룩 (유리 빌딩·가게 1층 빼고)
    if (st != 4.0 && st != 9.0) {
      float n1 = 0.5 + 0.5 * sin(lu * 0.9 + seed * 40.0) * sin(lu * 2.3 + seed * 13.0);
      float len = 2.0 + 5.0 * fHash(vec3(floor(lu * 0.7), 5.0, seed));
      float drip = smoothstep(0.6, 0.98, n1) * smoothstep(top - len, top - 0.4, y);
      col *= 1.0 - 0.11 * drip;
      if (st == 2.0 || st == 5.0) {
        float grey = dot(col,vec3(.28,.59,.13));
        if (seed>.47) col = mix(col,vec3(grey*1.26),.84);
      }
      if (st != 1.0) {
        float under = smoothstep(0.2, 0.4, fx) * (1.0 - smoothstep(0.6, 0.8, fx)) * smoothstep(0.0, 0.3, 0.3 - fy) * (0.6 + 0.4 * sin(lu * 7.0 + seed * 5.0));
        col *= 1.0 - 0.06 * under * step(0.5, fi);
      }
    }
    // 아래 돌 마감 띠 (0.45m, 화강석 느낌)
    ${HOME_LOBBY}
    float plinth = plinthOn * fBand(y, -1.0, 0.45) * (1.0 - openM);
    over = mix(over, vec3(0.34, 0.33, 0.32) * (0.9 + 0.2 * fHash(vec3(floor(lu * 1.5), 1.0, seed))), plinth);
    overM = max(overM, plinth); glassM *= 1.0 - plinth;
    // 유리 색 (건물마다 조금씩: 회청·청록·회색, 사무 건물은 더 진하게)
    float gh2 = home?hUnit(3.*faceKey+bi,fi,seed*.667):fHash(vec3(bi + floor(u0), fi, seed * 71.0));
    vec3 tone = st == 4.0 ? (fract(seed * 19.0) < 0.3 ? vec3(0.16, 0.24, 0.28) : fract(seed * 19.0) < 0.6 ? vec3(0.2, 0.23, 0.27) : fract(seed * 19.0) < 0.8 ? vec3(0.24, 0.2, 0.16) : vec3(0.12, 0.17, 0.3))
      : st == 1.0 ? vec3(.115,.183,.208) : vec3(.16,.213,.246);
    if (st == 1.0) dullM = 0.55;                                   // 아파트 창은 덜 번들거리게 (사무 유리처럼 보이지 않게)
    vec3 glass = mix(tone * .47, tone, smoothstep(.0, .9, fy));
    glass *= st == 4. ? .89+.22*gh2 : .74+.42*gh2;
    // 창 안쪽 방: 가까울 때만 (멀면 유리 색)
    float dist = length(vViewPosition);
    float near = 1.0 - smoothstep(48.,116.,dist);
    if (rK >= 0.0 && near > 0.0 && (glassM > 0.01 || openM > 0.01)) {
      vec3 Nv = normalize(vNormal);
      vec3 pv = -vViewPosition;
      vec3 dp1 = dFdx(pv), dp2 = dFdy(pv);
      vec2 du1 = dFdx(W), du2 = dFdy(W);
      vec3 dp2p = cross(dp2, Nv), dp1p = cross(Nv, dp1);
      vec3 Tv = dp2p * du1.x + dp1p * du2.x;
      vec3 Bv = dp2p * du1.y + dp1p * du2.y;
      if (dot(Tv, Tv) > 1e-12 && dot(Bv, Bv) > 1e-12) {
        Tv = normalize(Tv); Bv = normalize(Bv);
        vec3 V = normalize(pv);
        vec3 d = vec3(dot(V, Tv), dot(V, Bv), dot(V, Nv));
        if(depthM>.001)glassShift=through*depthM*near;
        float rh = fHash(vec3(floor(bx * cw / rS.x)+floor(u0), fi, seed * 113.0));
        vec3 rc = fRoom(rP, rS, d, rh, rK, gRoom);
        // 얼마나 들여다보이나: 필로티(유리 없음) 1, 집·가게 0.8, 사무 빌딩 색 유리는 반사가 세서 0.4 + 유리 색이 입혀짐
        float vis = near * (rK > 2.5 ? 1.0 : st == 4.0 ? 0.4 : 0.78);
        if (rK < 2.5) vis *= mix(0.3, 1.0, smoothstep(0.12, 0.65, -d.z)); // 유리를 비스듬히 보면 안보다 반사가 보임 (프레넬)
        if (st == 4.0) rc *= mix(vec3(1.0), tone * 3.0, 0.6);
        if(st == 9.0) rc *= vec3(.86,.83,.78);
        if(st == 4.0) vis *= .64+.36*gh2;
        glass = mix(glass, rc, vis);
        vec3 refl = mix(tone*.82,vec3(.32,.39,.45),fy);
        glass = mix(glass, refl, (rK > 2.5 ? 0. : .13 + .31 * (1. - smoothstep(.12, .65, -d.z))) * near);
        roomVis = vis;
        roomEmit = rc * vis * (rK > 0.5 && rK < 1.5 ? 0.3 : 0.15) * max(glassM, openM);
      }
    }
    // 커튼·블라인드 (방마다)
    vec4 cu = fCurtain(fx+glassShift.x/cw,fy+glassShift.y/fh,rK == 0. ? gh2 : 1.);
    if(!home)glass = mix(glass, cu.rgb, cu.a * revealGlass);
    ${HOME_GLASS}
    glass = mix(glass, vec3(0.58, 0.52, 0.44) * (0.8 + 0.4 * gh2), shopM * 0.25 * (1.0 - roomVis)); // 먼 가게 (밝은 실내 느낌)
    // 땅 가까이 때·얼룩 (아래가 조금 어둡게), 칸마다 아주 조금 다른 밝기
    col *= (0.82 + 0.18 * smoothstep(0.0, 1.4, y)) * (0.96 + 0.08 * fHash(vec3(bi, 1.0, seed)));
    ${SKY_RESPONSE}
    if(home && glassM>.01 && openM<.02){
      // The visible glazing is set behind the structural opening. At a
      // grazing angle it is the return, not more reflected sky, that is seen.
      innerPane=glassM;
      if(hAperture.z>0.){
        vec2 behind=vec2(fx*cw,fy*fh)+through*depthM;
        vec2 rim=min(behind-hAperture.xy,hAperture.zw-behind);
        float gap=min(rim.x,rim.y);
        float px=max(.004,max(fwW.x,fwW.y));
        float part=(1.-smoothstep(.005-px,.005+px,gap))*(1.-smoothstep(43.,101.,dist));
        vec3 edge=mix(accent,vec3(.28,.285,.272),.55);
        edge*=.38+.48*smoothstep(.0,.11,-gap);
        glass=mix(glass,edge,part);
        roomEmit*=1.-part;
        innerPane*=1.-part;
        reflectedBlock=max(reflectedBlock,part*glassM);
      }
    }
    glass *= reveal;
    roomEmit *= reveal;
    vec3 fc = mix(col, over, overM);
    fc = mix(fc, glass, max(glassM, openM));
    keepM = max(overM, max(glassM, openM));
    flatM = keepM;
    diffuseColor.rgb *= fc;
  }
  #endif
`)
      .replace('#include <color_fragment>', `
  #if defined( USE_COLOR_ALPHA )
    diffuseColor *= vColor;
  #elif defined( USE_COLOR )
    diffuseColor.rgb *= mix(vColor.rgb, vec3(1.0), keepM);   // .rgb: three r187 은 vColor 가 늘 vec4 (r180 vec3 에서도 같음) — render-core 2026-12-14
  #endif`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.06, glassM * (1.0 - shopM * 0.5));\n  roughnessFactor = mix(roughnessFactor, 0.45, metalM);\n  roughnessFactor = mix(roughnessFactor, 1.0, openM);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(metalnessFactor, 0.55, glassM * (1.0 - shopM * 0.6) * (1.0 - dullM * 0.8) * (1.0 - roomVis * 0.5));\n  metalnessFactor = mix(metalnessFactor, 0.5, metalM);\n  metalnessFactor *= 1.0 - openM;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mix(normal, nonPerturbedNormal, flatM));')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= 1. - .71 * neighbourAO;
  reflectedLight.indirectSpecular *= (1. - .37 * neighbourAO) * (1. - .68 * reflectedBlock) * (1. - .51 * innerPane);
`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += roomEmit; // 방 안은 바깥 해와 상관없이 보이게 (실내 조명)');
  };
  m.customProgramCacheKey = () => 'seoulFacadeResidence7-'+program;
  if(program==='street'){
    const extra=new Map<Program,THREE.Material>();
    variants.set(m,{resolve(k){
      if(k==='street')return m;
      let other=extra.get(k);
      if(!other){
        other=facadeMaterial(name,tile,lift,names,k,sky);
        extra.set(k,other);
      }
      return other;
    }});
    m.addEventListener('dispose',()=>{for(const other of extra.values())other.dispose();extra.clear();});
  }
  return m;
}
