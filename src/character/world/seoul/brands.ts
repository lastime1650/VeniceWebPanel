/**
 * 실제 간판 (실험실 maplab에서 먼저): 지도에 있는 가게 이름을 그대로 쓰되, 프랜차이즈·대기업 브랜드는 살짝 바꾼 패러디로
 *  · 이름: 한두 글자를 바꿈 (삼성 → 삼상 / SAMSANG, LG → 헬지 / HellG, 스타벅스 → 스타벅수 …)
 *  · 아이콘: 진짜 로고를 베끼지 않고, 색감만 비슷한 단순한 도형(원·둥근 네모·별·막대)을 직접 그림
 *  · 동네 개인 가게 이름(○○식당, ○○부동산 …)은 지도 그대로
 */

import { drawLogoSign, drawAutoLogoSign, preloadLogos } from './signLogos';
import { BRAND_LIST } from './brandList';
preloadLogos(BRAND_LIST.filter((b) => b.logo).map((b) => b.logo!));

export type IconShape = 'circle' | 'rsq' | 'star' | 'ring' | 'diamond' | 'bars' | 'ellipse' | 'leaf' | 'cup' | 'drop';
export interface Icon { s: IconShape; c: string; c2?: string; ch?: string; cc?: string }
export interface Brand { text: string; sub?: string; bg: string; fg: string; icon?: Icon; stripe?: string; logo?: string; kind?: string; gen?: boolean }

