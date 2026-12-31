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
  const src=fs.readFileSync(new URL('../server/ultraPrompt.js',import.meta.url),'utf8');
  const get=name=>src.split('const '+name+' = `')[1].split('`;')[0];
  const v1=get('ULTRA_V1').replace('$'+'{ULTRA_WEB_RESEARCH}',get('ULTRA_WEB_RESEARCH'));
  assert.equal(createHash('sha256').update(v1).digest('hex'),'f937fe100f0c69a9c5bba81178b6f5c59e9d031682b86db3c53f954b676428ce');
  for(const old of [v1,v1.replace(get('ULTRA_WEB_RESEARCH'),'')]){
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
  async function run(sse,content='웹 검색을 하지 마세요',attachments=[]){
    response=sse;calls=[];
    const events=[];
    await runChatOrAgentStream({mode:'chat',workspacePath:base,model:'test',runId:crypto.randomUUID(),
      systemPrompt:ULTRA_PROMPT,messages:[{role:'user',content,attachments}],veniceParameters:web,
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
  const text='a'.repeat(180000)+'END-SENTINEL';
  const file={kind:'code',name:'input.txt',extractedText:text,extractedChars:text.length};
  const {end,visible}=await run(chunk(fence('json','{"ok":true}'),'stop')+done,'순수 JSON 객체만 출력',[file]);
  assert.equal(visible,'{"ok":true}');assert.equal(end.text,visible);
  assert.ok(calls[0].messages.at(-1).content.includes(text));
  const bad=await run('', '문서 정리', [{...file,extractedText:'partial'}]);
  assert.equal(bad.end.code,'CHAT_ATTACHMENT_INCOMPLETE');
  assert.equal(calls.length,0);
});
