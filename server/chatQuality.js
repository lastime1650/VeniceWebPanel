// Deterministic checks for one chat turn. No tool execution, extra model calls,
// or verification claims about semantics we cannot establish from the input.
import { reconcileRecords } from './chatRecords.js';
import { checkData, checkSelection } from './chatDataChecks.js';
import { auditChange, checkKoreanProse, checkStatusSections, explainChange, incidentMinutes, paragraphRule, paragraphs, repairCitations } from './chatProseChecks.js';
import { checkStory } from './chatStoryChecks.js';
import { checkOutputFields } from './chatOutputFields.js';
import { checkTranslation, translationRule } from './chatTranslationChecks.js';
import { backupQuestion, checkClaims, reviewBackup } from './chatClaimChecks.js';
import { inputBudget, messageCost } from './conversationContext.js';
import { ULTRA_PROMPT } from './ultraPrompt.js';

export function checkChatAttachments(attachments, capabilities, message, maxTokens) {
  if (!attachments?.length) return;
  let chars=0;
  for (const a of attachments) {
    if (a.kind!=='document' && a.kind!=='code') continue;
    const text=a.extractedText;
    const missing=typeof text!=='string' || (!text && a.extractedChars!==0);
    if ((missing && (!a.dataUrl || a.extractedChars!=null)) ||
        (a.extractedChars!=null && text?.length!==a.extractedChars) ||
        /^\[Document parsing note: /.test(text||'')) {
      throw Object.assign(Error(`${a.name} 본문이 누락되거나 불완전합니다. 원본을 다시 첨부해 주세요. 부분 자료로 전수조사를 진행하지 않았습니다.`), {code:'CHAT_ATTACHMENT_INCOMPLETE'});
    }
    chars+=text?.length||0;
  }
  const budget=inputBudget(capabilities.availableContextTokens,maxTokens);
  if(chars && message && messageCost(message)>budget) {
    throw Object.assign(Error(`첨부 본문 ${chars.toLocaleString('ko-KR')}자를 포함한 요청이 입력 한도(약 ${budget.toLocaleString('ko-KR')}토큰)를 넘습니다. 일부만 보내지 않았습니다. 더 큰 문맥의 모델을 선택하거나 자료를 나눠 주세요.`),{code:'CONTEXT_PROTECTED'});
  }
}

const offline = [
  /(?:검색|조회|브라우징|스크래핑|웹\s*서핑)(?:은|을|도|는)?\s*(?:하(?:지|면)\s*(?:마|말|않|안)|금지|없이|불가|쓰지|사용하지|안\s*하)/,
  /(?:웹|인터넷|외부\s*(?:자료|정보|출처))(?:은|을|를|에|에서)?\s*(?:(?:사용|접속|참고|찾아보|쓰|활용|이용)하?지\s*(?:마|말|않)|없이|금지)/,
  /(?:검색|웹)\s*(?:끄고|꺼|off)|오프라인(?:으로|에서|만)/i,
  /\b(?:do not|don't|don’t|never|without|no|avoid|disable|skip)\s+(?:(?:use|using|perform|performing)\s+)?(?:(?:any|the|a)\s+)?(?:(?:web|internet|online|external)\s+)?(?:search(?:ing|es)?|browse|browsing|sources?|lookups?|access|internet|web)\b|\b(?:stay|work|answer|remain) offline\b/i,
];
const onlyInput = /(?:제시|제공|첨부|주어진|입력|위|아래|다음|이)[^\n.]{0,25}(?:자료|내용|기록|데이터|원문|조건|표|파일|본문|정보|문서)(?:으로|로|에서)?만(?:을|으로|으로는|으로도|으로서)?|\b(?:only (?:use |from |on )?(?:the )?(?:given|supplied|provided|attached|following)|(?:supplied|provided|attached) (?:data|text|files?|sources?) only)\b/i;
const research = /검색|조사해|출처|공식\s*(?:문서|자료|사이트)|오늘|현재|최신|최근|뉴스|시세|날씨|링크|원문\s*(?:URL|주소)|https?:\/\/|\b(?:browse|search|sources?|citations?|current|today|latest|official|online|url|verify online)\b/i;
const selfContained = /(?:아래|다음|주어진|첨부|제공한|원자료|입력|회의록|초안|가상|명부|정렬|재작성|요약해|번역해|코드\s*펜스|함수\s*선언|메신저|답장|문장만|계산|합계|구하[라시오]|골라|분류하|끼리|JSON\s*(?:객체|배열|만)|\b(?:rewrite|translate|summarize|reformat|reconcile|given|provided|following|extract|sort)\b)/i;
const numberWords={한:1,두:2,세:3,네:4,다섯:5,여섯:6,일곱:7,여덟:8,아홉:9,열:10,one:1,two:2,three:3,four:4,five:5};
const numberOf=s=>numberWords[s?.toLowerCase()]||Number(s)||0;

export function chatContract(prompt, user, attachments=[], options={}) {
  const ultra = prompt === ULTRA_PROMPT;
  // An explicit ban wins even when the client had "on", scraping, or public photos enabled.
  const prohibit = offline.some(pattern=>pattern.test(user)) || onlyInput.test(user);
  // A request for the latest revision *in the supplied data* doesn't need
  // outside sources. Keep independent requests for research intact.
  const scope = user.replace(/(?:최근|최신)(?:의)?\s*(?=정정|수정\s*(?:내용|사항|기록)|승인\s*기록|변경\s*(?:사항|내역))|\b(?:latest|current)\s+(?=correction\b|revision in\b)/gi,'');
  const needWeb = research.test(scope);
  const local = prohibit || options.enable_web_search==='off' ||
    (ultra && !needWeb && (attachments?.length>0 || selfContained.test(user)));
  const web = local ? {...options, enable_web_search:'off',enable_web_scraping:false,enable_web_citations:false} : options;
  if(!ultra)return {web,local,ultra};
  const json = /(?:순수|유효한|올바른|raw|valid|only)\s*JSON\b|JSON(?:으로)?만|JSON\s+only\b|JSON(?:으로|을|하나|[ \t]+(?:object|array|객체|배열))[^.\n]{0,32}(?:만|출력|응답|반환|답하|only)|(?:return|output|respond (?:with|in))\s+(?:a |an )?JSON\b/i.test(user)
    && !/JSON.{0,12}(?:출력하지|쓰지|금지)|(?:JSONL|NDJSON|JSON Lines)\b/i.test(user);
  const code = !json && /(?:코드|함수\s*선언)(?:만| 하나만)|(?:코드\s*펜스|마크다운)[^.\n]{0,70}(?:없이|금지|제외)|\b(?:code only|only (?:the )?code|no (?:code )?fences?)\b/i.test(user);
  const lines = user.match(/(정확히)\s*(\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(줄|문장)/)
    || user.match(/()(\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(줄|문장)\s*(이내|이하|만|까지|초과\s*금지|(?:로|에|을|으로)\s*(?:답|출력|반환|구분|작성))/)
    || user.match(/\b(exactly|at most|no more than)\s+(\d{1,3}|one|two|three|four|five)\s+(lines?)\b/i);
  const perItem=lines&&/(?:각각|각 항목(?:은|을|당)?|항목마다|한 항목당|각 줄을)\s*$/.test(user.slice(0,lines.index));
  const lineCount=lines && !perItem && (lines[3]!=='문장'||/줄바꿈/.test(user))?numberOf(lines[2]):0;
  const maxOnly=lines && /이내|이하|까지|초과|at most|no more/i.test(lines[4]||lines[1]);
  const labels=user.match(/(?:각\s*줄|순서대로)[^.\n]{0,40}?((?:\[[^\]\n]{1,30}\][ ,]*){2,})[으]?로\s*시작/)?.[1].match(/\[[^\]]+\]/g);
  const domain=user.match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})(?:의|\s)*(?:문서|원문|주소|링크|URL)/i)?.[1]?.toLowerCase();
  const perLine=Number(user.match(/(?:줄|문장)(?:마다|당)\s*(?:공백\s*포함\s*)?(\d+)\s*자\s*(?:이하|이내)/)?.[1]);
  // Keep unsafe advice and uncorrected artifacts out of streamed deltas.
  const translation=!attachments?.length&&translationRule(user,json);
  const backup = !translation&&!json&&!code&&backupQuestion(user);
  const select = !json&&!code&&!attachments?.length&&/(?:ID|코드|번호|이름)만\s*공백/i.test(user);
  const prose=!translation&&!json&&!code&&!backup&&!select;
  const paragraph=prose&&!lineCount&&paragraphRule(user,numberOf);
  const change=prose&&!attachments?.length&&!lineCount&&!paragraph&&auditChange(user);
  const citations=prose&&!local&&needWeb&&!!web.enable_web_citations;
  return {ultra,web,local,user,attachments,json,code,lineCount,maxOnly,perLine,labels,domain,backup,select,paragraph,change,citations,
    translation,buffer:!!(translation||json||code||lineCount||labels||backup||select||paragraph||change||citations),
    needsEvidence:!prohibit && /(?:출처|근거\s*(?:링크|url)|공식\s*문서|원문\s*url|cite (?:your|the)|provide sources)/i.test(user)};
}