// [비교할 이름(소문자·띄어쓰기 없음) 정규식, 패러디] — 위에서부터 먼저 맞는 것 (구체적인 것을 먼저)
const B: [RegExp, Brand][] = [
  // ── 편의점
  [/^gs25|^지에스25/, { text: 'GS52', sub: '지에스52', bg: '#0b74c4', fg: '#ffffff', icon: { s: 'rsq', c: '#43c6e8', ch: '52', cc: '#0b3f73' } }],
  [/^cu(?![a-z])|^씨유/, { text: 'CV', sub: '씨브이', bg: '#6c2c91', fg: '#ffffff', icon: { s: 'circle', c: '#9bd13c', ch: 'cv', cc: '#3d1655' }, stripe: '#9bd13c' }],
  [/세븐일레븐|^7-?eleven|^7eleven/, { text: '세븐일레본', sub: '7-ELEVAN', bg: '#ffffff', fg: '#0a7a3c', icon: { s: 'bars', c: '#f47b20', c2: '#0a7a3c', ch: '7', cc: '#e1251b' }, stripe: '#f47b20' }],
  [/이마트24|^emart24/, { text: '이마투24', bg: '#ffd400', fg: '#2b2b2b', icon: { s: 'circle', c: '#2b2b2b', ch: 'e', cc: '#ffd400' } }],
  [/미니스톱|ministop/, { text: '미니스탑', bg: '#0b3d91', fg: '#ffffff', icon: { s: 'rsq', c: '#ffd400', ch: 'M', cc: '#0b3d91' } }],
  [/gs더프레시|gs슈퍼|gsthefresh/, { text: 'GS더프래시', bg: '#0a8f4a', fg: '#ffffff', icon: { s: 'leaf', c: '#bde05a' } }],
  [/롯데슈퍼/, { text: '롯떼슈퍼', bg: '#e60012', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'L', cc: '#e60012' } }],
  // ── 카페
  [/스타벅스|starbucks/, { text: '스타벅수', sub: 'STARBUGS COFFEE', bg: '#0f5b3a', fg: '#ffffff', icon: { s: 'ring', c: '#ffffff', c2: '#0f5b3a', ch: '★', cc: '#ffffff' } }],
  [/투썸|twosome/, { text: '투썸플레이수', sub: 'TWOSUM PLACE', bg: '#1a1a1a', fg: '#ffffff', icon: { s: 'rsq', c: '#d71a3a', ch: 't', cc: '#ffffff' } }],
  [/이디야|ediya/, { text: '이디아커피', sub: 'EDIA COFFEE', bg: '#1b2c6b', fg: '#ffffff', icon: { s: 'cup', c: '#ffffff' } }],
  [/메가(mgc)?커피|메가엠지씨|megacoffee|megamgc/, { text: '메가코피', sub: 'MEGA COFFY', bg: '#f6c90e', fg: '#3a2a16', icon: { s: 'circle', c: '#3a2a16', ch: 'M', cc: '#f6c90e' } }],
  [/빽다방/, { text: '빽다빵', bg: '#ffd800', fg: '#1d3b8b', icon: { s: 'rsq', c: '#1d3b8b', ch: '빽', cc: '#ffd800' } }],
  [/컴포즈|compose/, { text: '컴포조커피', bg: '#ffcc00', fg: '#222222', icon: { s: 'cup', c: '#222222' } }],
  [/할리스|hollys/, { text: '헐리스커피', sub: "HOLLY'Z", bg: '#b5121b', fg: '#ffffff', icon: { s: 'cup', c: '#ffffff' } }],
  [/커피빈|coffeebean/, { text: '커피빙', sub: 'THE COFFEE BIN', bg: '#4b2e83', fg: '#ffffff', icon: { s: 'drop', c: '#c9a0dc' } }],
  [/엔제리너스|angelinus/, { text: '엔젤리너수', bg: '#5a3825', fg: '#f2e3c6', icon: { s: 'circle', c: '#f2e3c6', ch: 'A', cc: '#5a3825' } }],
  [/파스쿠찌|pascucci/, { text: '파스쿠치', bg: '#8b1d2c', fg: '#ffffff', icon: { s: 'cup', c: '#ffffff' } }],
  [/폴바셋|paulbassett/, { text: '폴바샛', bg: '#111111', fg: '#ffffff' }],
  [/더벤티|theventi/, { text: '더밴티', bg: '#4a2c82', fg: '#ffffff', icon: { s: 'cup', c: '#ffffff' } }],
  [/바나프레소|banapresso/, { text: '바나프래소', bg: '#ffffff', fg: '#111111', icon: { s: 'circle', c: '#111111', ch: 'b', cc: '#ffffff' } }],
  [/공차|gongcha/, { text: '궁차', sub: 'GUNG CHA', bg: '#8e1b2b', fg: '#ffffff', icon: { s: 'cup', c: '#ffffff' } }],
  // ── 빵·디저트
  [/파리바게뜨|파리바게트|parisbaguette/, { text: '파리바게또', sub: 'PARIS BAGUETTO', bg: '#0d2a6e', fg: '#ffffff', icon: { s: 'ellipse', c: '#ffffff', ch: 'P', cc: '#0d2a6e' } }],
  [/뚜레쥬르|touslesjours/, { text: '뚜레쥬루', bg: '#0c6b3f', fg: '#ffffff', icon: { s: 'leaf', c: '#c7e59a' } }],
  [/던킨|dunkin/, { text: '덩킨', sub: "DUNKEN'", bg: '#ff6e1b', fg: '#ffffff', icon: { s: 'ring', c: '#e0157a', c2: '#ff6e1b' } }],
  [/배스킨라빈스|베스킨라빈스|baskin/, { text: '배스킹라빈스', sub: '32', bg: '#e0457b', fg: '#ffffff', icon: { s: 'circle', c: '#1f4fa3', ch: '32', cc: '#ffffff' } }],
  [/크리스피|krispy/, { text: '크리스파도넛', bg: '#0b6b3a', fg: '#ffffff', icon: { s: 'ring', c: '#d71a3a', c2: '#0b6b3a' } }],
  // ── 패스트푸드
  [/맥도날드|mcdonald/, { text: '맥도널두', sub: "McDONUT'S", bg: '#d71920', fg: '#ffffff', icon: { s: 'rsq', c: '#ffc72c', ch: 'Md', cc: '#d71920' } }],
  [/버거킹|burgerking/, { text: '버거퀸', sub: 'BURGER QUEEN', bg: '#f5ebdc', fg: '#d62300', icon: { s: 'ellipse', c: '#ff8732', ch: 'BQ', cc: '#7a2a00' } }],
  [/롯데리아|lotteria/, { text: '롯떼리아', bg: '#e4002b', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'L', cc: '#e4002b' } }],
  [/^kfc|케이에프씨/, { text: 'KFG', sub: '케이에프지', bg: '#a3080c', fg: '#ffffff', icon: { s: 'rsq', c: '#ffffff', ch: 'K', cc: '#a3080c' } }],
  [/맘스터치|momstouch/, { text: '맘스터취', bg: '#e60012', fg: '#ffffff', icon: { s: 'circle', c: '#ffd400', ch: 'M', cc: '#e60012' } }],
  [/써브웨이|서브웨이|subway/, { text: '써브왜이', sub: 'SUBWHY', bg: '#008c15', fg: '#ffc600', icon: { s: 'diamond', c: '#ffc600' } }],
  [/프랭크버거/, { text: '프랭코버거', bg: '#1a1a1a', fg: '#ffd400' }],
  [/노브랜드버거/, { text: '노브랜두버거', bg: '#ffd400', fg: '#1a1a1a' }],
  [/쉐이크쉑|shakeshack/, { text: '쉐이크쉨', bg: '#1a1a1a', fg: '#8fd14f', icon: { s: 'leaf', c: '#8fd14f' } }],
  // ── 치킨·피자·식당
  [/^bbq|비비큐/, { text: 'BBG치킨', bg: '#c8102e', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'B', cc: '#c8102e' } }],
  [/^bhc|비에이치씨/, { text: 'BHG치킨', bg: '#ffd400', fg: '#c8102e', icon: { s: 'star', c: '#c8102e' } }],
  [/교촌|kyochon/, { text: '교천치킨', bg: '#2a2a2a', fg: '#f0c070', icon: { s: 'diamond', c: '#f0c070' } }],
  [/굽네/, { text: '굽내치킨', bg: '#b4121b', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: '굽', cc: '#b4121b' } }],
  [/네네치킨/, { text: '녜녜치킨', bg: '#ffd400', fg: '#1f5f2f', icon: { s: 'circle', c: '#1f5f2f', ch: 'n', cc: '#ffd400' } }],
  [/페리카나/, { text: '패리카나', bg: '#e4002b', fg: '#ffffff' }],
  [/처갓집/, { text: '처갇집양념치킨', bg: '#e60012', fg: '#ffffff' }],
  [/호식이/, { text: '호싴이두마리치킨', bg: '#f39800', fg: '#ffffff' }],
  [/60계/, { text: '61계치킨', bg: '#1a1a1a', fg: '#ffd400' }],
  [/푸라닭/, { text: '프라닭', bg: '#111111', fg: '#ffffff' }],
  [/깐부치킨/, { text: '깡부치킨', bg: '#0a2a5c', fg: '#ffffff' }],
  [/자담치킨/, { text: '자당치킨', bg: '#1a6b3a', fg: '#ffffff' }],
  [/도미노|domino/, { text: '도미나피자', bg: '#006491', fg: '#ffffff', icon: { s: 'diamond', c: '#e31837', c2: '#ffffff' } }],
  [/피자헛|pizzahut/, { text: '피자헡', bg: '#c8102e', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'P', cc: '#c8102e' } }],
  [/파파존스|papajohn/, { text: '파파좀스', bg: '#0b6b3a', fg: '#ffffff' }],
  [/피자스쿨/, { text: '피자수쿨', bg: '#ffd400', fg: '#c8102e' }],
  [/김밥천국/, { text: '김밥전국', bg: '#ffd400', fg: '#c8102e' }],
  [/싸다김밥/, { text: '싸요김밥', bg: '#e60012', fg: '#ffffff' }],
  [/^김가네/, { text: '김가내김밥', bg: '#ffffff', fg: '#1d4ea8' }],
  [/본죽/, { text: '본쭉', bg: '#6b3e26', fg: '#ffffff', icon: { s: 'cup', c: '#f2e3c6' } }],
  [/본도시락/, { text: '본도시랔', bg: '#6b3e26', fg: '#ffffff' }],
  [/한솥/, { text: '한솟도시락', bg: '#f39800', fg: '#ffffff' }],
  [/이삭토스트/, { text: '이삭토수트', bg: '#ffcc00', fg: '#5a3a1a' }],
  [/홍콩반점/, { text: '홍꽁반점', bg: '#c8102e', fg: '#ffd400' }],
  [/새마을식당/, { text: '새마울식당', bg: '#1f3f8f', fg: '#ffffff' }],
  [/투다리/, { text: '투다라', bg: '#e60012', fg: '#ffffff' }],
  [/아비꼬/, { text: '아비코', bg: '#f39800', fg: '#ffffff' }],
  [/명륜진사갈비/, { text: '명륜진샤갈비', bg: '#1a1a1a', fg: '#f0c070' }],
  [/하남돼지집/, { text: '하남돼지칩', bg: '#c8102e', fg: '#ffffff' }],
  [/등촌샤브/, { text: '등천샤브칼국수', bg: '#0b6b3a', fg: '#ffffff' }],
  // ── 은행·금융
  [/국민은행|^kb국민|kbstar/, { text: 'KP국먼은행', bg: '#ffbc00', fg: '#4f4f4f', icon: { s: 'star', c: '#4f4f4f' } }],
  [/신한은행|shinhan/, { text: '신환은행', bg: '#0046ff', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'S', cc: '#0046ff' } }],
  [/우리은행|wooribank/, { text: '우리은헹', bg: '#0067ac', fg: '#ffffff', icon: { s: 'ring', c: '#5ac8fa', c2: '#0067ac' } }],
  [/하나은행|keb하나|hanabank/, { text: '하냐은행', bg: '#008485', fg: '#ffffff', icon: { s: 'leaf', c: '#e8473b' } }],
  [/농협|^nh(?![a-z])/, { text: 'NH놉협', bg: '#0b7a3e', fg: '#ffffff', icon: { s: 'leaf', c: '#ffd400' } }],
  [/기업은행|^ibk/, { text: 'IBG기엄은행', bg: '#0047ab', fg: '#ffffff' }],
  [/새마을금고|^mg새마을/, { text: 'MG새마울금고', bg: '#0b5aa6', fg: '#ffffff' }],
  [/sc제일|sc은행/, { text: 'SG제알은행', bg: '#0b6b3a', fg: '#ffffff' }],
  [/우체국/, { text: '우채국', bg: '#e4002b', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: '우', cc: '#e4002b' } }],
  // ── 전자·통신
  [/^삼성(전자|디지털|스토어|프라자)|samsung/, { text: '삼상', sub: 'SAMSANG', bg: '#1428a0', fg: '#ffffff', icon: { s: 'ellipse', c: '#ffffff', ch: 'SS', cc: '#1428a0' } }],
  [/lgu\+|유플러스/, { text: '헬지U+', sub: 'HellG U+', bg: '#e6007e', fg: '#ffffff' }],
  [/엘지|^lg(?![a-z])/, { text: '헬지', sub: 'HellG', bg: '#a50034', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'H', cc: '#a50034' } }],
  [/^skt|sk텔레콤|t월드|tworld/, { text: 'T왈드', sub: 'SG텔레콤', bg: '#ea002c', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'T', cc: '#ea002c' } }],
  [/^kt(?![a-z])/, { text: 'KG플라자', bg: '#ed1c24', fg: '#ffffff' }],
  [/하이마트|^himart/, { text: '하이마투', bg: '#e60012', fg: '#ffffff' }],
  [/^애플스토어|^apple(store)?$|^apple잠실|^apple가로수길|^apple명동|^apple여의도|^apple강남/, { text: '애풀', bg: '#f5f5f7', fg: '#1d1d1f' }],
  // ── 화장품·생활·옷
  [/올리브영|oliveyoung|^olive/, { text: '올리브엉', sub: 'OLIVE YUNG', bg: '#9acd32', fg: '#ffffff', icon: { s: 'leaf', c: '#ffffff' } }],
  [/다이소|daiso/, { text: '다이쏘', sub: 'DAISSO', bg: '#e60012', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: 'D', cc: '#e60012' } }],
  [/이니스프리|innisfree/, { text: '이니스프라', bg: '#0e7c3a', fg: '#ffffff', icon: { s: 'leaf', c: '#bde05a' } }],
  [/아리따움/, { text: '아리따운', bg: '#ffffff', fg: '#8a1538' }],
  [/더페이스샵|thefaceshop/, { text: '더페이수샵', bg: '#ffffff', fg: '#1a6b3a' }],
  [/^미샤|missha/, { text: '미사', bg: '#e6007e', fg: '#ffffff' }],
  [/토니모리/, { text: '토니머리', bg: '#ffffff', fg: '#e6007e' }],
  [/유니클로|uniqlo/, { text: '유니크로', sub: 'UNIKLO', bg: '#e60012', fg: '#ffffff' }],
  [/^zara/, { text: 'ZERA', bg: '#111111', fg: '#ffffff' }],
  [/^h&m/, { text: 'H&N', bg: '#e60012', fg: '#ffffff' }],
  [/나이키|^nike/, { text: '나이크', sub: 'NAIK', bg: '#111111', fg: '#ffffff' }],
  [/아디다스|adidas/, { text: '아디다수', bg: '#111111', fg: '#ffffff', icon: { s: 'bars', c: '#ffffff', c2: '#ffffff' } }],
  [/크린토피아/, { text: '크린토파아', bg: '#0b5aa6', fg: '#ffffff', icon: { s: 'drop', c: '#7fd3f7' } }],
  [/온누리약국/, { text: '온누라약국', bg: '#0b7a3e', fg: '#ffffff', icon: { s: 'circle', c: '#ffffff', ch: '약', cc: '#0b7a3e' } }],
  // ── 미용실 체인
  [/준오헤어/, { text: '준우헤어', bg: '#111111', fg: '#ffffff' }],
  [/리안헤어/, { text: '리앙헤어', bg: '#ffffff', fg: '#111111' }],
  [/박승철헤어/, { text: '박승찰헤어스튜디오', bg: '#111111', fg: '#ffffff' }],
  [/이철헤어/, { text: '이찰헤어커커', bg: '#ffffff', fg: '#c8102e' }],
  [/블루클럽/, { text: '블루클랍', bg: '#0b3d91', fg: '#ffffff' }],
  [/차홍/, { text: '차훙룸', bg: '#111111', fg: '#ffffff' }],
  [/약손명가/, { text: '약손명카', bg: '#5a2a7a', fg: '#ffffff' }],
  // ── 마트·백화점·극장·주유소
  [/^이마트|^e-?mart/, { text: '이마투', sub: 'e-MARTT', bg: '#ffd400', fg: '#2b2b2b', icon: { s: 'circle', c: '#2b2b2b', ch: 'e', cc: '#ffd400' } }],
  [/홈플러스|homeplus/, { text: '홈플라스', bg: '#e2001a', fg: '#ffffff' }],
  [/^롯데마트|^lottemart/, { text: '롯떼마트', bg: '#e60012', fg: '#ffffff' }],
  [/^롯데시네마/, { text: '롯떼시네마', bg: '#e60012', fg: '#ffffff' }],
  [/^롯데백화점/, { text: '롯떼백화점', bg: '#e60012', fg: '#ffffff' }],
  [/^현대백화점/, { text: '현데백화점', bg: '#0b6b3a', fg: '#ffffff' }],
  [/^신세계(백화점|$)|^shinsegae/, { text: '신새계', bg: '#1a1a1a', fg: '#ffffff' }],
  [/노브랜드|nobrand/, { text: '노브랜두', bg: '#ffd400', fg: '#1a1a1a' }],
  [/코스트코|costco/, { text: '코스트꼬', bg: '#005daa', fg: '#e31837' }],
  [/^cgv/, { text: 'CGB', sub: '씨지비', bg: '#e71a0f', fg: '#ffffff' }],
  [/메가박스|megabox/, { text: '메가박수', bg: '#352263', fg: '#ffffff' }],
  [/sk에너지|sk주유소|skenergy/, { text: 'SG에너지', bg: '#ea002c', fg: '#ffffff', icon: { s: 'leaf', c: '#f47b20' } }],
  [/gs칼텍스|gscaltex/, { text: 'GS칼택스', bg: '#0b8a8a', fg: '#ffffff' }],
  [/s-?oil|에쓰오일|에스오일/, { text: 'S-OYL', bg: '#ffd400', fg: '#e31837', icon: { s: 'drop', c: '#e31837' } }],
  [/현대오일뱅크/, { text: '현데오일뱅크', bg: '#0b4ea2', fg: '#ffffff' }],
  [/^스타필드/, { text: '스타필두', bg: '#1a1a1a', fg: '#ffffff' }],
];

