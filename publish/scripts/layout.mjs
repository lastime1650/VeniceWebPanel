import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
const dir=resolve('.local/shots')
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']})
try{
 const url='http://127.0.0.1:4857'
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.on('pageerror',e=>console.error(e.message))
 page.on('console',c=>{if(c.type()==='error')console.error(c.text())})
 page.setDefaultTimeout(6000)
 await page.goto(url)
 await page.getByRole('heading',{name:'무엇을 도와드릴까요?'}).waitFor()
 const save=async name=>{
  await page.mouse.move(0,0)
  await page.waitForTimeout(400)
  await page.screenshot({path:dir+'/'+name+'.png'})
  console.log(name,await page.evaluate(()=>({width:innerWidth,over:document.body.scrollWidth>innerWidth,buttons:document.querySelectorAll('.actions button').length})))
 }
 await save('desktop')
 await page.getByRole('button',{name:'에이전트 대화'}).click()
 await save('agent-start')
 await page.getByRole('button',{name:'설정',exact:true}).click()
 await save('settings')
 await page.keyboard.press('Escape')
 await page.getByRole('button',{name:'일반 대화'}).click()
 await page.setViewportSize({width:390,height:844})
 await save('mobile')
 await page.getByRole('button',{name:'사이드바 열기'}).click()
 await save('drawer')
 await page.getByRole('button',{name:'사이드바 닫기'}).click()
 await page.setViewportSize({width:320,height:600})
 await save('small')
}finally{await browser.close()}