function validLink(source) {
  try {return ['http:','https:'].includes(new URL(source?.url).protocol)} catch {return false}
}
function citationIssues(text, sources) {
  const prose=text.replace(/```[^]*?```|`[^`\n]*`/g,'');
  const bad=new Set();
  for(const m of prose.matchAll(/\^(\d+(?:\s*,\s*\d+)*)\^/g)){
    for(const n of m[1].split(','))if(!validLink(sources[Number(n)-1]))bad.add(Number(n));
  }
  return bad.size ? ['연결할 출처가 없는 인용 번호 '+[...bad].slice(0,8).join(', ')] : [];
}

function missingNamedItems(user,text) {
  // Only test statements asking to include literal item names. Avoid treating
  // an exclusion, a question about the list, or source rows as a checklist.
  const missing=new Set();
  for(const line of user.split(/[.!?。\n]/)){
    if(!/열거|나열|포함/.test(line)||/제외|금지|하지\s*(?:마|말|않)|하지마/.test(line))continue;
    const m=line.trim().match(/^((?:[가-힣A-Za-z0-9_-]+,\s*){0,30}[가-힣A-Za-z0-9_-]+)(?:와|과|,)\s+([가-힣A-Za-z0-9_-]+?)(?:을|를)?\s+(?:(?:두|세|네|다섯|\d+)\s*가지|둘\s*다|전부|모두|빠짐없이).{0,32}(?:열거|나열|포함)/);
    if(!m)continue;
    for(const item of [...m[1].split(/,\s*/),m[2]])if(!text.includes(item))missing.add(item);
  }
  return [...missing];
}

// Read explicit comma-separated key declarations only. Do not infer a schema
// from example values, arbitrary natural language, or nested JSON.
function checkKeys(user,value,issues) {
  const prefix=user.match(/(?:키(?:는|가)|keys?\s*[:=])\s*([^\n.]{1,300}?)(인\s*JSON|만\s*사용|이다|입니다|[.]|$)/i);
  const suffix=!prefix && user.match(/(?:^|[.\n])\s*([^\n.]{1,300}?)\s+(?:(?:[0-9]+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*)?키(만|를|의)/);
  const spec=prefix||suffix;
  if(!spec)return;
  const fields=spec[1].split(',').map(s=>s.trim().match(/^["'`]?([\w가-힣-]+)["'`]?\s*(?:\(([^()]*)\))?$/));
  if(fields.length<2||fields.some(x=>!x))return;
  const names=fields.map(x=>x[1]);
  const missing=names.filter(name=>!Object.hasOwn(value,name));
  if(missing.length)issues.push('요청한 JSON 키 누락 · '+missing.join(', '));
  if(/^만/.test(spec[2])||suffix&&/\s(?:\d+|두|세|네|다섯|여섯)\s*키/.test(spec[0])){
    if(Object.keys(value).some(k=>!names.includes(k)))issues.push('요청 범위 외 JSON 키가 있습니다.');
  }
  for(const [,name,kind] of fields){
    if(!kind||!Object.hasOwn(value,name))continue;
    const v=value[name];
    if((/^(?:정수|integer)$/i.test(kind)&&!Number.isInteger(v))||
       (/^(?:문자열|string)$/i.test(kind)&&typeof v!=='string')||
       (/^(?:문자열 배열|string\[\])$/i.test(kind)&&(!Array.isArray(v)||v.some(x=>typeof x!=='string')))){
      issues.push(name+' 값이 요청한 자료형과 다릅니다.');
    }
  }
}

