import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
const r='refs/district-detail/';
let count=0;
const missing=[];
for(const f of ['AGENTS.md',r+'review.md',r+'green/review.md',r+'utility/review.md','scripts/seoul/district-detail/README.md','pipelines/seoul_v5/districts/bonseobu/review.md']){
 let data=readFileSync(f,'utf8');
 if(f==='AGENTS.md')data=data.slice(data.indexOf('### 2026-12-16 서울 지역별'),data.indexOf('### 기존 거리뷰를 적용한'));
 for(const [,s] of data.matchAll(/\]\(([^)]+)\)/g)){
  if(!s||s.startsWith('http')||s.startsWith('#'))continue;
  const name=resolve(dirname(f),s.split('#')[0]);count++;
  if(!existsSync(name))missing.push({f,s});
 }
}
console.log({count,missing});
assert.equal(missing.length,0);
