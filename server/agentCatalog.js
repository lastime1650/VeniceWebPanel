// Search and expansion operate only on the pre-authorized schemas for this
// turn. A catalog is local to a single run, including nested agents.
import { controls } from './customToolSchemas.js';
const hints = {
  authoring:/도구.{0,10}(생성|추가|만들|수정|개선|검증|등록|폐기|삭제|관리|롤백|제거)|사용자 정의 도구|custom tools?|\btool_(create|update|test|register|inspect|evaluate|disable|delete|rollback|registry)\b|(?:build|create|make|update|test|remove|improve|develop).{0,26}\btool\b/i,
  custom:/등록된 도구|사용자 정의 도구|workspace calculator/i,
  // Any web task loads the browser tools, so models that rarely call tool_search still get them.
  browser:/브라우저|웹페이지|탭에서|웹사이트|사이트|크롬|엣지|페이지에서|다운로드|내려받|업로드|올려|첨부|로그인|회원가입|결제|예약|주문|신청|제출|양식|폼|링크|주소창|검색해서|browser|website|web ?page|site|download|upload|attach|log ?in|sign ?in|sign ?up|checkout|form|link|https?:\/\/|www\./i,
  desktop:/바탕화면|데스크톱|클립보드|윈도우|desktop|clipboard|windows ui/i,
  mobile:/휴대폰|휴대전화|스마트폰|핸드폰|폰에서|폰으로|폰을|내 폰|안드로이드|갤럭시|미러링|mobile control|android|smartphone|\bphone\b/i,
  research:/리서치|인터넷|웹 검색|출처|조사|논문|research|citation|browse the web/i,
  knowledge:/기억|지식|메모리|스킬|문서 검색|memory|vault|skill/i,
  sessions:/하위 세션|자식 세션|서브.?에이전트|병렬|위임|subagent|delegate|parallel/i,
  processes:/프로세스|백그라운드|서버 기동|background|process/i,
  images:/이미지 생성|그려줘|generate.{0,10}image/i,
  mcp:/\bmcp\b/i,
};
function family(n){
  if(n.startsWith('custom_'))return 'custom';
  if(controls.has(n))return 'authoring';
  if(n.startsWith('browser_'))return 'browser';
  if(n.startsWith('desktop_'))return 'desktop';
  if(n.startsWith('mobile_'))return 'mobile';
  if(n.startsWith('bg_'))return 'processes';
  if(n.startsWith('mcp__'))return 'mcp';
  if(n.startsWith('session_')||n.includes('subagent'))return 'sessions';
  if(/^(memory_|vault_|skill_|init_agents_md)/.test(n))return 'knowledge';
  if(n==='generate_image')return 'images';
  if(n==='deep_research'||n.startsWith('web_'))return 'research';
  return 'core';
}
export const discoveryTool={type:'function',function:{name:'tool_search',
  description:'Discover permitted tools. Provide a family or part of a function name. The matching schemas are enabled for the next request. No tools are executed.',
  parameters:{type:'object',properties:{group:{type:'string',enum:['core',...Object.keys(hints)]},query:{type:'string',description:'Optional function name fragment or topic.'}}}
}};
// toolLoading: 'all' | 'adaptive' | 'auto' (default). 'auto' loads the catalog
// adaptively for long-running (Persistent) runs, for windows under 100k tokens,
// or when the full schema would take more than 15% of the window. An unknown
// window is treated as the loop's default of 128k tokens.
export const DEFAULT_CONTEXT_TOKENS=128000;
export function chooseToolLoading({requested,setting,contextTokens,schemaTokens=0,persistent=false}={}){
  const mode=['all','adaptive'].includes(requested)?requested:['all','adaptive','auto'].includes(setting)?setting:'auto';
  if(mode!=='auto')return mode;
  const known=Number(contextTokens)>0?Number(contextTokens):0;
  const window=known||DEFAULT_CONTEXT_TOKENS;
  if(persistent||(known&&known<100000)||schemaTokens>window*0.15)return 'adaptive';
  return 'all';
}
// Tiny windows: keep the structure (types, enums, required, limits) that the
// validator uses, drop parameter prose and shorten the function description.
function stripDescriptions(s, propertyMap=false){
  if(!s||typeof s!=='object')return s;
  if(Array.isArray(s))return s.map(item=>stripDescriptions(item));
  const out={};
  for(const [k,v] of Object.entries(s))if(propertyMap || k!=='description')out[k]=stripDescriptions(v,!propertyMap&&k==='properties');
  return out;
}
const firstSentence=(text,max)=>String(text||'').split(/(?<=[.!?])\s/)[0].slice(0,max);
export function compactToolSchema(tool){
  if(!tool?.function)return tool;
  return {...tool,function:{...tool.function,description:firstSentence(tool.function.description,160),
    parameters:stripDescriptions(tool.function.parameters||{type:'object',properties:{}})}};
}
// One line per tool for the text tool-call protocol.
function typeLabel(d){
  if(!d||typeof d!=='object')return 'any';
  if(Array.isArray(d.enum))return d.enum.slice(0,8).join('|');
  const t=[d.type].flat()[0]||'any';
  if(t==='array'){
    const it=d.items||{};
    return it.properties?'array<{'+Object.keys(it.properties).slice(0,6).join(',')+'}>':'array<'+([it.type].flat()[0]||'any')+'>';
  }
  if(t==='object')return d.properties?'{'+Object.keys(d.properties).slice(0,6).join(',')+'}':'object';
  return t;
}
export function toolSignature(tool){
  const f=tool.function,p=f.parameters||{},required=new Set(p.required||[]);
  const args=Object.entries(p.properties||{}).map(([k,d])=>k+(required.has(k)?'*':'')+': '+typeLabel(d));
  return '- '+f.name+'('+args.join(', ')+') — '+firstSentence(f.description,140);
}
export function textToolProtocol(tools){
  return [
    '## TOOL CALLS (text protocol)',
    'This model has no native function calling. To call a tool, write one block per call, exactly:',
    '<tool_call>{"name":"read_file","arguments":{"path":"src/app.js"}}</tool_call>',
    '- Use only the tools listed below, with valid JSON arguments (* = required). Several blocks may follow each other.',
    '- After your calls, stop and wait. The results arrive in the next message as <tool_result name="...">...</tool_result>. Never write tool results yourself.',
    '- When no tool is needed, answer normally without any <tool_call> block.',
    'Tools:',
    ...tools.map(toolSignature),
    tools.some(t=>t.function.name==='tool_search')?'- tool_search lists further permitted tools; their signatures arrive in its result.':'',
  ].filter(Boolean).join('\n');
}
export function createCatalog(allowed,{adaptive=false,text='',prior=[]}={}){
  const byName=new Map(allowed.map(t=>[t.function.name,t]));
  const loaded=new Set((Array.isArray(prior)?prior:[]).filter(n=>byName.has(n)));
  const prompt=String(text).toLowerCase();
  for(const n of byName.keys()){
    const group=family(n);
    if(!adaptive || group==='core'||n==='tool_registry'||prompt.includes(n.toLowerCase())||(group!=='mcp'&&hints[group]?.test(prompt)))loaded.add(n);
  }
  // Earlier turns' tools first, in their order: the tool list opens the request, so a reordered list is a cache miss
  const active=[...loaded].map(n=>byName.get(n));
  const pins=new Map();
  const previous=new Set(Array.isArray(prior)?prior:[]);
  function syncCustom(entries,activate) {
    const keep=new Set();
    for(const {schema,id} of entries) {
      const n=schema.function.name;
      if(!n.startsWith('custom_'))throw new Error('Expected a workspace tool.');
      keep.add(n);
      if(pins.get(n)!==id) {
        byName.set(n,schema);
        pins.set(n,id);
        const index=active.findIndex(t=>t.function.name===n);
        if(index!==-1)active[index]=schema;
      }
      if(!adaptive || n===activate || previous.has(n) || prompt.includes(n) || hints.custom.test(prompt))add(n);
    }
    for(const n of pins.keys()) {
      if(keep.has(n))continue;
      pins.delete(n);
      byName.delete(n);
      loaded.delete(n);
      const index=active.findIndex(t=>t.function.name===n);
      if(index!==-1)active.splice(index,1);
    }
  }
  function add(n){
    if(!byName.has(n)||loaded.has(n))return false;
    loaded.add(n);
    active.push(byName.get(n));
    return true;
  }
  function search({group,query}={}){
    const q=String(query||'').trim().toLowerCase().slice(0,120);
    const tokens=q.split(/\s+/).filter(Boolean);
    const matching=[];
    const groups={};
    for(const [name,t] of byName){
      const key=family(name);
      groups[key]=(groups[key]||0)+1;
      if(group&&group!==key)continue;
      const content=(name+' '+t.function.description).toLowerCase();
      if(!q&&!group)continue;
      if(q&&!hints[key]?.test(q)&&!tokens.every(word=>content.includes(word)))continue;
      matching.push(name);
    }
    matching.sort((a,b)=>Number(b.toLowerCase()===q)-Number(a.toLowerCase()===q));
    const names=matching.slice(0,24);
    const activated=names.filter(add);
    const exhausted=active.length===byName.size;
    return {output:JSON.stringify({groups,matches:names,activated,truncated:matching.length>names.length,
      ...(exhausted?{allAvailableToolsLoaded:true}:{})}),
      meta:{noEvidence:true,catalogExpanded:activated.length}};
  }
  return {active,add,search,syncCustom,snapshot:()=>new Map(pins),loaded:()=>[...loaded],get size(){return byName.size},
    schema:n=>byName.get(n),names:()=>[...byName.keys()]};
}
