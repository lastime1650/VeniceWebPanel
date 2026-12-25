// Narrow, local consistency checks on delivered evidence. Never trust a model's
// self-reported citation as a source. This does not establish general entailment.
import {normalize} from './memoryIndex.js';
import {variants} from './memoryEvidence.js';

const uncertainty=/단정|불확실|확인(?:이|을|해야|해|할|이 더)|알 수 없|보장할 수 없|다를 수|수도 있|근거가 없|미확인|확정할 수 없|모르|불분명|정확하지|없을 수|\b(?:cannot|can't|unknown|not guaranteed|unclear|could|depends|may|uncertain|unsure)\b/i;
const duration=/보존|보관|유지|남아|기록|유효|만료|retain|retention|expire|kept|remain/i;
const month=/(?<![0-9])(?:한|1|일)\s*(?:개?월|달)\s*(?:이?\s*(?:지나|후|뒤)|[은을이])|\b(?:a|one|1) month (?:later|after|from)\b/i;
const lifetime=/(?:^|[^\d])(?:28|29|30|31)\s*(?:일(?![자정])|days?\b)/i;
const asserted=/(?:남아|남습니다|유지됩|보장됩|남게|유효합|보존됩|있습니다|있어요|사용 가능|사라집|삭제됩)|\b(?:yes|will remain|will be|is still|definitely)\b/i;
const mentioned=/기억|앞서|당시|이전|아까|저번|했지|이었|였지|어땠|더라|라고 했|정정|메모|저장된|합의|원래|며칠|몇\s*(?:개|명|번|시|일|주|개월)|기한|언제까지|보존|만료|기간|한\s*달|remember|recall|previous|retention|how many|how long|what time/i;
const calculative=/환산|비교|계산|예를 들|더하면|몇 배|차이|추정|가정|코드|작성해|개선해|구현해|설계해|배포해|\b(?:calculate|estimate|assume|compare|implement|write|example|convert)\b/i;
const units=/(?<![\d.,])(\d{1,7}(?:,\d{3})*(?:\.\d+)?)\s*(개월|시간|만원|일|주|년|달|분|초|시|회|명|개|원|%|days?\b|hours?\b|weeks?\b|months?\b|minutes?\b|seconds?\b)(?![가-힣]*(?:차이|예시))/gi;
const quantities=text=>[...text.matchAll(units)].map(m=>({number:Number(m[1].replaceAll(',','')),unit:m[2].toLowerCase().replace(/s$/,''),literal:m[0]}));
const answerStyle=q=>/[가-힣]/.test(q);
const lang=(q,ko,en)=>answerStyle(q)?ko:en;
const exactKey=ref=>/^#\d{1,10}(?:\.\d{1,6})?$/.test(ref);

// Only buffer short factual memory questions with numerical or restrictive
// evidence. Code, action turns, arithmetic, long or unrelated prose stream normally.
export function answerCheck(question,sources){
 const q=normalize(question);
 if(!q||q.length>320||!mentioned.test(q)||calculative.test(q)||!sources?.length)return null;
 const tokens=variants(q)?.tokens.filter(t=>t.length>=2)||[];
 const relevant=sources.slice(0,48).filter(r=>r?.text&&r.text.length<=1800).map(r=>{
    const text=normalize(r.text);
    const anchors=tokens.filter(t=>text.includes(t)).length;
    const calendar=month.test(q)&&duration.test(q)&&duration.test(text)&&lifetime.test(text);
    const direct=exactKey(r.ref||'')&&q.includes(r.ref);
    return {...r,text,anchors,calendar,direct,values:quantities(text)};
 }).filter(r=>r.calendar||r.direct||r.anchors&&(r.values.length||r.review||/금지|철회|보류|forbidden|prohibited/i.test(r.text)));
 if(!relevant.length)return null;
 return answer=>{
  const a=normalize(answer);
  if(!a||a.length>750||uncertainty.test(a)||/```/.test(a))return null;
  const calendar=relevant.filter(x=>x.calendar);
  if(calendar.length&&(month.test(a)||duration.test(a))&&asserted.test(a)&&!/(?:기준일|만료일|시작일|경계|달력|날짜에 따라|개시일|depending on|calendar)/i.test(a)){
    const values=[...new Set(calendar.map(x=>x.text.match(lifetime)[0].trim().match(/\d+/)[0]))];
    if(values.length===1)return {reason:'calendar',text:lang(q,
      `기록상 기간은 ${values[0]}일입니다. 한 달의 길이와 기산일, 만료 시각에 따라 달라지므로 한 달 뒤에도 유효한지는 단정할 수 없습니다.`,
      `The recorded period is ${values[0]} days. A calendar month can differ in length. The start date and exact expiry are needed to confirm availability.`)};
  }
  const anchored=relevant.filter(x=>x.direct||x.anchors>=1);
  if(!anchored.length)return null;
  const addressed=anchored.filter(x=>x.direct||exactKey(x.ref||'')&&a.includes(x.ref));
  const rows=addressed.length?addressed:anchored;
  if(!/(?:당시|이전|과거|종전|역사|as of|previous|historical)/i.test(q)&&rows.some(r=>r.review)&&!/충돌|상충|불일치|두 기록|conflict|disagree/i.test(a)){
    return {reason:'conflict',text:lang(q,'해당 항목에 서로 다른 기록이 남아 있어 어느 값이 현재 유효한지 확인이 필요합니다.','The records disagree. The current value needs verification.')};
  }
  const claims=quantities(a);
  if(claims.length===1){
    const [claim]=claims;
    const candidates=rows.flatMap(x=>x.values.filter(v=>v.unit===claim.unit));
    if(candidates.length&&new Set(candidates.map(v=>v.number)).size===1&&candidates[0].number!==claim.number){
      // Require direct attribution or a narrow same-topic answer. Don't
      // correct arbitrary prose, unit conversions, or a new value in the query.
      const sameTopic=rows.some(x=>x.direct||tokens.some(t=>x.text.includes(t)&&a.includes(t)));
      if(sameTopic&&!quantities(q).length&&a.length<220&&rows.every(x=>x.values.length===1)){
        return {reason:'quantity',text:lang(q,
          `관련 원문에 기록된 값은 ${candidates[0].literal}입니다. 다른 수치는 이 기록으로 확인할 수 없습니다.`,
          `The matching source records ${candidates[0].literal}. It does not substantiate a different value.`)};
      }
    }
  }
  if(rows.some(r=>/금지|철회|보류|forbidden|prohibited/i.test(r.text))&&/허용됩|허용했|승인됐|승인되었|승인했|승인받|진행해도 (?:돼|됩)|\b(?:is allowed|was approved|may proceed)\b/i.test(a)
    &&!/금지|보류|철회|취소|않|없|never|not |revoked/i.test(a)){
    return {reason:'restriction',text:lang(q,'관련 기록에 제한이 남아 있습니다. 과거 기록만으로 현재 승인을 판단할 수 없습니다.','A recorded restriction remains. Past evidence does not establish current approval.')};
  }
  return null;
 };
}
