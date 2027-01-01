import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const base=path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const to=path.join(base,'.local','qa')
fs.mkdirSync(path.join(base,'.local','shots'),{recursive:true})
for(const item of ['package.json','scripts/serve.mjs','server','dist'])fs.cpSync(path.join(base,item),path.join(to,item),{recursive:true})
fs.mkdirSync(path.join(to,'workspace'),{recursive:true})
execFileSync(process.execPath,[path.join(to,'scripts','serve.mjs'),'--init-only'],{windowsHide:true})
fs.writeFileSync(path.join(to,'workspace','brief.txt'),'베네치아의 아침\n')
