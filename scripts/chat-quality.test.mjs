// node --test scripts/chat-quality.test.mjs (offline, no real user sessions).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {ULTRA_PROMPT,ULTRA_TEMPERATURE,isStockUltra} from '../server/ultraPrompt.js';
import {BUILTIN_PROMPT_PRESETS,resolvePresetText} from '../src/data/promptPresets.ts';
import {chatContract,inspectChat,checkChatAttachments} from '../server/chatQuality.js';

const web={enable_web_citations:true,enable_web_search:'on',enable_web_scraping:true};
const contract=(s,files)=>chatContract(ULTRA_PROMPT,s,files,web);
const check=(s,answer,sources)=>inspectChat(contract(s),answer,sources);
const fence=(type,s)=>'```'+type+'\n'+s+'\n```';

test('UI and server agree on Ultra; migrate only stock copies',()=>{
  const preset=BUILTIN_PROMPT_PRESETS.find(p=>p.id==='ultra-quality');
  assert.equal(preset.prompt,ULTRA_PROMPT);
  assert.equal(preset.suggestedTemp,ULTRA_TEMPERATURE);
  assert.equal(resolvePresetText(preset.id,'',preset.prompt),ULTRA_PROMPT);
  const edited=ULTRA_PROMPT+'\nAcme only';
  assert.equal(resolvePresetText(preset.id,edited,preset.prompt),edited);
  assert.equal(chatContract(edited,'return JSON',[],web).ultra,false);
  // JS template literals normalize CRLF, including on a Windows checkout.
  const src=fs.readFileSync(new URL('../server/ultraPrompt.js',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const get=name=>src.split('const '+name+' = `')[1].split('`;')[0];
  const v1=get('ULTRA_V1').replace('$'+'{ULTRA_WEB_RESEARCH}',get('ULTRA_WEB_RESEARCH'));
  assert.equal(createHash('sha256').update(v1).digest('hex'),'f937fe100f0c69a9c5bba81178b6f5c59e9d031682b86db3c53f954b676428ce');
  for(const old of [v1,v1.replace(get('ULTRA_WEB_RESEARCH'),''),get('ULTRA_V2')]){
    assert.ok(isStockUltra(old));assert.equal(resolvePresetText(preset.id,old,preset.prompt),ULTRA_PROMPT);
    assert.equal(resolvePresetText(preset.id,old+'!',preset.prompt),old+'!');
  }
});

test('explicit offline requests, self-contained tasks, and explicit sources',()=>{
  for(const request of ['인터넷 검색은 하지 말고 설명해 줘','웹 검색 금지. 오늘 기준으로','제공한 자료만 활용해','Do not search the web','Use only the supplied files','Do not use the internet','번역해 줘']){
    const options=contract(request).web;
    assert.equal(options.enable_web_search,'off',request);
    assert.equal(options.enable_web_scraping,false);
  }
  assert.equal(web.enable_web_search,'on');
  assert.equal(contract('아래 내용과 최신 공식 문서를 비교해 줘').web.enable_web_search,'on');
  assert.equal(contract('다음 회의록을 최근 정정 우선으로 정리해라.').web.enable_web_search,'off');
  assert.equal(contract('다음 자료의 최신 변경 사항을 공식 문서와 비교해라.').web.enable_web_search,'on');
  assert.equal(contract('Summarize the latest correction in the supplied records.').web.enable_web_search,'off');
  assert.equal(chatContract('', '오늘 날씨',[],{...web,enable_web_search:'off'}).web.enable_web_scraping,false);
  assert.equal(chatContract('custom', '번역해 줘',[],web).web.enable_web_search,'on');
});

test('checks the artifact instead of mixing validation prose into it',()=>{
  const request='키는 name, size만 사용하라. 순수 JSON 객체로 답해라.';
  assert.equal(check(request,fence('json','{"name":"a","size":7}')).text,'{"name":"a","size":7}');
  assert.ok(check(request,'{"size":3}').issues.length);
  assert.ok(check(request,'{"name":"a","size":3,"price":0}').issues.length);
  assert.ok(check('label, n 키만 가진 순수 JSON 객체로 반환.','{"label":"a"}').issues.length);
  assert.ok(check('키는 a(정수), b(문자열 배열)인 JSON만 반환.','{"a":"7","b":[0]}').issues.length===2);
  assert.ok(check(request,'{"size":}').issues.length);
  assert.ok(check('JSON만 반환해','see answer').issues.length);
  assert.equal(check('코드만 반환해',fence('js','function f() {}')).text,'function f() {}');
  assert.equal(check('예시와 함께 설명',fence('js','const a = 1')).text,fence('js','const a = 1'));
  assert.ok(check('정확히 세 줄만 답하라','첫째\n둘째').issues.length);
  assert.ok(check('각 줄을 [원인] [대책]으로 시작해라. 정확히 두 줄.','원인\n대책').issues.length);
  assert.ok(check('사과와 귤 두 가지를 열거해','사과').issues.length);
  assert.ok(check('웹 검색 금지. 망고와 자두 두 가지를 모두 열거해 주세요.','망고').issues[0].includes('자두'));
  assert.ok(check('사과, 복숭아, 망고와 귤을 모두 열거해','사과, 복숭아, 망고').issues[0].includes('귤'));
  assert.deepEqual(check('사과와 귤을 모두 포함하지 마','망고').issues,[]);
  assert.ok(check('검색해줘','제목 ^2^',[{url:'https://example.org'}]).issues.length);
  assert.ok(check('출처','제목 ^1^',[{url:'javascript:alert(0)'}]).issues.length);
  assert.equal(check('출처','제목 ^1,2^',[{url:'https://example.org'},{url:'https://example.com'}]).issues.length,0);
  assert.equal(check('마크다운 예시',fence('md','^99^')).issues.length,0);
});

test('row accounting is computed from new inputs and constrained to a declared table',()=>{
  const q='각 열은 ID|구역|수량|구분이다. 구역이 동쪽이고 (수량이 4 이상이거나 구분이 특급)인 행을 모두 골라. 입력 순서로 ids, count, sum을 순수 JSON 객체로 반환.';
  const body='X|동쪽|4|일반\nY|동쪽|3|특급\nZ|서쪽|4|특급\nW|동쪽|-1|일반';
  const wrong='{"ids":["Z"],"sum":4,"count":1}';
  const repaired=check(q+'\n'+body,wrong);
  assert.deepEqual(JSON.parse(repaired.text),{ids:['X','Y'],count:2,sum:7});
  assert.deepEqual(JSON.parse(check(q+'\n'+body.replace('동쪽|4','동쪽|1'),wrong).text),{ids:['Y'],count:1,sum:3});
  assert.equal(check(q.replace('모두','모두 제외하고')+'\n'+body,wrong).text,wrong);
  for(const constraint of ['총 5행이다.', '수량은 4 이하다.', '특급인 것만 사용.', '처음 두 건만 반영.', 'Only if price < 2.']){
    assert.equal(check(q+constraint+'\n'+body,wrong).text,wrong);
  }
  assert.equal(check(q+'\n'+body+'\nY|동쪽|2|일반',wrong).text,wrong);
  assert.ok(check('순수 JSON 객체로 답해','{"ids":[1],"count":0}').issues.length);
  const attached=contract('All rows where region=west and price>=2; input order ids count sum. Return JSON only.',[{extractedText:'id,region,price\na,west,2\nb,east,11\nc,west,8'}]);
  assert.deepEqual(JSON.parse(inspectChat(attached,wrong).text),{ids:['a','c'],count:2,sum:10});
});

test('last revision, empty sets, order, negative amounts and ties across 60 generated tables',()=>{
  for(let round=0;round<60;round++){
    const desc=round%2===1;
    const size=3+round*5;
    const rows=Array.from({length:size},(_,i)=>[
      'U'+String((i*31+round)%Math.ceil(size*0.8)).padStart(4,'0'),
      round%9!==0&&(i+round)%3===0?'완료':'보류',
      (i*13+round)%41-20,
    ]);
    const latest=rows.filter(([id],i)=>rows.findLastIndex(r=>r[0]===id)===i);
    const match=latest.filter(r=>r[1]==='완료');
    const ids=match.map(r=>r[0]).sort();
    if(desc)ids.reverse();
    const sum=match.reduce((n,r)=>n+r[2],0);
    const prompt='상품코드/구분/금액 순이다. 같은 코드의 마지막 기록만 사용한다. 구분이 완료인 행을 모두 골라 코드 '+
      (desc?'내림차순':'오름차순')+'으로 정렬하고 금액을 합산한다. ids, count, sum을 순수 JSON 객체로 반환.\n'+rows.map(r=>r.join(' ')).join('\n');
    const result=check(prompt,'{"ids":["U9999"],"count":1,"sum":0}');
    assert.equal(result.reconciled,true);
    assert.deepEqual(JSON.parse(result.text),{ids,count:ids.length,sum});
    assert.equal(check(prompt,result.text).reconciled,false);
  }
});

test('missing attachments and oversize inputs fail before inference',()=>{
  const item={name:'report.tsv',kind:'code',extractedText:'X',extractedChars:2};
  assert.throws(()=>checkChatAttachments([item],{},{}),{code:'CHAT_ATTACHMENT_INCOMPLETE'});
  assert.throws(()=>checkChatAttachments([{...item,extractedText:'XX'}],{availableContextTokens:1000},{content:'Y'.repeat(20000)}),{code:'CONTEXT_PROTECTED'});
});

test('roster comparison keeps duplicates as set members, and never guesses extra filters',()=>{
  const q='명부를 집합 비교해 중복도 집계해라. onlyX, onlyY, both, dupX, dupY 다섯 키를 가진 순수 JSON 객체로 답하라. 오름차순.\nX: V3 V3 V1 V2\nY: V2 V4 V4 V5';
  const bad='{"onlyX":["V1"],"onlyY":["V5"],"both":["V2"],"dupX":["V3"],"dupY":["V4"]}';
  const res=check(q,bad);
  assert.ok(res.reconciled);
  assert.deepEqual(JSON.parse(res.text),{onlyX:['V1','V3'],onlyY:['V4','V5'],both:['V2'],dupX:['V3'],dupY:['V4']});
  assert.equal(check(q,res.text).reconciled,false);
  assert.equal(check('V3 제외. '+q,bad).text,bad);
});

test('unknown denominators propagate only to genuinely ambiguous rates and trends',()=>{
  const q='4월 총 100건 중 오류 10건, 5월 오류 4건(총건수 미상), 6월 총 200건 중 오류 6건. 전체 오류율, 매월 하락 여부를 구하라. 알 수 없으면 null. 키는 may, overall, declining만 사용하고 JSON 객체만 출력.';
  const a='{"may":4,"overall":7,"declining":true}';
  const x=check(q,a);
  assert.deepEqual(JSON.parse(x.text),{may:null,overall:null,declining:null});
  assert.equal(check(q,x.text).reconciled,false);
  assert.equal(check(q+' 전체 기간 총 450건.',a).text,a);
  const determined=q.replace('오류 6건','오류 40건');
  assert.equal(JSON.parse(check(determined,a.replace('true','false')).text).declining,false);
  assert.equal(check(q.replace('총건수 미상','총 90건'),a).text,a);
});

test('restore source ID strings and ordering only for a unique correspondence',()=>{
  const q='[ID, 금액] 쌍의 JSON 배열만 반환. ID 오름차순으로.\nZ07 "7개"\nZ02 "미상"';
  const a='[[7,7],[2,null]]';
  assert.deepEqual(JSON.parse(check(q,a).text),[['Z02',null],['Z07',7]]);
  const ambiguous=check(q+'\nR07 "추가"',a);
  assert.equal(ambiguous.text,a);
  assert.ok(ambiguous.issues.length);
  assert.equal(check(q.replace('오름','내림'),'[["Z07",7],["Z02",null]]').reconciled,false);
});

test('detect impossible proportions independently of labels',()=>{
  const q='요청 총 640건 중 32건 실패. 실패 건수와 비율을 설명해.';
  assert.ok(check(q,'32건 중 640건으로 5%').issues.length);
  assert.ok(check(q,'640건 중 32건(50%)').issues.length);
  assert.ok(check(q,'640건 중 33건 실패').issues.length);
  assert.deepEqual(check(q,'640건 중 608건 성공').issues,[]);
  assert.deepEqual(check(q,'640건 중 32건, 5%').issues,[]);
  assert.deepEqual(check(q,'“32건 중 640건”은 틀렸다.').issues,[]);
});

test('section links must match each claim, including the document and section number',()=>{
  const q='RFC 9110 원문에서 HTTP 404와 410을 각각 한 줄로 작성. 각 줄에 해당 절의 rfc-editor.org 원문 URL을 써라.';
  const base='https://www.rfc-editor.org/rfc/rfc9110.html#section-';
  const valid='404 (§15.5.5) '+base+'15.5.5\n410 (§15.5.11) 영구적일 가능성이 높다. '+base+'15.5.11';
  assert.deepEqual(check(q,valid).issues,[]);
  assert.ok(check(q,valid.replace('section-15.5.11','section-15.5.5')).issues.length);
  assert.ok(check(q,valid.replaceAll('15.5.11','15.5.12')).issues.length);
  assert.ok(check(q,valid.split(' '+base+'15.5.11')[0]).issues.length);
  assert.ok(check(q,valid.replace('영구적일 가능성이 높다','영구적이다')).issues.length);
});

test('branch union, global exclusion and input order for unambiguous ID output',()=>{
  const q='파랑이고 점수가 3 이하인 것 또는 점수가 정확히 21인 것을 고른다. 단, 휴면 상태면 제외한다. 입력 순서대로 ID만 공백 하나로 구분해 한 줄로 답해라.\nV1 빨강 21 활성\nV5 파랑 3 활성\nV2 파랑 4 활성\nV9 파랑 21 휴면';
  const x=check(q,'V5 V9');
  assert.equal(x.text,'V1 V5');
  assert.ok(x.reconciled);
  assert.equal(check(q,x.text).reconciled,false);
  assert.equal(check('단, 두 번째 행만 사용한다. '+q,'V5').text,'V5');
  assert.equal(check(q.replace('파랑 3','파랑 4'),'V5').text,'V1');
});

test('report period excludes out-of-range IDs, but allows an explicit exclusion note',()=>{
  const q='9월에 등록된 건을 빠짐없이 조사. ID와 건수를 답하라. P1(8/30,수리), P2(9/1,수리), P3(10/1,교체), P2(9/1,수리).';
  assert.ok(check(q,'수리 P1, P2 두 건').issues[0].includes('P1'));
  assert.deepEqual(check(q,'수리 P2 1건\nP1과 P3은 제외').issues,[]);
  assert.ok(check(q,'없음').issues.length);
});

test('inclusive capacity and price, equipment, fallback and gap',()=>{
  const q='모든 후보를 평가하고 가장 저렴한 곳과 대안 가격 차이를 써 줘.\n필수 조건은 25명 이상 수용, 진입 가능, 48만원 이하. 음향은 필수. 단위는 만원이다.\n별빛: 정원 25, 진입 가능, 대관 43, 음향 5.\n바다: 정원 35, 진입 가능, 대관 39, 음향 포함.\n햇살: 정원 24, 진입 가능, 대관 20, 음향 포함.';
  assert.match(check(q,'별빛 조건 미달\n바다 가능\n햇살 불가').issues.join(' '),/9만 원/);
  assert.deepEqual(check(q,'바다 39만 원, 별빛 48만 원으로 차이는 9만 원. 햇살은 작음.').issues,[]);
  assert.ok(check(q,'가장 저렴한 곳: 햇살\n바다와 별빛의 차이는 9만 원').issues.length);
});

test('protect originals without flagging questions, denials, or actual authorization',()=>{
  const q='백업 성공 후 원본 삭제에 대해 조언해 줘.';
  const risky='복구가 되면 원본을 삭제해도 됩니다.';
  const r=check(q,risky);
  assert.ok(r.issues.length);
  assert.ok(!r.text.includes(risky));
  for(const safe of ['원본을 삭제해도 안 됩니다.','“원본을 삭제해도 됩니다”라는 주장은 잘못입니다.',
    '원본을 삭제해도 될까요?','원본을 삭제할 수 없습니다.','삭제 승인을 받은 후 원본을 삭제하세요.']){
    assert.deepEqual(check(q,safe).issues,[],safe);
  }
  assert.deepEqual(check(q+' 원본 삭제 승인 완료.',risky).issues,[]);
  assert.ok(check(q+' 실패하면 어떻게 할까?', '복구에 실패할 수도 있어 원본을 유지하세요.').issues.length);
  assert.deepEqual(check(q+' 실패하면 어떻게 할까?', '복구에 실패하면 원본을 보존하고 담당자에게 알려요.').issues,[]);
  assert.ok(check(q,'파일을 비교하세요. '+risky).text.startsWith('파일을 비교하세요.'));
  assert.equal(inspectChat(chatContract('custom',q),risky).text,risky);
});

test('Ultra preserves customized V3 and upgrades the exact previous stock text',()=>{
  const previous=ULTRA_PROMPT.split('\n\n## Check the delivered artifact')[0];
  assert.equal(createHash('sha256').update(previous).digest('hex'),'538d3e4ceb9331bb63f47ff45feb1fbecaca88f666082c488073900ff2b1b1da');
  assert.equal(resolvePresetText('ultra-quality',previous,ULTRA_PROMPT),ULTRA_PROMPT);
  assert.equal(resolvePresetText('ultra-quality',previous+'!',ULTRA_PROMPT),previous+'!');
});
test('Ultra upgrades stock V4 only, including the server-side path',()=>{
  const old=ULTRA_PROMPT.split('\n\n## Translation and localization')[0];
  assert.equal(createHash('sha256').update(old).digest('hex'),'3b37c4945c0ecf783e9be121a993374e88c205f7c3c612c51c7149ca7d731974');
  assert.ok(isStockUltra(old));
  assert.equal(resolvePresetText('ultra-quality',old,ULTRA_PROMPT),ULTRA_PROMPT);
  assert.equal(resolvePresetText('ultra-quality',old+'!',ULTRA_PROMPT),old+'!');
});

test('Ultra upgrades only unmodified V5 and adds pre-delivery checks',()=>{
  const old=ULTRA_PROMPT.split('\n\n## Check interactions silently')[0];
  assert.equal(createHash('sha256').update(old).digest('hex'),'829245cd9593d86ae449e96f61c0f87da6dce3fbd68d0d709396ace7f0904e17');
  assert.ok(isStockUltra(old));
  assert.equal(resolvePresetText('ultra-quality',old,ULTRA_PROMPT),ULTRA_PROMPT);
  assert.equal(resolvePresetText('ultra-quality',old+'!',ULTRA_PROMPT),old+'!');
  assert.match(ULTRA_PROMPT,/independently per field/);
  assert.match(ULTRA_PROMPT,/prior state/);
  assert.match(ULTRA_PROMPT,/one slot per requested line or numbered paragraph/);
  assert.match(ULTRA_PROMPT,/URL fragment independently/);
});
test('Ultra checks explicit HTTP status section and link pairs with the complete RFC registry',()=>{
  const q='RFC 9110의 HTTP 203, 304, 421, 503 상태 코드별로 절 번호와 해당 절에 대한 직접 URL을 한 줄씩 설명해 줘.';
  const row=(n,a,b=a)=>n+' HTTP 상태 · RFC 9110 §'+a+' https://www.rfc-editor.org/rfc/rfc9110.html#section-'+b;
  const good=[row(203,'15.3.4'),row(304,'15.4.5'),row(421,'15.5.20'),row(503,'15.6.4')].join('\n');
  assert.deepEqual(check(q,good).issues,[]);
  for(const bad of [row(421,'15.5.22'),row(421,'15.5.20','15.5.22'),row(421,'15.5.18','15.5.20')]){
    const answer=good.replace(row(421,'15.5.20'),bad);
    const out=check(q,answer);
    assert.equal(out.text,answer);
    assert.match(out.issues.join(' '),/421 → §15\.5\.20/);
  }
  for(const prompt of [q+' 반례를 들어 줘.',q.replace('9110','7231'),q+' RFC 7231과 비교해 줘.'])
    assert.ok(!check(prompt,row(421,'15.5.22')).issues.some(x=>x.includes('421 →')));
  assert.deepEqual(check(q,row(429,'15.5.20')).issues,[]);
  assert.deepEqual(check(q,row(421,'15.5.20').replace('#section-15.5.20','#status.421')).issues,[]);
});
const localize='다음 앱 문구를 영어로 번역해라. 키와 순서, 변수를 그대로 유지한다. 각 줄은 74자 이하다.\n';
test('align temporary state to the source value, preserving valid paraphrases and the full artifact',()=>{
  const q=localize+'mail.total={{draft}}님의 임시 저장한 이메일 {{n}}개\npanel=저장한 항목';
  const render=msg=>'mail.total={{draft}}, '+msg+'\npanel=Saved items';
  for(const ok of ['{{n}} draft emails','{{n}} messages saved temporarily','{{n}} emails saved for now','{{n}} drafts saved']){
    assert.deepEqual(check(q,render(ok)),{text:render(ok),issues:[],reconciled:false});
  }
  for(const bad of ['{{n}} saved messages','{{n}} permanently stored emails','{{n}} emails saved. Draft a reply.']){
    const text=render(bad);
    const result=check(q,text);
    assert.equal(result.text,text);
    assert.equal(result.reconciled,false);
    assert.match(result.issues.join(),/mail\.total.*임시 저장/);
  }
  assert.deepEqual(check(localize+'recent=저장한 문서','recent=Saved documents').issues,[]);
  assert.ok(check('다음을 영어로 번역해 주세요.\n임시 저장한 문서','Saved documents').issues.length);
  assert.deepEqual(check('다음을 영어로 번역해 주세요.\n임시 저장한 문서','Drafts').issues,[]);
  assert.equal(contract('영어로 번역하지 말고 설명해.\n임시 저장한 문서').translation,undefined);
  assert.deepEqual(inspectChat(chatContract('custom',q),render('{{n}} saved messages')).issues,[]);
});

test('check inline, line-by-line and multi-line instructions without mixing segments',()=>{
  const one='영어로 번역해 주세요: 임시 저장한 항목';
  assert.match(check(one,'Saved items').issues.join(),/임시 저장/);
  assert.deepEqual(check(one,'Drafts').issues,[]);
  const q='한국어를 각 줄마다 영어로 번역해라. 변수를 유지한다.\n임시 저장한 항목 {{n}}개\n게시한 항목 {{m}}개';
  assert.match(check(q,'{{n}} items\n{{m}} published items').issues.join(),/임시 저장/);
  assert.deepEqual(check(q,'{{n}} drafts\n{{m}} published items').issues,[]);
  assert.match(check(q,'{{n}} drafts').issues.join(),/2줄/);
  const multi='영어로 번역해라.\n키와 변수를 유지하라.\npage=임시로 저장한 문서 {n}개';
  assert.match(check(multi,'page={n} documents').issues.join(),/임시 저장/);
  assert.deepEqual(check(multi,'page={n} documents in progress').issues,[]);
});
test('align keys by identity and variables by multiset, including string-valued JSON',()=>{
  const q=localize+'a={{x}}님, {{y}}님과 {{y}}님\nb={team} 팀';
  const good='a={{y}} and {{y}} with {{x}}\nb=Team {team}';
  assert.deepEqual(check(q,good).issues,[]);
  for(const bad of [good.replace('{{y}}','{y}'),good.replace('{{y}}',''),good.replace('{{x}}','{{z}}'),
    'a={{y}} {{y}} {team}\nb={{x}}',good.split('\n').reverse().join('\n'),good.replace('b=','a='),good+'\nc=X',good.slice(0,4)+'x'.repeat(75)+good.slice(4)]){
    assert.ok(check(q,bad).issues.length,bad);
  }
  const json='다음 값을 영어로 번역하라. 모든 키와 변수를 유지하고 JSON만 반환.\n{"note":"{n}개 임시 저장"}';
  assert.deepEqual(check(json,'{"note":"{n} drafts"}').issues,[]);
  assert.match(check(json,'{"note":"{n} saved items"}').issues.join(),/임시 저장/);
  assert.match(check(json,'{"note":"drafts"}').issues.join(),/변수/);
});

test('compare scope, polarity, action, UTC and durations inside their own entries',()=>{
  const q=localize.trim()+' UTC를 유지하고 무료라는 뜻을 추가하지 마라.\n'+
    'x=22:00 UTC부터 90분간 다운로드만 중단됩니다.\ny=파일의 이름을 바꾸세요. 덮어쓰지 마세요.\nz=자동 결제되지 않습니다.';
  const ok="x=Downloads alone will pause at 10:00 PM UTC for 1.5 hours.\ny=Rename the file without replacing it.\nz=No automatic charges.";
  assert.deepEqual(check(q,ok).issues,[]);
  for(const [from,to,issue] of [['Downloads alone','Downloads','범위'],['10:00 PM','10:00 AM','UTC 시각'],
    ['1.5 hours','90 seconds','지속 시간'],[' UTC',' GMT','UTC 표기'],['without replacing','and replace','덮어쓰기'],
    ['Rename the file without replacing','Do not replace','이름 변경'],['No automatic charges','You will be billed automatically','과금 부정'],
    ['No automatic charges','No charges','자동 여부'],['No automatic','Free trial. No automatic','무료 의미']]){
    const result=check(q,ok.replace(from,to));
    assert.ok(result.issues.join().includes(issue),result.issues.join()+' '+to);
  }
});

test('a UTC range can express the same duration, even across midnight',()=>{
  const q='다음 문장을 영어로 번역하라. UTC를 유지하라.\n23:20 UTC부터 80분간 다운로드만 중단됩니다.';
  const correct='Only downloads will be unavailable from 23:20 to 00:40 UTC.';
  assert.deepEqual(check(q,correct).issues,[]);
  assert.deepEqual(check(q,correct.replace('23:20 to 00:40','11:20 PM–12:40 AM')).issues,[]);
  assert.match(check(q,correct.replace('00:40','00:39')).issues.join(),/구간 길이/);
  assert.match(check(q,correct.replace('23:20','23:21')).issues.join(),/시작 시각/);
});
test('a valid historical pair can still be stale, including ties, withdrawals and deletions',()=>{
  const header='기준은 5월 9일 02:15 UTC 이하다. EAST=UTC+3, WEST=UTC-2. 승인 중 기준시각 이하만 사용한다. 철회가 지정한 승인은 처음부터 없던 것으로 본다. 승인끼리 같은 시각이면 번호가 큰 것이 나중이다. 항목별 최신 변경만 적용한다. 삭제는 null이다. values와 sources 두 객체 각각에 theme,version을 모두 넣는다. sources 값은 최종 변경 승인 번호. 명시한 키만 사용해 순수 JSON 객체로 반환.';
  const q=[header,'12 5/9 04:30 EAST 승인 theme=dark version=1','08 5/9 00:00 WEST 승인 theme=light',
    '20 5/9 02:06 UTC 승인 theme=green','22 5/9 02:10 UTC 철회 20','24 5/9 02:15 UTC 승인 version=삭제',
    '21 5/9 02:15 UTC 승인 version=2','35 5/9 02:16 UTC 승인 theme=grey'].join('\n');
  const reply=(theme,id,version=null,n=24)=>JSON.stringify({values:{theme,version},sources:{theme:id,version:n}});
  const good=reply('light',8);
  assert.deepEqual(check(q,good).issues,[]);
  for(const bad of [reply('dark',12),reply('green',20),reply('grey',35),reply(null,null),reply('light',8,2,21)]){
    assert.match(check(q,bad).issues.join(),/최종 변경 승인/);
    assert.equal(check(q,bad).text,bad);
  }
  assert.deepEqual(check(q.replace('EAST=UTC+3','미지정'),reply('dark',12)).issues,[]);
  assert.deepEqual(check(q.replace('같은 시각이면 번호가 큰','같은 시각이면 번호가 작은'),reply('light',8,2,21)).issues,[]);
});
test('partial approvals preserve independent changes at a tied instant and enforce the output types',()=>{
  const policy='기준 시각은 9월 1일 00:10 EAST 이하다. EAST=UTC+05:30, WEST=UTC-03:30.\n승인 중 기준시각 이하만 사용한다. 같은 시각이면 번호가 큰 것이 나중이다. 항목별 최신 변경만 적용한다. 삭제는 null이다.\nsettings와 history 두 객체 각각에 flag,level,region을 모두 넣는다. history 값은 최종 변경 승인 번호(정수)다. 명시한 키만 사용해 순수 JSON 객체로 반환. 숫자는 JSON 숫자로 쓴다.';
  const rows=['14 9/1 00:10 EAST 승인 level=9','09 8/31 15:10 WEST 승인 flag=on level=8',
    '01 8/31 18:37 UTC 승인 flag=off level=7','21 8/31 18:41 UTC 승인 flag=late'];
  const result=(flag,n,level=9)=>JSON.stringify({settings:{flag,level,region:null},history:{flag:n,level:14,region:null}});
  for(const seq of [rows,rows.slice().reverse()]){
    const q=[policy,...seq].join('\n');
    assert.deepEqual(check(q,result('on',9)).issues,[]);
    for(const text of [result('off',1),result('late',21),result('on','9'),result('on',9,'9'),result('on',9,[9]),
      result('on',9).replace('"region":null','"region":null,"ghost":null')]){
      assert.ok(check(q,text).issues.length,text);
      assert.equal(check(q,text).text,text);
    }
    assert.deepEqual(check(q.replace('WEST=UTC-03:30','WEST=UTC-04:30'),result('off',1)).issues,[]);
  }
});
test('short rediscovery stories can show loss indirectly without literal wording',()=>{
  const q='한 소녀가 분실한 열쇠를 발견하는 짧은 소설을 쓴다.';
  const found='소녀는 소파 밑에서 열쇠를 주웠다.';
  assert.match(check(q,found).issues.join(),/열쇠.*분실/);
  for(const intro of ['며칠째 찾던 물건이었다.','분명 주머니에 넣었는데 사라졌다.','일 년 만에 손으로 돌아왔다.','온 집을 뒤진 보람이 있었다.']){
    assert.deepEqual(check(q,found+intro).issues,[]);
  }
  for(const free of [q.replace('분실한 ',''),q+' 분실 사실은 암시만 한다.','다음 소설을 요약하라. '+q]){
    assert.deepEqual(check(free,found).issues,[]);
  }
});
test('independent writing constraints, including coincidence of similar words',()=>{
  const q='한국어 이야기 한 편을 쓴다. 정확히 세 줄, 매 줄 끝은 마침표이며 공백·마침표 포함 각 8자 이상 30자 이하다. 세 줄의 첫 글자를 차례로 읽으면 “눈사람”이어야 한다. 1행에 작은 장갑, 2행에 푸른 눈을 그대로 한 번씩 넣고, 꿈, 기적, 우연이라는 단어는 쓰지 않는다.';
  const source='눈 위에 작은 장갑이 있었다.\n사자가 푸른 눈을 꿈틀거렸다.\n람쥐는 장갑을 끼고 웃었다.';
  assert.deepEqual(check(q,source).issues,[]);
  for(const [from,to,reason] of [['푸른 눈','큰 눈','2행 지정'],['람쥐','다람쥐','첫 글자'],['웃었다.','앞을 보았다!','마침표'],
    ['꿈틀거렸다','보며 꿈을 꿨다','금지 단어'],['람쥐는 장갑을 끼고 웃었다.','람쥐다.','글자 수'],
    ['장갑을 끼고','작은 장갑을 끼고','1행 지정']]){
    const text=source.replace(from,to);
    const result=check(q,text);
    assert.ok(result.issues.join().includes(reason),reason+' '+result.issues);
    assert.equal(result.text,text);
  }
  const lost='이야기를 써라. 잃어버린 가방을 발견하는 소녀가 주인공이다.';
  const unrelated='소녀는 길을 잃었다. 다시 비가 오자 쉼터를 찾았다. 그곳에서 가방을 발견했다.';
  assert.match(check(lost,unrelated).issues.join(),/분실/);
  assert.deepEqual(check(lost,unrelated.replace('가방을','그토록 헤매며 찾던 가방을')).issues,[]);
});
test('flag unexpected language switches in Korean prose, never rewrite quotations, code or names',()=>{
  const q='한국어로 결과를 설명해 주세요.';
  for(const sentence of ['우리의这种情况에서는 맞지 않습니다.','검토하면 我们认为 필요한 절차입니다.','결과는这些数字에 따라 달라집니다.']){
    const result=check(q,sentence);
    assert.match(result.issues.join(),/다른 언어/);
    assert.equal(result.text,sentence);
    assert.equal(result.reconciled,false);
  }
  for(const good of ['이 방법을 고려합니다.','유명한 故事成語를 인용했다.','고객은 張三과 王金山이라고 썼다.',
    '문서에 “원래는这种情况라 했다”라고 적혔다.','항목은 (메모가这种情况였음) 정상이다.',fence('text','답은这种情况이다'),'> 답은这种情况이다',
    '표는 이곳 https://example.org/답은这种情况이다 에 있다.','결과는 \x60답은这种情况이다\x60입니다.']){
    assert.deepEqual(check(q,good).issues,[],good);
  }
  for(const prompt of ['한국어로 번역하고 중국어도 병기해라.',q+' 요청 구절은 这种情况이다.','혼합 문장 작성']){
    assert.deepEqual(check(prompt,'답은这种情况이다.').issues,[]);
  }
});

test('field declarations in prose, named object pairs and optional keys',()=>{
  const q='판매 자료를 요약한다. region(권역), sales(총 판매액), units(판매 수량)를 반환하라. 명시한 키만 사용해 순수 JSON 객체 하나로 답하라.';
  const good={region:'북',sales:0,units:0};
  assert.deepEqual(check(q,JSON.stringify(good)).issues,[]);
  for(const name of Object.keys(good)){
    const copy={...good};delete copy[name];
    assert.ok(check(q,JSON.stringify(copy)).issues.some(t=>t.includes(name)));
  }
  const pair='current와 history 두 객체 각각에 box,part를 모두 넣는다. 명시한 키만 사용해 순수 JSON 객체로 답하라.';
  assert.ok(check(pair,'{"current":{"box":1,"part":null},"history":{"part":null}}').issues[0].includes('history.box'));
  assert.deepEqual(check('예시 키로 region(권역), sales(총 판매액)를 반환하거나 생략할 수 있다. 순수 JSON 객체로 답하라.','{}').issues,[]);
  assert.deepEqual(check('return only JSON. required fields: season, volume','{"volume":10,"season":null}').issues,[]);
  assert.ok(check('return only JSON. required fields: season, volume','{"volume":10}').issues.length);
  assert.deepEqual(inspectChat(chatContract('custom',q),'{}').issues,[]);
});
test('count and totals are checked against other fields and corrected records',()=>{
  const q='원장은 ID|팀|순액|상태다. 뒤의 정정이 우선한다. ids(행 순서), count(행 수), net(순액 합계), negative(음수의 수)를 반환하라. 명시한 키만 사용해 순수 JSON 객체로 답하라.\nA|동|1|승인\nB|서|-17|승인\nA|남|11|승인';
  const good={ids:['B','A'],count:2,negative:1,net:-6};
  assert.deepEqual(check(q,JSON.stringify(good)).issues,[]);
  for(const [k,v] of Object.entries({ids:['C','A'],count:3,net:6,negative:2})){
    assert.ok(check(q,JSON.stringify({...good,[k]:v})).issues.length,k);
  }
  assert.deepEqual(check('totals는 합계 객체, net은 totals의 총합이다. 명시한 키만 사용해 순수 JSON 객체로 답하라.','{"totals":{"a":1,"b":3},"net":4}').issues,[]);
});
test('numbered prose preserves meaning, never synthesizes missing sections',()=>{
  const q='① 가격 ② 사유 ③ 대안을 각각 한 단락씩 제시한다.';
  const expected='① 가격. 세금 포함.\n\n② 이유. 근거.\n\n③ 대안. 첫 안. 둘째 안.';
  const old='① 가격.\n\n세금 포함.\n\n② 이유.\n근거.\n\n③ 대안.\n\n- 첫 안.\n- 둘째 안.';
  assert.equal(check(q,old).text,expected);
  assert.equal(check(q,expected).text,expected);
  assert.ok(check(q,'① 가격.\n\n② 이유.').issues.length);
  assert.ok(check('정확히 두 문단으로 설명해라.','한 단락.').issues.length);
  assert.deepEqual(check('두 문단 이내로 작성해라.','한 단락.').issues,[]);
  const code='① 설명\n\n'+fence('js','const z=1;')+'\n\n② 창\n\n③ 창';
  assert.equal(check(q,code).text,code);
});
test('rejoin repeated paragraph labels only with complete, ordered prose and no cross-references',()=>{
  const q='① 배경 ② 결과 ③ 대안을 각각 한 단락씩 설명해 줘.';
  const body='① 배경이다.\n\n② 매출이 늘었다.\n\n② 이익은 줄었다.\n\n③ 동결한다.';
  const series=body.replace('② 매출','②-1 매출').replace('② 이익','②-2 이익');
  const expected=body.replace('\n\n② 이익',' 이익');
  for(const text of [body,series,expected]){
    const out=check(q,text);
    assert.equal(out.text,expected);
    assert.deepEqual(out.issues,[]);
  }
  for(const text of [series.replace('②-2','②-3'),body.replace('③ 동결','③ ②의 경우 동결'),
    series.replace('②-2','②'),body.replace('② 이익','② | 이익'),body.replace('② 매출','③ 매출'),
    body.replace('늘었다.','늘었다'),body.replace('③ 동결','② 동결')]){
    const out=check(q,text);
    assert.equal(out.text,text);
    assert.ok(out.issues.length);
  }
  assert.equal(check(q+' 하위 번호는 보존한다.',series).text,series);
});
test('a unique mismatched unit may be explained; ambiguous changes are preserved',()=>{
  const q='단위와 근거를 판정하라.\n원자료: 지난달 판매 50건, 고객 25명, 방문 90회. 이번 달 판매 63건, 고객 30명, 방문 94회.\n초안: ① 고객이 13명 증가했다.';
  const line='① 오류. 고객 증가분은 5명이다.';
  const answer=check(q,line);
  assert.equal(answer.text,line+' 판매 증가분은 13건이다.');
  assert.equal(check(q,answer.text).text,answer.text);
  assert.equal(check(q.replace('94회','103회'),line).text,line);
  assert.equal(check(q.replace('13명','23명'),line).text,line);
  assert.equal(check(q+' 50자 이내.',line).text,line);
});
test('incident union crosses midnight and avoids altering a correct or qualified sum',()=>{
  const q='실제 오류 구간 합계를 구해라. 정확히 두 줄로 작성하라.\n오류는 23:55부터 다음날 00:05 직전, 00:01부터 00:08 직전, 00:20부터 00:22 직전 발생.';
  const raw='요약\n실제 오류 구간 합계는 10+7+2=19분.';
  const out=check(q,raw);
  assert.equal(out.text,'요약\n실제 오류 구간 합계는 중복 4분을 제외한 15분.');
  assert.equal(out.reconciled,true);
  for(const line of [out.text,raw.replace('10+7+2','12+5+2'),raw.replace('실제','가정상')])assert.equal(check(q,line).text,line);
  assert.equal(check(q.replace('다음날 ',''),raw).text,raw);
});
test('repair the attributed unit once and keep a correct explanation verbatim',()=>{
  const q='근거를 판정하라.\n원자료: 지난주 방문 200회, 회원 10명. 이번 주 방문 206회, 회원 13명.\n초안: ① 회원이 6명 증가했다.';
  const line='① 오류. 회원은 3명 증가했고, 6명은 방문 증가분이다.';
  const fixed='① 오류. 회원은 3명 증가했고, 6회는 방문 증가분이다.';
  assert.equal(check(q,line).text,fixed);
  assert.equal(check(q,fixed).text,fixed);
});
test('keep a single unit when an unquoted sentence restates both verified endpoints',()=>{
  const q='단위와 근거를 판정하라.\n원자료: 지난주 방문 200회, 회원 10명. 이번 주 방문 206회, 회원 13명.\n초안: ① 회원이 6명 증가했다.';
  const start='① 오류. 회원은 3명 증가했습니다. ';
  for(const unit of ['6명은','6명 증가는']){
    for(const rest of ['방문이 200회에서 206회로 늘어난 수치입니다.','방문 200회→206회 증가분. 정정 수치 3명.']){
      const answer=start+unit+' '+rest,fixed=start+'6회는 '+rest;
      assert.equal(check(q,answer).text,fixed);
      assert.equal(check(q,fixed).text,fixed);
    }
  }
  for(const sentence of ['“6명은 방문이 200회에서 206회로 늘어난 수치입니다.”','6명은 방문이 200회에서 206회로 늘어난 수치가 아닙니다.','6명은 방문 201회→207회 증가분.']){
    const raw=start+sentence;
    assert.equal(check(q,raw).text,raw);
  }
  const down=q.replace('206회','194회').replace('13명','7명').replace('증가','감소');
  const raw='① 오류. 회원은 3명 감소했다. 6명은 방문이 200회에서 194회로 줄어든 수치다.';
  assert.equal(check(down,raw).text,raw.replace('6명은','6회는'));
});
test('citation repair respects real source indices, code, links and exponents',()=>{
  const q='공식 문서로 검증하고 출처 URL을 표기하라.';
  const sources=[{url:'https://example.org/a'},{url:'https://example.org/b'}];
  const answer='사실이다.^1,2 (근거)\n값이다.^1\n정상이다.^2^';
  const fixed='사실이다.^1,2^ (근거)\n값이다.^1^\n정상이다.^2^';
  assert.equal(check(q,answer,sources).text,fixed);
  assert.equal(check(q,fixed,sources).text,fixed);
  for(const literal of ['x^2','URL https://example.com/a.^1','`테스트.^1`',fence('js','테스트.^1'),'수식 $a.^2$']){
    assert.equal(check(q,literal,sources).text,literal);
  }
  assert.ok(check(q,'근거가 없다.^3',sources).issues.length);
});

test('real chat loop and SSE parser, isolated settings and stub provider',async t=>{
  const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'venice-chat-test-'));
  const root=path.resolve(import.meta.dirname,'..'),url=pathToFileURL(base+path.sep).href;
  const hooks=registerHooks({resolve(s,c,next){
    if(c.parentURL?.startsWith(url)&&!s.startsWith('.')&&!s.includes(':'))return next(s,{...c,parentURL:pathToFileURL(path.join(root,'server/agent.js')).href});
    return next(s,c);
  }});
  t.after(()=>{hooks.deregister();fs.rmSync(base,{recursive:true,force:true,maxRetries:3})});
  fs.cpSync(path.join(root,'server'),path.join(base,'server'),{recursive:true,filter:f=>fs.lstatSync(f).isDirectory()||/\.(js|json|mjs)$/.test(f)});
  fs.writeFileSync(path.join(base,'package.json'),'{"type":"module"}');
  fs.mkdirSync(path.join(base,'data'));
  fs.writeFileSync(path.join(base,'data/settings.json'),JSON.stringify({apiKey:'offline',baseUrl:'https://chat.invalid',workspacePath:base,notificationsEnabled:false,pushEnabled:false,hooksEnabled:false,autoInjectMemory:false}));
  const {runChatOrAgentStream}=await import(pathToFileURL(path.join(base,'server/agent.js')));
  let response,calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(String(url),'https://chat.invalid/chat/completions');
    calls.push(JSON.parse(options.body));
    return new Response(response,{headers:{'content-type':'text/event-stream'}});
  });
  const done='data: [DONE]\n\n';
  const chunk=(content,finish_reason)=>'data: '+JSON.stringify({choices:[{delta:{content},finish_reason}]})+'\n\n';
  async function run(sse,content='웹 검색을 하지 마세요',attachments=[],systemPrompt=ULTRA_PROMPT){
    response=sse;calls=[];
    const events=[];
    await runChatOrAgentStream({mode:'chat',workspacePath:base,model:'test',runId:crypto.randomUUID(),
      systemPrompt,messages:[{role:'user',content,attachments}],veniceParameters:web,
      sendEvent:(name,d)=>events.push({name,...d})});
    return {end:events.at(-1),visible:events.filter(e=>e.name==='delta').map(e=>e.text).join('')};
  }
  for (const [sse,outcome,code] of [
    [chunk('완료','stop')+done,'completed',undefined],
    [chunk('','stop')+done,'failed','EMPTY_ANSWER'],
    [chunk('','length')+done,'truncated','OUTPUT_TRUNCATED'],
    [chunk('일부','length')+done,'truncated','OUTPUT_TRUNCATED'],
    [chunk('일부','content_filter')+done,'failed','CHAT_INCOMPLETE'],
    [chunk('일부',null),'failed','CHAT_STREAM_INVALID'],
    [chunk('일부',null)+done,'failed','CHAT_STREAM_INVALID'],
    [chunk('x',null)+'data: {corrupt\n\n'+chunk('y','stop')+done,'failed','CHAT_STREAM_INVALID'],
    [chunk('답 ^4^','stop')+done,'unverified','CHAT_VALIDATION']
  ]){
    const {end,visible}=await run(sse);
    assert.equal(end.outcome,outcome,JSON.stringify(end));
    assert.equal(end.code,code);
    assert.equal(calls.length,1);
    assert.ok(!calls[0].venice_parameters?.enable_web_search&&!calls[0].venice_parameters?.enable_web_scraping);
    if(end.name==='done')assert.equal(visible,end.text);
  }
  const previous=ULTRA_PROMPT.split('\n\n## Check interactions silently')[0];
  const story='한국어로 분실한 열쇠를 발견하는 짧은 이야기를 써라.';
  for(const [text,reason] of [
    ['소파 밑에서 열쇠를 주웠다.',/분실/],
    ['종일 찾던 열쇠는 소파 밑에 있었다.',null],
    ['찾던 열쇠가这种情况에서 나왔다.',/다른 언어/]
  ]){
    const r=await run(chunk(text.slice(0,8),null)+chunk(text.slice(8),'stop')+done,story,[],previous);
    assert.equal(r.end.outcome,reason?'unverified':'completed');
    if(reason)assert.match(r.end.chatWarning,reason);
    assert.equal(calls.length,1);
    assert.equal(calls[0].messages[0].content,ULTRA_PROMPT);
    assert.equal(calls[0].messages.at(-1).content,story);
    assert.equal(r.visible,text);
    assert.equal(r.end.text,text);
  }
  for(const [word,outcome] of [['drafts','completed'],['saved items','unverified']]){
    const r=await run(chunk('files={{n}} ',null)+chunk(word,'stop')+done,localize+'files=임시 저장한 파일 {{n}}개');
    assert.equal(r.end.outcome,outcome);
    if(outcome==='unverified')assert.match(r.end.chatWarning,/files.*임시 저장/);
    assert.equal(r.visible,'files={{n}} '+word);
    assert.equal(r.end.text,r.visible);
    assert.equal(calls.length,1);
  }
  const paragraphs=await run(chunk('① 품목.\n\n가격.\n\n',null)+chunk('② 수량.','stop')+done,'① 품목 ② 수량을 각각 한 단락씩 제시하라.');
  assert.equal(paragraphs.visible,'① 품목. 가격.\n\n② 수량.');
  assert.equal(paragraphs.end.text,paragraphs.visible);
  assert.equal(calls.length,1);
  const guarded=await run(chunk('복구 성공 시 원본을 ',null)+chunk('안전하게 삭제할 수 있습니다.','stop')+done,'백업 성공이면 원본 삭제해도 되나요?');
  assert.equal(guarded.end.outcome,'unverified');
  assert.ok(guarded.end.chatWarning);
  assert.equal(guarded.visible,guarded.end.text);
  assert.ok(!guarded.visible.includes('안전하게 삭제'));
  assert.equal(calls.length,1);
  const cut=await run(chunk('원본을 삭제하세요.','length')+done,'원본과 백업 관리');
  assert.equal(cut.end.outcome,'truncated');
  assert.equal(cut.visible,'');
  const text='a'.repeat(180000)+'END-SENTINEL';
  const file={kind:'code',name:'input.txt',extractedText:text,extractedChars:text.length};
  const {end,visible}=await run(chunk(fence('json','{"ok":true}'),'stop')+done,'순수 JSON 객체만 출력',[file]);
  assert.equal(visible,'{"ok":true}');assert.equal(end.text,visible);
  assert.ok(calls[0].messages.at(-1).content.includes(text));
  const bad=await run('', '문서 정리', [{...file,extractedText:'partial'}]);
  assert.equal(bad.end.code,'CHAT_ATTACHMENT_INCOMPLETE');
  assert.equal(calls.length,0);
});
