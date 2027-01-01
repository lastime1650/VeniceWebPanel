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
 const ctx=await browser.newContext({viewport:{width:1360,height:890}})
 p=await ctx.newPage()
 p.setDefaultTimeout(12000)
 const b=name=>p.getByRole('button',{name,exact:true}),l=q=>p.locator(q),sel=name=>p.getByRole('combobox',{name,exact:true})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const trigger=l('.approval-trigger'),pop=l('.approval-pop'),pick=name=>p.getByRole('menuitemradio',{name,exact:true})
 const mode=async()=> (await (await fetch(root+'/api/settings')).json()).permissionMode
 const open=async()=>{await trigger.click();await l('.approval-pop:popover-open').waitFor();await sleep(260)}
 const closed=async()=>{await pop.waitFor({state:'hidden'})}
 const check=async name=>{
   await p.mouse.move(0,0);await sleep(300)
   const dims=await pop.evaluate(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.right,r.bottom,innerWidth,innerHeight,el.scrollWidth-el.clientWidth]})
   console.log(name,dims)
   assert(dims[0]>=0&&dims[1]>=0&&dims[2]<=dims[4]+.1&&dims[3]<=dims[5]+.1&&dims[6]<=1)
   assert(await l('.actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   assert.equal(await l('.approval-pop [aria-checked=true]').count(),1)
   await p.screenshot({path:'.local/shots/approval-'+name+'.png'})
 }
 const set=async (name,key)=>{
   await pick(name).click()
   await closed()
   assert.equal(await mode(),key)
   assert.equal(await trigger.getAttribute('data-permission'),key)
 }
 await p.goto(root)
 await l('.think-trigger').waitFor()
 assert.equal(await l('button[aria-label="파일 첨부"] + .approval-trigger').count(),1)
 await open()
 await check('desktop')
 await set('나 대신 승인','auto-edits')
 await p.reload()
 await l('.approval-trigger[data-permission="auto-edits"]').waitFor()
 await b('설정').click()
 assert.equal(await b('Auto').getAttribute('aria-pressed'),'true')
 await l('dialog select').first().selectOption('dark')
 await b('저장').click()
 await l('dialog').waitFor({state:'hidden'})
 await b('에이전트 대화').click()
 await l('.think-trigger').click()
 await b('퍼지스턴트 모드').click()
 await p.waitForFunction(()=>document.querySelector('.think-trigger')?.textContent==='Persistant')
 await open()
 assert.equal(await l('.think-body').getAttribute('inert'),'')
 await set('전체 권한','full-auto')
 await p.setViewportSize({width:390,height:844})
 await open()
 await check('dark')
 await b('자세히 알아보기').click()
 await check('help')
 await p.keyboard.press('Escape')
 await closed()
 await p.setViewportSize({width:320,height:600})
 await open()
 await check('small')
 await set('승인 요청','ask')
 await p.route('**/api/settings',route=>route.request().method()==='POST'?route.fulfill({status:503,json:{error:'QA offline'}}):route.continue())
 await open()
 await pick('전체 권한').click()
 await pop.getByRole('alert').waitFor()
 assert.equal(await mode(),'ask')
 assert.equal(await trigger.getAttribute('data-permission'),'ask')
 await p.unroute('**/api/settings')
 await p.mouse.click(12,500)
 await closed()
 await trigger.focus()
 await p.keyboard.press('Enter')
 await sleep(300)
 await p.keyboard.press('ArrowDown')
 assert.equal(await p.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'나 대신 승인')
 await p.keyboard.press('Enter')
 await closed()
 assert.equal(await mode(),'auto-edits')
 await p.setViewportSize({width:780,height:390})
 await open()
 await check('short')
 assert(await pop.evaluate(el=>el.scrollHeight<=el.clientHeight+1))
 await set('승인 요청','ask')
 const other=await p.context().newPage()
 await other.goto(root)
 await other.locator('.approval-trigger[data-permission=ask]').waitFor()
 await open();await set('나 대신 승인','auto-edits')
 await other.locator('.approval-trigger[data-permission="auto-edits"]').waitFor({timeout:4500})
 await other.close()
 await open();await set('승인 요청','ask')
 console.log('Keyboard, shared tabs, failure, saved settings passed')
 assert.deepEqual(errors,[])
} catch(e){if(p){console.error((await p.locator('body').innerText()).slice(-270));await p.screenshot({path:'.local/shots/approval-error.png'})}throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
