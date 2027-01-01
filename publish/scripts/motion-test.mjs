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
 const menu=async()=>{await l('.model').click();await l('dialog').waitFor()}
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const trigger=l('.think-trigger'),toggle=b('퍼지스턴트 모드')
 const shown=v=>p.waitForFunction(v=>document.querySelector('.think-trigger')?.textContent===v,v)
 const shot=async name=>{await p.mouse.move(0,0);await sleep(350);await p.screenshot({path:'.local/shots/'+name+'.png'})}
 let request
 p.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/messages'))request=r.postDataJSON()})
 await p.goto(root)
 await shown('High')
 await trigger.click()
 assert.equal(await toggle.count(),0)
 await p.keyboard.press('Escape')
 await b('에이전트 대화').click()
 await shown('High')
 await trigger.click()
 await toggle.click()
 await shown('Persistant')
 await shot('persist-desktop')
 assert.equal(await p.getByRole('slider').getAttribute('aria-valuetext'),'High')
 await p.setViewportSize({width:320,height:600})
 await shot('persist-small')
 assert(await l('.think-body').evaluate(d=>d.getBoundingClientRect().left>=0&&d.getBoundingClientRect().right<=innerWidth))
 assert(await l('.actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
 await p.keyboard.press('Escape')
 await l('textarea').fill('느린 요청')
 await b('메시지 전송').click()
 await b('응답 중지').waitFor()
 await l('.theirs').first().waitFor()
 assert.equal(request.config.persistentMode,true)
 assert.equal(request.config.reasoningEffort,'high')
 await b('응답 중지').click()
 await b('메시지 전송').waitFor()
 await sleep(650)
 await p.reload()
 await shown('Persistant')
 await trigger.click()
 await toggle.click()
 await shown('High')
 await p.reload()
 await shown('High')
 await l('.theirs').first().waitFor()
 await sleep(400)
 await shown('High')
 console.log('Persistent on/off, request, restore and narrow layout passed')
 await p.setViewportSize({width:390,height:844})
 await b('일반 대화').click()
 await l('textarea').fill('motion-test')
 await b('메시지 전송').click()
 await p.waitForFunction(()=>Array.from(document.querySelectorAll('.ink-in')).some(s=>{const n=Number(getComputedStyle(s).opacity);return n>.12&&n<.9}))
 const frames=await p.evaluate(async()=>{
   const out=[]
   const t=performance.now()
   while(performance.now()-t<2850){
     await new Promise(requestAnimationFrame)
     const a=[...document.querySelectorAll('.ink-in')]
     const v=document.querySelector('.timeline')
     out.push([a.length,a.filter(e=>Number(getComputedStyle(e).opacity)<.99).length,v.scrollTop,document.querySelector('.prose')?.textContent.length])
   }
   return out
 })
 console.log('fade samples',frames.length,'frames with fade',frames.filter(x=>x[1]).length,'peak spans',Math.max(...frames.map(x=>x[0])),'scroll',frames.at(-1)[2])
 assert(frames.some(x=>x[2]>0))
 await p.screenshot({path:'.local/shots/motion-stream.png'})
 await l('.timeline').evaluate(d=>d.scrollTop=0)
 await sleep(200)
 await b('메시지 전송').waitFor()
 assert.equal(await l('.theirs[data-playing]').count(),1)
 await l('.theirs[data-playing]').waitFor({state:'detached',timeout:35000})
 assert.equal(await l('.timeline').evaluate(d=>d.scrollTop),0)
 assert.equal(await l('.ink-in').count(),0)
 assert.equal(await l('.prose strong').count(),44)
 assert.equal(await l('.prose pre code').textContent(),'const n = 42;\n')
 assert.equal(await l('.prose a').getAttribute('href'),'https://example.com')
 const text=await l('.prose').textContent()
 console.log('final DOM suffix',JSON.stringify(text.slice(-14)))
 assert(text.trimEnd().endsWith('마지막 토큰'))
 assert.equal(text.split('👩‍💻').length-1,44)
 await p.reload()
 await l('.prose').waitFor()
 assert.equal(await l('.ink-in').count(),0)
 assert.equal(await l('.prose').textContent(),text)
 console.log('stream content, manual scroll, cleanup and history passed',text.length)
 await p.emulateMedia({reducedMotion:'reduce'})
 await p.evaluate(()=>{window.faded=false;new MutationObserver(changes=>{if(document.querySelector('.ink-in'))window.faded=true}).observe(document.body,{subtree:true,childList:true})})
 await l('textarea').fill('모션 감소 확인')
 await b('메시지 전송').click()
 await l('.theirs .prose').nth(1).waitFor()
 await b('메시지 전송').waitFor()
 assert.equal(await p.evaluate(()=>window.faded),false)
 console.log('reduced motion passed')
 assert.deepEqual(errors,[])
} catch(e){if(p){console.error((await p.locator('body').innerText()).slice(-290));await p.screenshot({path:'.local/shots/motion-error.png'})}throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
