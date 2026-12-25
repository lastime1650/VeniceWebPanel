/**
 * 국어의 로마자 표기법 (2000, 도로 표지판에 쓰는 것) 간단판
 *  · 받침+ㅇ 연음, ㄴ+ㄹ/ㄹ+ㄴ → ll, 받침 ㄱ·ㄷ·ㅂ + ㄴ·ㅁ → ng·n·m, ㅇ/ㅁ/ㄱ… + ㄹ → n (종로 Jongno → 표지판은 Jong-ro)
 *  · 표지판 규칙: 행정·길 이름 끝 '로·길·동·구·시·읍·면·리'는 붙임표로 나눔 (종로 → Jong-ro, 역삼동 → Yeoksam-dong), '역' → Sta.
 */
const INI = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const VOW = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
// 받침 대표음 (0 없음)
const FIN = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
// 연음될 때 다음 글자 첫소리로 가는 받침 소리 (ㅇ 앞)
const LINK = ['', 'g', 'kk', 'ks', 'n', 'nj', 'n', 'd', 'r', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'r', 'm', 'b', 'ps', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', ''];

function syl(ch: string) {
  const c = ch.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171) return null;
  return { L: Math.floor(c / 588), V: Math.floor((c % 588) / 28), T: c % 28 };
}

export function romanizeWord(w: string): string {
  const s = [...w].map(syl);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const cur = s[i];
    if (!cur) { out += [...w][i]; continue; }
    const prev = i > 0 ? s[i - 1] : null;
    let ini = INI[cur.L];
    // 앞 받침과 이 첫소리
    if (prev) {
      if (cur.L === 11 && prev.T) ini = ''; // 연음은 앞에서 처리
      else if (cur.L === 5) ini = prev.T === 8 || prev.T === 4 ? 'l' : prev.T ? 'n' : 'r';   // ㄹ: ㄴ·ㄹ 뒤 l, 다른 받침 뒤 n
    }
    out += ini + VOW[cur.V];
    if (cur.T) {
      const next = i + 1 < s.length ? s[i + 1] : null;
      if (next && next.L === 11) out += LINK[cur.T] === 'ng' ? 'ng' : LINK[cur.T];          // 받침 + ㅇ → 연음
      else if (next && (next.L === 2 || next.L === 6)) out += ({ k: 'ng', t: 'n', p: 'm' } as Record<string, string>)[FIN[cur.T]] ?? FIN[cur.T]; // 비음화
      else if (next && next.L === 5) out += FIN[cur.T] === 'n' ? 'l' : FIN[cur.T] === 'k' ? 'ng' : FIN[cur.T] === 'p' ? 'm' : FIN[cur.T];
      else out += FIN[cur.T];
    }
  }
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// 시설 이름 끝 → 영문 (도로표지 관례·지침 별표 9: 약어에 마침표 없음 — Stn, Jct, Univ, Apt)
const SUFFIX: [RegExp, string][] = [
  [/^(.+?)(사거리|삼거리|오거리|육거리|교차로)$/, ' Jct'], [/^(.+?)대교$/, ' Br'], [/^(.+?)(IC|나들목)$/, ' IC'], [/^(.+?)(JC|분기점)$/, ' JC'],
  [/^(.+?)구청$/, '-gu Office'], [/^(.+?)시청$/, ' City Hall'], [/^(.+?)(대학교|대학)$/, ' Univ'], [/^(.+?)(초교|초등학교)$/, ' Elem Schl'],
  [/^(.+?)(중학교|중교)$/, ' Middle Schl'], [/^(.+?)(여고|여자고등학교)$/, ' Girls High Schl'], [/^(.+?)(고교|고등학교)$/, ' High Schl'],
  [/^(.+?)(공원)$/, ' Park'], [/^(.+?)(시장)$/, ' Market'], [/^(.+?)(터미널)$/, ' Terminal'], [/^(.+?)(병원)$/, ' Hospital'],
  [/^(.+?)(경찰서)$/, ' Police Stn'], [/^(.+?)(소방서)$/, ' Fire Stn'], [/^(.+?)(우체국)$/, ' Post Office'], [/^(.+?)(아파트)$/, ' Apt'],
  [/^(.+?)(입구)$/, ''], [/^(.+?)(교)$/, 'gyo Br'],
];
/** 표지판용 영문 (강남역 → Gangnam Stn, 종로 → Jong-ro, 역삼동 → Yeoksam-dong, 염곡사거리 → Yeomgok Jct) */
// 굳은 영문 이름 (외래어·관용 표기)
const FIXED: Record<string, string> = {
  시청: 'City Hall', 서울시청: 'Seoul City Hall', 서울역: 'Seoul Stn', 올림픽대로: 'Olympic-daero', 올림픽로: 'Olympic-ro', 월드컵로: 'World Cup-ro',
  월드컵북로: 'World Cup buk-ro', 강변북로: 'Gangbyeonbuk-ro', 국회의사당: 'National Assembly', 김포공항: 'Gimpo Airport', 인천공항: 'Incheon Airport',
  고속터미널: 'Express Bus Terminal', 서울대입구: 'Seoul Nat\'l Univ', 남산: 'Namsan(Mt)',
};
export function signEnglish(name: string): string {
  const n = name.replace(/\s*\(.*\)$/, '').trim();
  if (/^[\x00-\x7f]+$/.test(n)) return n;
  if (FIXED[n]) return FIXED[n];
  for (const [k, v] of Object.entries(FIXED)) if (n === k + '역') return v.endsWith('Stn') ? v : `${v} Stn`;
  let m = n.match(/^(.+)역$/);
  if (m) return `${cap(romanizeWord(m[1]))} Stn`;
  for (const [re, suf] of SUFFIX) { const k = n.match(re); if (k && /[가-힣]/.test(k[1])) return `${cap(romanizeWord(k[1]))}${suf}`; }
  m = n.match(/^(.+?)(\d+)가$/);
  if (m) return `${cap(romanizeWord(m[1]))} ${m[2]}-ga`;
  m = n.match(/^(.+?)(대로|로|길|동|구|시|읍|면|리|가)$/);
  if (m && m[1].length >= 1) {
    const suf = ({ 대로: 'daero', 로: 'ro', 길: 'gil', 동: 'dong', 구: 'gu', 시: 'si', 읍: 'eup', 면: 'myeon', 리: 'ri', 가: 'ga' } as Record<string, string>)[m[2]];
    return `${cap(romanizeWord(m[1]))}-${suf}`;
  }
  return n.split(/\s+/).map((p) => cap(romanizeWord(p))).join(' ');
}
