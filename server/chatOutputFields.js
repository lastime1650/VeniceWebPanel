// Read explicit output descriptors, never infer required keys from the returned
// object. Numeric checks require both a field declaration and independent evidence.
import { isDeepStrictEqual as equal } from 'node:util';
import { checkSchedules, checkSelections } from './chatPlanChecks.js';
import { checkTransactions } from './chatLedgerChecks.js';

const optional=/선택\s*(?:항목|필드|사항)|생략|옵션|필요한 경우|없으면 제외|출력하지|반환하지|제외할 키|예시\s*(?:키|필드)|하나만 선택|\boptional\b/i;
const reserved=/^(?:id|json|true|false|null|boolean|integer|number|string|array|object|example|dataframe|csv|sql|undefined)$/i;
const field=/^[a-zA-Z_][a-zA-Z_0-9]{0,39}$/;
function declarations(q){
  const names=new Map(),nested=new Map();
  function declare(k,description){
    if(field.test(k)&&(!names.has(k)||!names.get(k)))names.set(k,description);
  }
  // Unambiguous lists, including quoted keys and singleton declarations.
  const list=q.match(/(?:필수\s*(?:키|필드)(?:는|가)?\s*[:：]?|required\s+(?:keys|fields)\s*[:：])\s*([^\n.。]{1,360})/i);
  if(list&&!optional.test(list[1])){
    const keys=list[1].replace(/(?:만|이다|입니다|를 반환.*|을 반환.*|로 구성.*)$/,'').split(/,\s*|\s+and\s+/).map(k=>k.trim().replace(/^["']|["']$/g,''));
    if(keys.every(k=>field.test(k)))for(const k of keys)declare(k,'');
  }
  // Only use the request's output specification. A table body, quoted record or example
  // is not an output schema. Handle inner commas in field descriptions.
  const parts=q.split('\n').slice(0,20);
  const directive=/(?:명시|지정|요청|설명)(?:한|된)\s*(?:필드|키)(?:만|를|를 모두)|(?:출력|반환|결과)\s*(?:키|필드)/.test(q);
  for(const source of parts){
    if(!source||source.length>5000||/^[|\d"'>]/.test(source)||optional.test(source))continue;
    const explicit=directive||/(?:JSON|키|필드)/i.test(source)&&/반환|구하|답하|출력|작성|포함/.test(source);
    if(!explicit)continue;
    const block=source.replace(/\([^()]{1,120}\)/g,a=>a.replaceAll(',',' '));
    const pair=block.match(/([a-z]\w{0,39})[와과]\s*([a-z]\w{0,39})\s*두\s*객체\s*각각에\s*([a-z]\w*(?:,\s*[a-z]\w*)+)[을를]\s*모두/);
    if(pair)for(const k of pair.slice(1,3)){
      declare(k,'객체');
      nested.set(k,pair[3].split(/,\s*/));
    }
    const candidates=[];
    for(const m of block.matchAll(/(?:^|[\s,.:：])([a-z][a-zA-Z_0-9]{0,39})(?:[와과]\s*([a-z][a-zA-Z_0-9]{0,39}))?(?:\(([^()]{1,155})\)|(에는|[은는]|에\s*넣)[ \t]*([^.,]{0,150}))/g)){
      if(reserved.test(m[1])||/입력(?:값|열|자료|필드)|원문 예시|다음 함수/.test(m[0]))continue;
      const description=m[3]??m[5];
      if(!m[3]&&(!directive||!/(?:배열|합계|총합|합한|건수|번호|개수|객체|boolean|퍼센트|증가|하락|값|바뀌|합산|순서|^\s*다)/i.test(description)&&!['에 넣','에는'].includes(m[4])))continue;
      if(m[3]&&!/[가-힣]|array|integer|string|number|boolean/i.test(description))continue;
      candidates.push([m[1],description]);
      if(m[2]&&!reserved.test(m[2]))candidates.push([m[2],description]);
    }
    if(candidates.length>=2&&(directive||/(?:키|필드|(?:[)）][을를]|[)）]만)\s*(?:구하|반환|출력))/.test(source))){
      for(const [k,desc] of candidates)declare(k,desc);
    }
  }
  return {names,nested};
}
const vector=a=>Array.isArray(a)&&a.length<=4096&&a.every(Number.isSafeInteger);
const sum=a=>a.reduce((x,y)=>x+y,0);
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function checkOutputFields(user,v,issues,localOnly){
  if(user.length>60000||!object(v))return;
  const {names,nested}=declarations(user);
  if(!names.size||names.size>50)return;
  const missing=[...names.keys()].filter(k=>!Object.hasOwn(v,k));
  for(const [k,children] of nested)if(Object.hasOwn(v,k)){
    if(!object(v[k]))issues.push(k+' 값은 객체여야 합니다.');
    else for(const child of children)if(!Object.hasOwn(v[k],child))missing.push(k+'.'+child);
  }
  if(missing.length){issues.push('요청한 JSON 키 누락 · '+missing.slice(0,15).join(', '));return}
  if(!localOnly||issues.length||user.length>26000)return;
  const q=user.split('\n')[0],lines=user.split('\n').slice(1);
  if(/가정하면|다음 규칙은 무시|규칙을 변경|다른 기준|예시로만|예시 입력|설명을 위한 예|이전 요청|대신 사용/.test(q))return;
  const has=(...keys)=>keys.every(k=>names.has(k));
  const fail=s=>{if(issues.length<5&&!issues.includes(s))issues.push(s)};
  function verify(key,expected){
    if(!has(key)||expected===undefined||typeof expected==='number'&&!Number.isFinite(expected))return;
    if(!equal(v[key],expected))fail(key+' 값이 제공 자료로 계산한 결과와 다릅니다.');
  }
  const includes=(key,re)=>names.has(key)&&re.test(names.get(key));
  const ctx={q,lines,v,has,includes,verify,fail,nested};
  if(has('totals','net')&&object(v.totals)&&/totals의?\s*총합/.test(q)&&vector(Object.values(v.totals)))verify('net',sum(Object.values(v.totals)));
  if(has('ids','count')&&Array.isArray(v.ids)&&includes('count',/행 수|항목 수|개수|목록 길이/))verify('count',v.ids.length);
  if(has('active','known')&&includes('known',/합한|합계/)&&/총 매수/.test(q)&&Array.isArray(v.active)&&v.active.every(a=>Array.isArray(a)&&(a[1]===null||Number.isSafeInteger(a[1]))))
    verify('known',sum(v.active.map(a=>a[1]??0)));
  if(has('rows','sum')&&/알려진 활성 수량 합계/.test(q)&&/\[id,.*수량\]/.test(q)&&Array.isArray(v.rows)&&v.rows.every(a=>Array.isArray(a)&&a.length===3&&(a[2]===null||Number.isSafeInteger(a[2]))))
    verify('sum',sum(v.rows.map(a=>a[2]??0)));
  if(has('rows','inactive','distinct')&&/고유 id 개수/i.test(q)&&/ON.+OFF/.test(q)&&Array.isArray(v.rows)&&Array.isArray(v.inactive))
    verify('distinct',v.rows.length+v.inactive.length);
  if(has('count','utc')&&includes('utc',/시각.+배열/)&&Array.isArray(v.utc))verify('count',v.utc.length);
  checkTransactions(ctx);
  checkSchedules(ctx);
  checkSelections(ctx);
}