/**
 * 건물·가게 이름 속 브랜드 낱말만 살짝 바꿈 (건물 이름: 롯데월드타워 → 롯떼월드타워, LG트윈타워 → HellG트윈타워, 래미안 → 래미얀 …)
 *  동네 이름과 겹치는 낱말(삼성동·현대약국 …)은 건드리지 않게 뒤에 붙는 말을 따짐
 */
const SWAPS: [RegExp, string][] = [
  [/롯데/g, '롯떼'], [/LOTTE/gi, 'LOTTTE'],
  [/삼성(?!동|로|역|중|초|고|교|천)/g, '삼상'], [/SAMSUNG/gi, 'SAMSANG'],
  [/엘지/g, '헬지'], [/\bLG(?![a-z])/g, 'HellG'],
  [/\bSK(?=[가-힣A-Z\s]|$)/g, 'SG'], [/\bKT(?=[가-힣A-Z\s]|$)/g, 'KG'], [/\bCJ(?=[가-힣A-Z\s]|$)/g, 'CG'],
  [/현대(?=(백화점|자동차|건설|해상|카드|캐피탈|아이파크|홈쇼핑|오일|모비스|그룹|빌딩|타워|프리미엄|힐스테이트|엔지니어링|산업개발|아울렛))/g, '현데'],
  [/신세계/g, '신새계'], [/포스코/g, '포수코'], [/한화/g, '한와'], [/두산(?!동|로|역)/g, '두샨'], [/카카오/g, '카카우'], [/네이버/g, '네이바'], [/쿠팡/g, '쿠펑'],
  // 아파트 브랜드
  [/래미안/g, '래미얀'], [/자이(?=[\s가-힣]|$)/g, '쟈이'], [/힐스테이트/g, '힐스테잇'], [/푸르지오/g, '푸르지우'], [/아이파크/g, '아이파쿠'],
  [/e편한세상|이편한세상/g, 'e편한새상'], [/캐슬/g, '캐쓸'], [/더샵/g, '더샾'], [/센트레빌/g, '센트래빌'], [/꿈에그린/g, '꿈애그린'],
  [/베르디움/g, '베르디욤'], [/위브/g, '위부'], [/데시앙/g, '데시안'], [/스위첸/g, '스위천'], [/하늘채/g, '하늘체'], [/리슈빌/g, '리슈벨'],
  [/트리마제/g, '트리마재'], [/아크로/g, '아크러'], [/디에이치/g, '디애이치'], [/써밋/g, '써및'], [/한양수자인/g, '한양수쟈인'], [/우방아이유쉘/g, '우방아이유셸'],
];
/** 동네 가게 간판 글자: 지점 이름(○○점·○○역점)과 괄호는 빼고, 브랜드 낱말은 패러디 */
export function signText(name: string) {
  let t = name.replace(/\s*[(（].*?[)）]\s*/g, ' ').trim();
  t = t.replace(/\s+[^\s]{1,10}(점|지점|본점|직영점)$/u, '').trim();
  return parodyText(t || name);
}
export function parodyText(s: string) {
  let t = s;
  for (const [re, to] of SWAPS) t = t.replace(re, to);
  return t;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s·.,'’()\-_/]/g, '');
/** 브랜드면 패러디, 아니면 null */
export function parody(name: string): Brand | null {
  const n = norm(name);
  for (const [re, b] of B) if (re.test(n)) return b;
  return genBrand(name);
}

// ── 지도 브랜드 1천여 개 (brandList.ts, 자동 생성 패러디 이름)
const GN = (s: string) => s.toLowerCase().replace(/[\s·.,'’&()\-_/!:]/g, '');
const genCache = new Map<string, Brand | null>();
function genBrand(name: string): Brand | null {
  let hit = genCache.get(name);
  if (hit !== undefined) return hit;
  const n = GN(name);
  hit = null;
  for (const e of BRAND_LIST) {
    if (!n.startsWith(e.k)) continue;
    const nx = n.charAt(e.k.length);
    if (/[a-z]$/.test(e.k) && /[a-z]/.test(nx)) continue;   // cu → cute 같은 것은 아님
    const [bg, fg] = catColors(e.kind + ' ' + name, hash(e.k));
    hit = { text: e.text, bg, fg, logo: e.logo, kind: e.kind, gen: true };
    break;
  }
  if (genCache.size > 4000) genCache.clear();
  genCache.set(name, hit);
  return hit;
}

/** 업종별 흔한 간판 색 [바탕, 글자] (이름마다 하나 고름) */
function catColors(k: string, h: number): [string, string] {
  const P: [RegExp, [string, string][]][] = [
    [/치킨|통닭|chicken/, [['#d7161e', '#ffffff'], ['#ffcc00', '#c4161c'], ['#f26b1d', '#ffffff'], ['#1a1a1a', '#ffcc00']]],
    [/cafe|커피|카페|coffee|다방|티/, [['#3b2a20', '#f3e7d3'], ['#0b5d3b', '#ffffff'], ['#111111', '#ffffff'], ['#ffffff', '#3b2a20'], ['#f6c90e', '#2b2b2b']]],
    [/hair|헤어|미용|beauty|네일|에스테틱|살롱/, [['#111111', '#ffffff'], ['#ffffff', '#111111'], ['#1a1a1a', '#d4af6a'], ['#e9e2d8', '#3a2e26']]],
    [/bank|은행|금고|증권|보험/, [['#0b3d91', '#ffffff'], ['#ffffff', '#0b3d91'], ['#0a6e3c', '#ffffff'], ['#13294b', '#f2c200']]],
    [/pharmacy|약국|clinic|의원|병원|치과|한의원|dentist|doctors/, [['#ffffff', '#0a7a3c'], ['#0a7a3c', '#ffffff'], ['#ffffff', '#1a4f9c'], ['#1a4f9c', '#ffffff']]],
    [/restaurant|fast_food|식당|국밥|김밥|분식|떡볶이|칼국수|마라|갈비|고기|족발|곱창|짬뽕|반점|피자|버거|도시락/, [['#c8102e', '#ffffff'], ['#ffd400', '#1a1a1a'], ['#f39800', '#ffffff'], ['#1a1a1a', '#ffd400'], ['#ffffff', '#c8102e']]],
    [/convenience|supermarket|마트|슈퍼|편의점/, [['#0a8f4a', '#ffffff'], ['#0b74c4', '#ffffff'], ['#e60012', '#ffffff']]],
    [/school|학원|교습|어학|태권도|피아노/, [['#13294b', '#ffffff'], ['#1e88e5', '#ffffff'], ['#ffffff', '#13294b']]],
    [/fuel|주유|오일|gas/, [['#ffffff', '#c8102e'], ['#0b3d91', '#ffffff']]],
  ];
  for (const [re, cs] of P) if (re.test(k)) return cs[h % cs.length];
  return LOCAL[h % LOCAL.length];
}

// 동네 가게 간판 색 (업종마다 흔한 색 + 이름마다 조금씩)
const LOCAL: [string, string][] = [
  ['#c8102e', '#ffffff'], ['#0b3d91', '#ffffff'], ['#0b6b3a', '#ffffff'], ['#ffd400', '#1a1a1a'], ['#ffffff', '#1a1a1a'],
  ['#1a1a1a', '#ffd400'], ['#f39800', '#ffffff'], ['#5a2a7a', '#ffffff'], ['#0b8a8a', '#ffffff'], ['#ffffff', '#c8102e'],
];
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

const FONT = (px: number) => `bold ${px}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif`;
function fitText(g: CanvasRenderingContext2D, t: string, cx: number, cy: number, maxW: number, px: number) {
  g.font = FONT(px);
  const w = g.measureText(t).width;
  g.save();
  g.translate(cx, cy);
  g.scale(Math.min(1, maxW / w), 1);
  g.fillText(t, 0, 0);
  g.restore();
}
function drawIcon(g: CanvasRenderingContext2D, ic: Icon, x: number, y: number, s: number) {
  const cx = x + s / 2, cy = y + s / 2, r = s * 0.42;
  g.save();
  g.fillStyle = ic.c;
  g.strokeStyle = ic.c;
  switch (ic.s) {
    case 'circle': g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); break;
    case 'ellipse': g.beginPath(); g.ellipse(cx, cy, r * 1.15, r * 0.7, -0.25, 0, Math.PI * 2); g.fill(); break;
    case 'rsq': { const q = r * 0.3; g.beginPath(); g.roundRect(cx - r, cy - r, r * 2, r * 2, q); g.fill(); break; }
    case 'ring': g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.fillStyle = ic.c2 ?? '#000'; g.beginPath(); g.arc(cx, cy, r * 0.72, 0, Math.PI * 2); g.fill(); break;
    case 'diamond': g.beginPath(); g.moveTo(cx, cy - r); g.lineTo(cx + r, cy); g.lineTo(cx, cy + r); g.lineTo(cx - r, cy); g.closePath(); g.fill(); break;
    case 'star': {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
      g.closePath(); g.fill(); break;
    }
    case 'bars': { const h = (r * 2) / 3; g.fillRect(cx - r, cy - r, r * 2, h * 0.8); g.fillStyle = ic.c2 ?? ic.c; g.fillRect(cx - r, cy - r + h, r * 2, h * 0.8); g.fillStyle = ic.c; g.fillRect(cx - r, cy - r + h * 2, r * 2, h * 0.8); break; }
    case 'leaf': g.beginPath(); g.ellipse(cx, cy, r * 0.55, r, 0.6, 0, Math.PI * 2); g.fill(); break;
    case 'cup': g.fillRect(cx - r * 0.6, cy - r * 0.5, r * 1.2, r * 1.2); g.lineWidth = r * 0.22; g.beginPath(); g.arc(cx + r * 0.65, cy + r * 0.05, r * 0.3, -1.4, 1.4); g.stroke(); g.fillRect(cx - r * 0.75, cy - r * 0.7, r * 1.5, r * 0.18); break;
    case 'drop': g.beginPath(); g.moveTo(cx, cy - r); g.quadraticCurveTo(cx + r, cy + r * 0.2, cx, cy + r); g.quadraticCurveTo(cx - r, cy + r * 0.2, cx, cy - r); g.fill(); break;
  }
  if (ic.ch) { g.fillStyle = ic.cc ?? '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fitText(g, ic.ch, cx, cy + 1, r * 1.5, Math.round(r * (ic.ch.length > 1 ? 0.95 : 1.3))); }
  g.restore();
}

/**
 * 간판 한 칸 그리기 (x,y,w,h 상자에): 바탕색 + (브랜드면 아이콘) + 이름
 *  브랜드면 패러디 이름·색·아이콘, 아니면 지도 이름 그대로 + 이름마다 정한 색
 */
export function drawSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, name: string) {
  const b = parody(name);
  if (b && drawLogoSign(g, x, y, w, h, b.text)) return;                        // 진짜 로고 + 손으로 정한 글자 바꾸기
  if (b?.logo && drawAutoLogoSign(g, x, y, w, h, b.logo, b.text, b.bg)) return; // 진짜 로고 + 자동으로 살짝 바꾸기
  const shown = b ? b.text : signText(name);
  const hs = hash(name);
  const [bg, fg] = b ? [b.bg, b.fg] : catColors(name, hs);
  // 간판 양식 (한국 거리 흔한 셋): 0 뒤에서 빛나는 라이트박스, 1 어두운 판 위 입체 채널 글자, 2 흰 판 + 색 글자·띠
  const style = b && !b.gen ? 0 : hs % 3;
  g.save();
  let tcol = fg;
  let panel = bg;
  if (style === 1) {
    panel = ['#26272b', '#3a3634', '#4a4d52', '#2d3a33'][hs % 4];
    g.fillStyle = panel; g.fillRect(x, y, w, h);
    tcol = lum(bg) > 0.25 && lum(bg) < 0.9 ? bg : lum(fg) > 0.25 ? fg : '#ffffff';
  } else if (style === 2 && bg !== '#ffffff') {
    panel = '#f7f6f2';
    g.fillStyle = panel; g.fillRect(x, y, w, h);
    g.fillStyle = bg; g.fillRect(x, y + h - h * 0.14, w, h * 0.14);
    tcol = lum(bg) < 0.6 ? bg : lum(fg) < 0.6 ? fg : '#1a1a1a';
  } else {
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, shade(bg, -0.1)); gr.addColorStop(0.45, shade(bg, 0.08)); gr.addColorStop(1, shade(bg, -0.14));
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    if (b?.stripe) { g.fillStyle = b.stripe; g.fillRect(x, y + h - h * 0.12, w, h * 0.12); }
  }
  // 글자와 바탕 대비가 모자라면 흰색·검정으로
  if (Math.abs(lum(tcol) - lum(panel)) < 0.35) tcol = lum(panel) > 0.5 ? '#1a1a1a' : '#ffffff';
  // 알루미늄 틀 (위아래)
  g.fillStyle = 'rgba(200,200,205,0.9)'; g.fillRect(x, y, w, 2); g.fillRect(x, y + h - 2, w, 2);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 2, w, 1); g.fillRect(x, y + h - 3, w, 1);
  let tx = x + 6, tw = w - 12;
  if (b?.icon) { const s = h - 8; drawIcon(g, b.icon, x + 5, y + 4, s); tx += s + 4; tw -= s + 4; }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const put = (t: string, cy: number, px: number) => {
    if (style === 1) { g.fillStyle = 'rgba(0,0,0,0.55)'; fitText(g, t, tx + tw / 2 + 1.5, cy + 2, tw, px); g.fillStyle = shade(tcol, -0.35); fitText(g, t, tx + tw / 2 + 0.7, cy + 1, tw, px); }
    g.fillStyle = tcol; fitText(g, t, tx + tw / 2, cy, tw, px);
  };
  if (b?.sub && h >= 48) {
    put(shown, y + h * 0.4, Math.round(h * 0.5));
    g.globalAlpha = 0.85;
    put(b.sub, y + h * 0.8, Math.round(h * 0.2));
  } else {
    put(shown, y + h * (style === 2 ? 0.46 : 0.54), Math.round(h * 0.62));
  }
  g.restore();
}
/** 밝기 0~1 (#rrggbb / rgb()) */
function lum(c: string) {
  const m = c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : (c.match(/\d+/g) || ['0', '0', '0']).slice(0, 3).map(Number);
  return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255;
}
/** 색을 밝게(+)·어둡게(-) */
function shade(c: string, k: number) {
  const m = c.match(/^#(..)(..)(..)$/); if (!m) return c;
  const f = (v: string) => Math.max(0, Math.min(255, Math.round(parseInt(v, 16) + (k > 0 ? (255 - parseInt(v, 16)) * k : parseInt(v, 16) * k))));
  return `rgb(${f(m[1])},${f(m[2])},${f(m[3])})`;
}
