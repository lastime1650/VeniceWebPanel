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
 const trigger=l('.think-trigger'),slider=p.getByRole('slider'),wave=l('canvas.effort-wave')
 const shot=async name=>{await p.mouse.move(0,0);await sleep(460);await l('.think-body').screenshot({path:'.local/shots/wave-'+name+'.png'})}
 const screenshot=async name=>{await p.mouse.move(0,0);await sleep(300);await p.screenshot({path:'.local/shots/wave-'+name+'.png'})}
 const pixels=()=>wave.evaluate(c=>c.toDataURL().slice(-13000))
 const checkLayout=async()=>assert(await l('.think-body').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>0&&r.bottom<innerHeight}))
 await p.goto(root)
 await trigger.waitFor()
 await b('에이전트 대화').click()
 await trigger.click()
 await slider.press('Home')
 const colors=new Set()
 for(const name of ['none','low','high','max']){
    if(name!=='none')await slider.press('ArrowRight')
    await shot(name)
    colors.add(await l('.think-model strong').evaluate(e=>getComputedStyle(e).color))
    assert.equal(await l('.think').getAttribute('data-level'),name)
    await checkLayout()
 }
 assert.equal(colors.size,4)
 const frame=await pixels()
 await sleep(130)
 assert.notEqual(await pixels(),frame)
 await b('퍼지스턴트 모드').click()
 await shot('persist')
 await p.setViewportSize({width:320,height:600})
 await checkLayout()
 await screenshot('phone')
 await p.emulateMedia({reducedMotion:'reduce'})
 await sleep(450)
 const fixed=await pixels()
 await sleep(170)
 assert.equal(await pixels(),fixed)
 await p.emulateMedia({reducedMotion:'no-preference'})
 await b('퍼지스턴트 모드').click()
 await b('기본 추론 강도 복원').click()
 await p.keyboard.press('Escape')
 await sleep(400)
 const frozen=await pixels()
 await sleep(180)
 assert.equal(await pixels(),frozen)
 console.log('PASS four palettes, animation, reduced motion, idle, bounds')
 const sessionUrl=async()=>root+'/api/sessions/'+await p.evaluate(()=>sessionStorage.getItem('pub.current'))
 const session=async()=> (await(await fetch(await sessionUrl())).json()).session
 const send=async text=>{
    await l('textarea').fill(text)
    const sent=p.waitForResponse(r=>r.url().endsWith('/messages')&&r.request().method()==='POST')
    await b('메시지 전송').click()
    assert((await sent).ok())
    await b('응답 중지').waitFor()
    await b('메시지 전송').waitFor()
    await sleep(420)
    const s=await session()
    assert.equal(s.autoCompactTokens,500000)
    assert.equal(await b('대화 압축').count(),0)
    assert(!/500,?000|500K|압축 기준/i.test(await l('body').innerText()))
    console.log(s.mode,text,s.messages.at(-1).usage?.last_prompt_tokens,s.archive?.total||0)
    return s
 }
 for(const mode of ['에이전트 대화','일반 대화']){
   if(mode==='일반 대화')await b(mode).click()
   const first=await send('자동 보관 테스트')
   assert.equal(first.mode,mode==='일반 대화'?'chat':'agent')
   if(mode==='일반 대화'){
     const legacy=await fetch((await sessionUrl())+'/prefs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({autoCompactTokens:0})})
     assert(legacy.ok)
     await p.reload()
     await l('.prose').first().waitFor()
     assert.equal((await session()).autoCompactTokens,0)
   }
   const before=await send('보관 직전 검사')
   assert.equal(before.messages.at(-1).usage?.last_prompt_tokens,499999)
   assert(!before.archive)
   const at=await send('보관 경계 검사')
   assert.equal(at.messages.at(-1).usage?.last_prompt_tokens,500000)
   assert(at.archive?.total>0)
   await b('이전 대화 복원').click()
   await b('복원').click()
   await l('.theirs .prose').nth(2).waitFor()
   assert.equal((await session()).messages.length,6)
 }
 assert.deepEqual(errors,[])
 console.log('PASS boundary and restore in both modes including old preference')
} catch(e){if(p)console.error((await p.locator('body').innerText()).slice(-190));throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
