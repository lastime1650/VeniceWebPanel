import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const root='http://127.0.0.1:4859',provider='http://127.0.0.1:4858'
const settings=JSON.parse(readFileSync('.local/qa/data/settings.json'))
assert.equal(settings.baseUrl,provider+'/v1')
assert.equal(settings.workspacePath,resolve('.local/qa/workspace'))
const start=file=>spawn(process.execPath,['--no-turbo-fast-api-calls',file],{stdio:'inherit',windowsHide:true})
const servers=[]
let browser,p
async function wait(file,url){
 const child=start(file);servers.push(child)
 for(let i=0;i<80;i++){
   await sleep(160)
   assert.equal(child.exitCode,null)
   if(await fetch(url).then(r=>r.ok).catch(()=>false))return
 }
 throw Error('Server startup timeout')
}
try{
 await wait('scripts/fixture-provider.mjs',provider+'/efforts')
 await wait('.local/qa/scripts/serve.mjs',root+'/api/health')
 assert.equal((await (await fetch(root+'/api/settings')).json()).baseUrl,provider+'/v1')
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync']})
 p=await browser.newPage({viewport:{width:1360,height:890}})
 p.setDefaultTimeout(12000)
 const b=name=>p.getByRole('button',{name,exact:true}),l=q=>p.locator(q),sel=name=>p.getByRole('combobox',{name,exact:true})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const shot=async name=>{await p.mouse.move(0,0);await sleep(500);await p.screenshot({path:'.local/shots/response-'+name+'.png'})}
 const send=async t=>{await l('textarea').fill(t);await b('메시지 전송').click();await b('응답 중지').waitFor()}
 await p.addInitScript(()=>{
   window.EventSource=class extends EventSource{
     constructor(...args){
       super(...args)
       this.addEventListener('snapshot',e=>{
         if(!window.firstChunk&&JSON.parse(e.data).message?.content)window.firstChunk=performance.now()
       })
     }
   }
   new MutationObserver(()=>{
     const output=document.querySelector('.prose')?.textContent
     if(output){
       if(!window.firstPaint)window.firstPaint=performance.now()
       if(output.includes('^'))window.rawMarker=true
     }
   }).observe(document,{subtree:true,childList:true,characterData:true})
 })
 await p.goto(root)
 await l('.think-trigger').waitFor()
 await send('출처 렌더링 예시를 보여 줘.')
 await b('메시지 전송').waitFor()
 await p.waitForFunction(()=>!document.querySelector('.theirs[data-playing]')&&document.querySelector('.source-grid a'))
 const turn=(await (await fetch(provider+'/efforts')).json())[0]
 console.log('chat options',turn)
 const delay=await p.evaluate(()=>({ms:Math.round(window.firstPaint-window.firstChunk),raw:!!window.rawMarker}))
 console.log('initial buffer',delay)
 assert(!delay.raw&&delay.ms>=90&&delay.ms<900)
 assert(turn.citations&&turn.ordered)
 await shot('refs')
 assert.equal(await l('.source-grid a').count(),2)
 assert.deepEqual(await l('.prose sup a').allTextContents(),['1','2','3','1'])
 assert(!(await l('.prose').textContent()).includes('^'))
 assert.equal(await l('.prose table tr').count(),3)
 await b('모두 보기').click()
 assert.equal(await l('.source-grid a').count(),3)
 await p.reload()
 await l('.source-list').waitFor()
 await p.setViewportSize({width:390,height:844})
 await shot('mobile')
 assert(await l('.stream').evaluate(d=>d.scrollWidth<=d.clientWidth+1))
 await b('에이전트 대화').click()
 await send('brief.txt를 read_file로 읽고 제목만 알려줘.')
 await b('메시지 전송').waitFor()
 await p.waitForFunction(()=>!document.querySelector('.theirs[data-playing]')&&document.querySelector('.theirs .prose')?.textContent)
 assert.equal(await l('.activity').count(),1)
 assert.equal(await l('.tool').count(),0)
 await l('.activity>summary').click()
 await l('.tool summary').first().click()
 await l('.tool pre').first().waitFor()
 assert((await l('.tool').first().textContent()).includes('베네치아의 아침'))
 await shot('tools')
 console.log('PASS ordered sources, dedup, table, real local read_file, collapsed and expanded views')
 const first='먼저 자료를 확인합니다. '
 const last='정리했습니다. ^1^ ^8^ ^2^\n\n인라인 \x60^1^\x60 및 $x^2+y^2$.\n\n- [x] 완료\n- [ ] 검토\n\n\\[\\frac{1}{2}\\]\n\n\x60\x60\x60js\nconst str = "^1^";\n\x60\x60\x60\n\n[안전하지 않은 링크](javascript:alert(1))\n\n<img src=x onerror=alert(1)>'
 const sample={role:'assistant',id:'qa-a',content:first+last,reasoning:'요청 범위를 확인합니다.결과를 확인합니다.',outcome:'completed',
   parts:[{type:'reasoning',from:0,to:13},{type:'text',from:0,to:first.length},{type:'tools',ids:['t1']},{type:'reasoning',from:13,to:23},{type:'tools',ids:['t2','t3','t4']},{type:'text',from:first.length,to:first.length+last.length}],
   citations:[{url:'javascript:bad()'},{url:'https://example.org/ref',title:'ref'}],
   tools:[
     {id:'t1',name:'web_search',status:'done',args:{},output:JSON.stringify({web:{results:[{url:'https://example.org/one'},{url:'https://example.org/ref'},{url:'data:text/html,test'}]}})},
     {id:'t2',name:'web_scrape',status:'done',args:{url:'https://example.org/show'},output:'Test'},
     {id:'t3',name:'browser_read',status:'done',args:{},output:'URL: https://example.org/three\nTitle: Source 3\ntext'},
     {id:'t4',name:'browser_open',status:'error',args:{url:'https://example.org/error'},output:'Opened https://example.org/error\nTitle: No'}]}
 const session={id:'format-test',title:'Format QA',mode:'agent',model:turn.model,messages:[sample],updatedAt:new Date().toISOString()}
 await p.route('**/api/sessions',r=>r.fulfill({json:{data:[session]}}))
 await p.evaluate(()=>sessionStorage.setItem('pub.current','format-test'))
 await p.setViewportSize({width:1360,height:890})
 await p.reload()
 await l('.source-list').waitFor()
 await sleep(900)
 await shot('mixed')
 assert.equal(await l('.theirs .prose').count(),2)
 assert.equal(await l('.activity').count(),1)
 assert.equal(await l('.prose .katex').count(),2)
 assert.equal(await l('.prose sup a').count(),1)
 assert.equal(await l('.prose code').first().textContent(),'^1^')
 assert.equal(await l('.prose pre code').textContent(),'const str = "^1^";\n')
 assert.equal(await l('.prose img,.prose a[href^="javascript"],.prose script').count(),0)
 await b('모두 보기').click()
 assert.equal(await l('.source-grid a').count(),4)
 await l('.activity>summary').click()
 await l('.tool').first().waitFor()
 assert.equal(await l('.tool').count(),4)
 assert.equal(await l('.reason').count(),2)
 await l('.activity>summary').click()
 await l('.activity-inner').waitFor({state:'hidden'})
 sample.tools.push({id:'t5',name:'write_file',status:'approval',approvalId:'test',args:{path:'example.md'}})
 await p.reload()
 await l('.activity.waiting>summary').waitFor()
 assert.equal(await l('.tool').count(),0)
 await l('.activity>summary').click()
 await b('이번 실행 승인').waitFor()
 assert.equal(await l('.activity').count(),1)
 sample.tools=[]
 sample.content='기존 답변입니다. ^1^ 그리고 ^2, 3^'
 sample.citations=[];sample.parts=[]
 await p.reload()
 await l('.theirs .prose').waitFor()
 assert(!(await l('.theirs .prose').textContent()).includes('^'))
 assert.equal(await l('.source-list').count(),0)
 assert.deepEqual(errors,[])
 console.log('PASS mixed tool results, invalid sources, safe links, math and literal code')
} catch(e){if(p){console.error((await p.locator('body').innerText()).slice(-450));await p.screenshot({path:'.local/shots/response-error.png'})}throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
