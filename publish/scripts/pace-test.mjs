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
 await p.setViewportSize({width:390,height:844})
 await p.goto(root)
 await l('.think-trigger').waitFor()
 let previous=''
 const stats=[]
 for(const kind of ['burst','jitter']){
   if(kind==='jitter'){
     await b('사이드바 열기').click()
     await l('.new').click()
   }
   await p.evaluate(()=>{
     const times=window.samples=[]
     const get=()=>{
       const el=document.querySelector('.prose')
       const span=el?.querySelector('.ink-in')
       if(el)times.push([performance.now(),el.textContent.length,!!document.querySelector('[aria-label="응답 중지"]'),span?getComputedStyle(span).maskImage:''])
       if(!window.endPace)requestAnimationFrame(get)
     }
     window.endPace=false
     requestAnimationFrame(get)
   })
   await l('textarea').fill('pace-'+kind)
   await b('메시지 전송').click()
   await p.waitForFunction(()=>document.querySelector('.prose')?.textContent.length>=160)
   await p.mouse.move(0,0)
   await p.screenshot({path:'.local/shots/pace-'+kind+'.png'})
   await p.waitForFunction(()=>document.querySelector('.prose')?.textContent.trimEnd().endsWith('끝.')&&!document.querySelector('.theirs[data-playing]'))
   const data=await p.evaluate(()=>{
     window.endPace=true
     const a=window.samples.filter(q=>q[1]>0)
     const total=a.at(-1)[1]
     const length=a.find(q=>q[1]===total)[0]-a[0][0]
     const peak=Math.max(...a.map((q,i)=>q[1]-(a[i-1]?.[1]||0)))
     return {total,ms:Math.round(length),speed:Math.round((total-a[0][1])*1000/length),peak,
       diagonal:a.some(q=>q[3].includes('125deg')),afterEnd:a.some(q=>!q[2]&&q[1]<total-100),
       monotonic:a.every((q,i)=>q[1]>=(a[i-1]?.[1]||0))}
   })
   console.log(kind,data)
   assert(data.monotonic&&data.afterEnd&&data.diagonal)
   assert(data.speed<=146&&data.speed>=95&&data.peak<=14)
   const text=(await l('.prose').textContent()).trimEnd()
   assert.equal(text,'베네치아의 아침은 물결 위로 번지는 햇빛과 함께 시작됩니다. 운하를 따라 걸으면 작은 다리와 골목을 차례로 만날 수 있습니다. '.repeat(8)+'끝.')
   if(previous)assert.equal(previous,text)
   previous=text
   stats.push(data)
 }
 assert(Math.abs(stats[0].speed-stats[1].speed)<9)
 assert.deepEqual(errors,[])
 console.log('PASS identical text, diagonal gradient, stable clock and no completion flush')
} catch(e){if(p){console.error((await p.locator('body').innerText()).slice(-230));await p.screenshot({path:'.local/shots/pace-error.png'})}throw e}
finally{for(const child of servers.reverse())if(child.exitCode===null)child.kill();await browser?.close()}
