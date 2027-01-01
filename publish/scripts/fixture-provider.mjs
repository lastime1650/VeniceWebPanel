// Loopback responses for the isolated browser suite only.
import http from 'node:http'
import {randomUUID} from 'node:crypto'
const model='deepseek-v4-1-flash-1214-unrestricted'
const model_spec={name:'DeepSeek V4.1 Flash 1214 Unrestricted',availableContextTokens:1000000,maxCompletionTokens:64000,capabilities:{supportsReasoning:true,supportsFunctionCalling:true,supportsReasoningEffort:true,reasoningEffortOptions:['none','low','high','max'],defaultReasoningEffort:'high'}}
const turns=[]
const reply='**두 가지 변경 사항**이 있습니다.\n\n- 푸터에서 중복된 링크를 제거했습니다.\n- 작은 화면에서 메뉴가 줄바꿈되도록 수정했습니다.'
const pause=t=>new Promise(r=>setTimeout(r,t))
http.createServer(async(req,res)=>{
 let s='';for await(const part of req)s+=part
 function json(v){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(v))}
 if(req.url==='/efforts')return json(turns)
 if(req.url.startsWith('/v1/models'))return json({data:[{id:model,type:'text',model_spec},{id:'local-example',type:'text',model_spec:{...model_spec,name:'Test fixture',capabilities:{supportsFunctionCalling:true}}}]})
 if(req.url==='/v1/audio/transcriptions')return json({text:'음성 입력 확인'})
 if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end()}
 const q=JSON.parse(s),last=q.messages.at(-1),id=randomUUID()
 if(q.stream)turns.push({model:q.model,effort:q.reasoning_effort,citations:q.venice_parameters?.enable_web_citations,ordered:q.venice_parameters?.include_search_results_in_stream})
 const tool=q.tools?.find(x=>x.function.name==='read_file')&&last.role==='user'&&String(last.content).includes('brief.txt')
 const finish=tool?'tool_calls':'stop'
 const summary=q.messages.some(m=>JSON.stringify(m.content).includes('목표와 요청'))
 const content=summary?'## 목표와 요청\n사이트 변경 사항을 정리해 줘.\n## 사용자 메시지\n이전 내용을 2문장으로 간추려 줘.\n## 현재 상태\n푸터의 중복 링크 제거와 작은 화면의 메뉴 줄바꿈을 확인했습니다. 첨부한 자료는 sample.txt입니다.':last.role==='tool'?'파일에서 확인한 제목은 **베네치아의 아침**입니다.':reply
 const prompt=JSON.stringify(last.content)
 const reported=prompt.includes('보관 직전 검사')?499999:prompt.includes('보관 경계 검사')?500000:213
 const usage={prompt_tokens:reported,completion_tokens:55,total_tokens:reported+55}
 if(!q.stream)return json({id,model,choices:[{message:{role:'assistant',content},finish_reason:finish}],usage})
 res.writeHead(200,{'content-type':'text/event-stream'})
 const send=(delta,reason=null)=>res.write('data: '+JSON.stringify({id,model,choices:[{index:0,delta,finish_reason:reason}],...(reason?{usage}:{})})+'\n\n')
 send({role:'assistant',reasoning_content:'테스트용 추론 표시입니다. 요청한 자료의 제목과 변경 사항을 확인합니다.'})
 await pause(String(last.content).includes('느린 요청')?3500:360)
 if(prompt.includes('pace-')){
   const body='베네치아의 아침은 물결 위로 번지는 햇빛과 함께 시작됩니다. 운하를 따라 걸으면 작은 다리와 골목을 차례로 만날 수 있습니다. '.repeat(8)+'끝.'
   const steps=prompt.includes('pace-burst')?[[body.length,0]]:[[80,0],[60,155],[75,380],[170,90],[body.length,500]]
   let start=0
   for(const [size,wait] of steps){await pause(wait);send({content:body.slice(start,start+size)});start+=size}
   send({},finish);res.end('data: [DONE]\n\n');return
 }
 if(prompt.includes('출처 렌더링')){
   const refs=[
    {title:'베네치아 시립 미술관 안내',url:'https://example.org/museum'},
    {title:'대중교통 노선도',url:'https://example.com/ferry'},
    {title:'방문객 안내',url:'https://example.net/visit'},
    {title:'중복',url:'https://example.org/museum'}]
   send({content:'**베네치아 여행**을 준비하며 두 가지를 확인했습니다.\n\n먼저 미술관의 운영 시간을 확인하세요. ^1'})
   await pause(215)
   send({content:'^ 수상버스는 노선별로 시간표가 다릅니다. ^2, 3^\n\n'})
   await pause(160)
   send({content:'| 장소 | 이동 수단 |\n|---|---|\n| 산마르코 광장 | 수상버스 |\n| 미술관 | 도보 |\n\n이동 시간을 넉넉히 잡으세요. ^4^'})
   await pause(130)
   res.write('data: '+JSON.stringify({id,model,choices:[],venice_parameters:{web_search_citations:refs}})+'\n\n')
   send({},finish);res.end('data: [DONE]\n\n');return
 }
 if(JSON.stringify(last.content).includes('motion-test')){
   for(let i=1;i<=44;i++){
     send({content:'**단락 '+i+'** · 물결과 함께 서서히 나타나는 한국어 문장입니다. 🌊 Å 👩‍💻 '+('가나다라마바사 '.repeat(i%4))+'\n\n'})
     await pause(69)
   }
   send({content:'\x60\x60\x60js\nconst n = 42;\n\x60\x60\x60\n\n[확인](https://example.com)\n\n마지막 토큰'})
   send({},finish);res.end('data: [DONE]\n\n');return
 }
 if(tool)send({tool_calls:[{index:0,id:'call_'+randomUUID(),type:'function',function:{name:'read_file',arguments:'{"path":"brief.txt"}'}}]})
 else {send({content:content.slice(0,11)});await pause(180);send({content:content.slice(11)})}
 send({},finish);res.end('data: [DONE]\n\n')
}).listen(4858,'127.0.0.1')
