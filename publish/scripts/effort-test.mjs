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
 const current=sel('현재 대화 추론 강도')
 const close=async()=>{await b('닫기').click();await l('dialog').waitFor({state:'hidden'})}
 const send=async(value,text)=>{
   const n=await l('.theirs').count()
   const turns=async()=>await(await fetch(provider+'/efforts')).json()
   const start=(await turns()).length
   await l('textarea').fill(text)
   await b('메시지 전송').click()
   await l('.theirs .prose').nth(n).waitFor()
   await b('메시지 전송').waitFor()
   const calls=(await turns()).slice(start)
   console.log(text,calls)
   assert(calls.length)
   assert.equal(calls[0].effort,value)
 }
 const shot=async name=>{
   await p.mouse.move(0,0)
   await sleep(250)
   await p.screenshot({path:'.local/shots/'+name+'.png'})
   assert(await l('dialog[open],.think-body:not([hidden])').first().evaluate(d=>d.scrollWidth<=d.clientWidth+1))
 }
 const trigger=l('.think-trigger'),slider=p.getByRole('slider'),reset=b('기본 추론 강도 복원')
 let permission='ask',observed=''
 p.on('request',req=>{if(req.url().endsWith('/messages')&&req.method()==='POST')observed=req.postDataJSON().config.permissionMode})
 async function setMode(label,value){
   await b('설정').click()
   await b(label).click()
   await shot('permission-'+label)
   await b('저장').click()
   await l('dialog').waitFor({state:'hidden'})
   permission=value
   assert.equal((await(await fetch(root+'/api/settings')).json()).permissionMode,value)
 }
 async function check(level,text){
    observed=''
    await send(level,text)
    assert.equal(permission,observed)
    console.log('approval',observed)
 }
 const shown=async v=>p.waitForFunction(v=>document.querySelector('.think-trigger')?.textContent===v&&!document.querySelector('.submit')?.matches('[aria-label="응답 중지"]'),v)
 await p.goto(root)
 await shown('High')
 await setMode('Ask','ask')
 await trigger.click()
 await shot('slider-desktop')
 await slider.press('ArrowLeft')
 await shown('Low')
 await p.keyboard.press('Escape')
 await check('low','일반 대화 낮음 확인')
 await trigger.click()
 await slider.press('Home')
 await shown('None')
 await p.waitForFunction(()=>!document.querySelector('.think-range input')?.disabled)
 await p.reload()
 await shown('None')
 await check('none','일반 대화 추론 끄기 확인')
 await setMode('Auto','auto-edits')
 await b('에이전트 대화').click()
 await shown('High')
 await trigger.click()
 await slider.press('End')
 await shown('최고')
 await trigger.click()
 await check('max','에이전트 최고 단계 확인')
 await setMode('Full','full-auto')
 await p.reload()
 await shown('최고')
 await p.setViewportSize({width:390,height:844})
 await trigger.click()
 await reset.click()
 await shown('High')
 await p.waitForFunction(()=>!document.querySelector('.think-range input')?.disabled)
 await sleep(250)
 await p.screenshot({path:'.local/shots/slider-mobile.png'})
 await p.setViewportSize({width:320,height:600})
 const box=await slider.boundingBox()
 await p.mouse.move(box.x+box.width*.66,box.y+box.height/2)
 await p.mouse.down()
 await p.mouse.move(box.x+box.width*.34,box.y+box.height/2,{steps:6})
 await p.mouse.up()
 await shown('Low')
 await p.waitForFunction(()=>!document.querySelector('.think-range input')?.disabled)
 await p.screenshot({path:'.local/shots/slider-small.png'})
 assert(await l('.think-body').evaluate(d=>d.getBoundingClientRect().left>=0&&d.getBoundingClientRect().right<=innerWidth))
 await reset.click()
 await shown('High')
 await p.keyboard.press('Escape')
 await check('high','에이전트 기본값 복원 확인')
 await menu()
 await b('Test fixture').click()
 await l('dialog').waitFor({state:'hidden'})
 await shown('기본')
 await check(undefined,'미지원 모델의 강도 필드 생략 확인')
 await b('사이드바 열기').click()
 await setMode('Ask','ask')
 console.log('PASS')
} catch(e){if(p)console.error((await p.locator('body').innerText()).slice(-360));throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