function jsonChecks(contract, text, issues) {
  let value;
  try{value=JSON.parse(text)}catch{issues.push('JSON 구문이 올바르지 않습니다.');return {text}}
  const {user,attachments}=contract;
  if(/JSON\s*객체|JSON object/i.test(user)&&(!value||typeof value!=='object'||Array.isArray(value)))issues.push('JSON 객체가 필요합니다.');
  if(/JSON\s*배열|JSON array/i.test(user)&&!Array.isArray(value))issues.push('JSON 배열이 필요합니다.');
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    checkKeys(user,value,issues);
    if(!issues.length)checkOutputFields(user,value,issues,!attachments?.length);
  }
  if(!issues.length&&!attachments?.length){
    const fixed=checkData(user,value,issues);
    if(fixed)return {text:JSON.stringify(fixed),reconciled:true};
  }
  if(!issues.length&&value&&typeof value==='object'&&!Array.isArray(value)&&reconcileRecords(user,attachments,value,issues))
    return {text:JSON.stringify(value),reconciled:true};
  return {text};
}

export function inspectChat(contract, original, sources=[]) {
  let text=original,reconciled=false;
  const issues=[];
  if(contract.ultra) {
    const {json,code,lineCount,maxOnly,perLine,user}=contract;
    if(contract.buffer)text=text.trim();
    if(contract.paragraph)text=paragraphs(contract.paragraph,text,issues);
    if(contract.change||lineCount&&!contract.translation&&!json&&!code&&!perLine&&!contract.attachments?.length){
      const expanded=contract.change?explainChange(contract.change,text):incidentMinutes(user,text);
      if(expanded!==text){text=expanded;reconciled=true}
    }
    if(contract.citations)text=repairCitations(text,sources,validLink,issues);
    if(contract.backup)text=reviewBackup(user,text,issues);
    if(contract.select){
      const fixed=checkSelection(user,text,issues);
      if(fixed&&fixed!==text){text=fixed;reconciled=true}
    }
    if(json||code){
      const outer=text.match(/^```[^\n`]*\r?\n([^]*?)\r?\n```$/);
      if(outer&&!outer[1].includes('```') && (!json || /^[\s]*[\[{"\d\-tfn]/.test(outer[1])))text=outer[1].trim();
      if(json){
        const result=jsonChecks(contract,text,issues);
        text=result.text;
        reconciled=!!result.reconciled;
      }
      else if(text.includes('```'))issues.push('코드 외에 설명 또는 코드 블록이 남아 있습니다.');
    }
    if(lineCount){
      if(!json&&!code&&lineCount>1&&!maxOnly&&!text.includes('\n')&&/줄바꿈/.test(user)){
        const sentences=text.split(/(?<=[.!?。])\s+/);
        if(sentences.length===lineCount)text=sentences.join('\n');
      }
      const lines=text.split(/\r?\n/);
      if(lines.length>lineCount&&lines.some(s=>!s.trim())&&!json&&!code&&!text.includes('```')){
        const compact=lines.filter(s=>s.trim());
        if(compact.length===lineCount || maxOnly && compact.length<lineCount)text=compact.join('\n');
      }
      const actual=text.split(/\r?\n/);
      if(actual.length>lineCount||!maxOnly&&actual.length!==lineCount)issues.push('요청 '+lineCount+'줄'+(maxOnly?' 이내':'')+' · 응답 '+actual.length+'줄');
      if(perLine&&actual.some(s=>[...s].length>perLine))issues.push('한 줄 '+perLine+'자 제한을 초과했습니다.');
    }
    if(contract.translation)checkTranslation(contract.translation,text,issues);
    else if(!json&&!contract.attachments?.length&&(!code||!/코드|함수\s*선언|\bcode\b/i.test(user))){
      checkStory(user,text,issues);
      checkKoreanProse(user,text,issues);
    }
    if(contract.labels){
      const rows=text.split(/\r?\n/);
      if(contract.labels.some((label,i)=>!rows[i]?.startsWith(label)))issues.push('요청한 줄별 머리표 또는 순서가 다릅니다.');
    }
    if(contract.domain && /url|링크|주소/i.test(user)){
      const links=[...text.matchAll(/https?:\/\/[^\s<>\])]+/ig)];
      if(!links.some(([link])=>{
        try {const host=new URL(link).hostname;return host===contract.domain||host.endsWith('.'+contract.domain)}
        catch {return false}
      }))issues.push('요청한 '+contract.domain+' 직접 링크가 없습니다.');
    }
    const missing=json||code?[]:missingNamedItems(user,text);
    if(missing.length)issues.push('찾지 못한 요청 항목 · '+missing.slice(0,8).join(', '));
    if(contract.needsEvidence&&!sources.some(validLink)&&!/(?:https?:\/\/|검색.{0,12}(?:불가|없)|검증할 수 없|unable to verify)/i.test(text))issues.push('요청한 근거 링크 또는 검색 출처가 없습니다.');
    if(!json&&!code){
      issues.push(...citationIssues(text,sources));
      if(!contract.translation)checkStatusSections(user,text,issues);
    }
    if(!contract.translation)checkClaims(contract,text,issues);
  }
  return {text,issues,reconciled};
}
