// Only local paths and a loopback listener. Keep the original server entry point intact.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
process.chdir(root)
const qa=path.basename(root)==='qa' && path.basename(path.dirname(root))==='.local'
const loc=child=>path.join(root,child)
for(const dir of ['workspace','data','.local/tmp','.local/profile','.local/profile/AppData/Local','.local/profile/AppData/Roaming'])fs.mkdirSync(loc(dir),{recursive:true})
for(const k of Object.keys(process.env))if(/^(VENICE_|TELEGRAM_|CDP_|MCP_)/i.test(k))delete process.env[k]
Object.assign(process.env,{PORT:qa?'4859':'4857',HOST:'127.0.0.1',
  TEMP:loc('.local/tmp'),TMP:loc('.local/tmp'),HOME:loc('.local/profile'),USERPROFILE:loc('.local/profile'),
  APPDATA:loc('.local/profile/AppData/Roaming'),LOCALAPPDATA:loc('.local/profile/AppData/Local'),
  GIT_CEILING_DIRECTORIES:root})
const workspacePath=loc('workspace')
const file=loc('data/settings.json')
if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify({
  workspacePath,workspacePaths:[workspacePath],recentWorkspaces:[workspacePath],
  permissionMode:'ask',browserMode:'managed',browserCdpUrl:'http://127.0.0.1:4861',
  agentStepLimit:0,persistentStepLimit:0,notificationsEnabled:false,pushEnabled:false,
  defaultAgentModel:'deepseek-v4-1-flash-1214-unrestricted',defaultChatModel:'deepseek-v4-1-flash-1214-unrestricted',
  ...(qa?{apiKey:'local-test',baseUrl:'http://127.0.0.1:4858/v1'}:{})
},null,2),{flag:'wx'})
const settings=JSON.parse(fs.readFileSync(file))
if(path.resolve(settings.workspacePath)!==workspacePath || settings.workspacePaths.some(p=>path.resolve(p)!==workspacePath))throw Error('Expected the dedicated publishing workspace')
if(!qa || !process.argv.includes('--init-only'))await import('../server/index.js')
